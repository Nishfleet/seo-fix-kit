import { buildFixKitFiles, groupedFixes } from "./fix-kit-files.js";

export const KIT_FOLDER = "seo-fix-kit";
export const MAX_PLAN_BYTES = 5 * 1024 * 1024;
const MAX_BODY_CHARS = 60_000;
const MAX_LISTED_FIXES = 40;

const ROOT_FILES = {
  "robots.txt": {
    generator: /(^|\/)robots(\.txt)?(\/\+server)?\.(ts|tsx|js|jsx|mjs|cjs)$/,
    packages: ["next-sitemap", "gatsby-plugin-robots-txt", "@nuxtjs/robots", "astro-robots-txt"]
  },
  "sitemap.xml": {
    generator: /(^|\/)sitemap(-index)?(\.xml)?(\/\+server)?\.(ts|tsx|js|jsx|mjs|cjs)$/,
    packages: [
      "next-sitemap",
      "@astrojs/sitemap",
      "gatsby-plugin-sitemap",
      "@nuxtjs/sitemap",
      "vite-plugin-sitemap",
      "sitemap",
      "hexo-generator-sitemap"
    ]
  },
  "llms.txt": {
    generator: /(^|\/)llms(-full)?(\.txt)?(\/\+server)?\.(ts|tsx|js|jsx|mjs|cjs)$/,
    packages: ["vitepress-plugin-llms"]
  }
};

/** @param {Set<string>} paths every file path in the repo
 * @returns {string | null} "" for the repo root itself
 */
export function detectWebRoot(paths) {
  const hasDir = (dir) => [...paths].some((path) => path.startsWith(`${dir}/`));
  if (hasDir("public")) return "public";
  if (hasDir("static")) return "static";
  if (paths.has("index.html") || paths.has("_config.yml")) return "";
  return null;
}

function packageNames(packageJson) {
  if (!packageJson || typeof packageJson !== "object") return new Set();
  return new Set(
    ["dependencies", "devDependencies"].flatMap((key) =>
      packageJson[key] && typeof packageJson[key] === "object" ? Object.keys(packageJson[key]) : []
    )
  );
}

function basename(path) {
  return path.slice(path.lastIndexOf("/") + 1);
}

function ownsRootFile(name, paths, packages) {
  const rule = ROOT_FILES[name];
  for (const path of paths) {
    if (path.startsWith("node_modules/") || path.includes("/node_modules/")) continue;
    if (basename(path) === name || rule.generator.test(path)) return true;
  }
  return rule.packages.some((pkg) => packages.has(pkg));
}

const hasFindingTitle = (report, pattern) =>
  (report.findings || []).some((finding) => pattern.test(finding.title || ""));
const rootFileNeeded = {
  "robots.txt": (report) => hasFindingTitle(report, /^Robots\.txt not found/),
  "sitemap.xml": (report) => hasFindingTitle(report, /^Sitemap not found/),
  "llms.txt": (report) => report.llmsTxt?.ok === false && report.llmsTxt.status === 404
};

function mdText(value) {
  return String(value ?? "")
    .replace(/[\r\n]+/g, " ")
    .replace(/@/g, "@​")
    .replace(/[<>]/g, "")
    .trim();
}

function reportHost(report) {
  try {
    return new URL(report.url || report.origin).hostname;
  } catch {
    return "site";
  }
}

/** @param {{ url?: string, origin?: string }} report
 * @param {string} reportId
 * @param {Date} now
 */
export function fixBranchName(report, reportId, now) {
  const host =
    reportHost(report)
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 40) || "site";
  const id = String(reportId || "")
    .replace(/[^a-zA-Z0-9]/g, "")
    .slice(0, 8);
  const stamp = now.toISOString().replace(/[-:]/g, "").replace(/\..*$/, "").replace("T", "-");
  return `seo-fix-kit/${host}${id ? `-${id}` : ""}-${stamp}`;
}

/** @param {object} report the saved audit report
 * @param {{ paths: Iterable<string>, truncated?: boolean, packageJson?: unknown, reportUrl?: string }} repo
 * @returns {{ files: { path: string, content: string }[], live: string[], keptInKit: { name: string, reason: string }[], title: string, body: string, commitMessage: string }}
 */
export function planFixPullRequest(report, repo) {
  const paths = new Set(repo.paths);
  const kit = buildFixKitFiles(report);
  const files = kit.map((file) => ({ path: `${KIT_FOLDER}/${file.path}`, content: file.content }));
  const live = [];
  const keptInKit = [];
  const webRoot = repo.truncated ? null : detectWebRoot(paths);
  const packages = packageNames(repo.packageJson);

  for (const name of Object.keys(ROOT_FILES)) {
    const file = kit.find((entry) => entry.path === name);
    if (!file || !rootFileNeeded[name](report)) continue;
    let reason = "";
    if (repo.truncated) reason = "the repository is too large to check safely";
    else if (webRoot === null) reason = "no public/ or static/ folder or root index.html was found";
    else if (ownsRootFile(name, paths, packages)) reason = "the repository already has or generates one";
    if (reason) {
      keptInKit.push({ name, reason });
      continue;
    }
    const path = webRoot ? `${webRoot}/${name}` : name;
    files.push({ path, content: file.content });
    live.push(path);
  }

  const groups = groupedFixes(report);
  const host = reportHost(report);
  const title = `SEO fixes for ${host}: ${groups.length} ${groups.length === 1 ? "problem" : "problems"} from SEO Fix Kit`;
  const body = pullRequestBody({ report, groups, live, keptInKit, reportUrl: repo.reportUrl });
  return {
    files,
    live,
    keptInKit,
    title,
    body,
    commitMessage: `Add SEO Fix Kit fixes for ${host}\n\n${groups.length} problems from the audit of ${mdText(report.url || report.origin)}.`
  };
}

function pullRequestBody({ report, groups, live, keptInKit, reportUrl }) {
  const severity = { critical: "Critical", warning: "Warning", notice: "Notice" };
  const lines = [
    `SEO Fix Kit audited \`${mdText(report.url || report.origin)}\` and found ${groups.length} distinct ${groups.length === 1 ? "problem" : "problems"}${report.score != null ? ` (score ${Number(report.score)}/100)` : ""}.`,
    "",
    "Nothing is live until you merge. Review each file like any other change."
  ];
  if (live.length) {
    lines.push("", "### Goes live when you merge", "");
    for (const path of live) lines.push(`- \`${path}\` (new file; the site has none today)`);
  }
  lines.push(
    "",
    `### Reference files in \`${KIT_FOLDER}/\``,
    "",
    `- \`${KIT_FOLDER}/FIXES.md\`: every problem with its pages, the fix and a done-when check.`,
    `- \`${KIT_FOLDER}/code/\`: the tags and elements each page needs, ready to paste into its template.`,
    `- \`${KIT_FOLDER}/AI-PROMPT.md\`: hand it to Copilot, Cursor or Claude in this repo to apply the page fixes.`
  );
  for (const kept of keptInKit) {
    lines.push(`- \`${KIT_FOLDER}/${kept.name}\` was not placed at the site root because ${kept.reason}.`);
  }
  lines.push("", "### Fix checklist", "");
  groups.slice(0, MAX_LISTED_FIXES).forEach((group) => {
    const pages = group.pages.length ? ` · ${group.pages.length} ${group.pages.length === 1 ? "page" : "pages"}` : "";
    const gain = group.scoreGain ? ` · about +${Number(group.scoreGain)} points` : "";
    lines.push(`- [ ] **${severity[group.severity] || "Notice"}**: ${mdText(group.title)}${pages}${gain}`);
  });
  if (groups.length > MAX_LISTED_FIXES) {
    lines.push(`- …and ${groups.length - MAX_LISTED_FIXES} more in \`${KIT_FOLDER}/FIXES.md\`.`);
  }
  lines.push("", "### After merging", "", "Deploy, then rerun the audit. Each fix shows as fixed or still open.");
  if (reportUrl) lines.push("", `[Open the report](${reportUrl})`);
  lines.push("", "---", "_Opened by SEO Fix Kit. No ranking promise is made._");
  const body = lines.join("\n");
  return body.length > MAX_BODY_CHARS ? `${body.slice(0, MAX_BODY_CHARS)}\n\n…` : body;
}

export function planBytes(plan) {
  const encoder = new TextEncoder();
  return plan.files.reduce((total, file) => total + encoder.encode(file.content).length, 0);
}
