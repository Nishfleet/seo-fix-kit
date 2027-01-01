import { validateOp } from "./fix-apply/ops.js";
import { planTemplateEdits } from "./fix-apply/repo-templates.js";
import { buildFixKitFiles, groupedFixes } from "./fix-kit-files.js";
import { forCount } from "./for-count.js";

/** @import { TemplateChange, TemplateSkip } from "./fix-apply/platform-types.js" */
/** @typedef {import("./fix-apply/ops.js").FixOpInput} FixOpInput */
/** @typedef {{ url?: string, origin?: string, score?: unknown, findings?: { title?: string }[] | null, llmsTxt?: { ok?: boolean, status?: number, html?: unknown } | null }} PullReport */
/** @typedef {{ paths: string[] | Set<string>, truncated?: boolean, packageJson?: unknown, templates?: Map<string, string> | Record<string, string>, ops?: FixOpInput[] | null, modes?: Map<string, string>, includeKit?: boolean, reportUrl?: string }} PullRepoInput */
/** @typedef {{ path: string, content: string, mode?: string }} PullFile */
/** @typedef {{ path: string, changes: TemplateChange[] }} PullEdit */
/** @typedef {{ name: string, reason: string }} KeptInKit */
/** @typedef {{ title?: string, severity?: string, pages: unknown[], scoreGain?: unknown }} PullFixGroup */
/** @typedef {"robots.txt" | "sitemap.xml" | "llms.txt"} RootFileName */

export const KIT_FOLDER = "seo-fix-kit";
export const MAX_PLAN_BYTES = 5 * 1024 * 1024;
const MAX_BODY_CHARS = 60_000;
const MAX_LISTED_FIXES = 40;
const MAX_LISTED_SKIPS = 20;

/** @type {Record<RootFileName, { generator: RegExp, packages: string[] }>} */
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

const PYTHON_APP = /(^|\/)manage\.py$|^(requirements\.txt|pyproject\.toml|Pipfile)$/;

/** @param {Set<string>} paths @returns {string | null} */
export function detectWebRoot(paths) {
  /** @param {string} dir */
  const hasDir = (dir) => [...paths].some((path) => path.startsWith(`${dir}/`));
  if (hasDir("public")) return "public";
  const aspNet = new Set([...paths].flatMap((path) => /^((?:.*\/)?wwwroot)\//.exec(path)?.[1] ?? []));
  if (aspNet.size) return aspNet.size === 1 ? [...aspNet][0] : null;
  if (hasDir("static") && ![...paths].some((path) => PYTHON_APP.test(path))) return "static";
  if (paths.has("index.html") || paths.has("_config.yml")) return "";
  return null;
}

/** @param {unknown} packageJson @returns {Set<string>} */
function packageNames(packageJson) {
  if (!packageJson || typeof packageJson !== "object") return new Set();
  const manifest = /** @type {Record<string, unknown>} @description checked above to be an object */ (packageJson);
  return new Set(
    ["dependencies", "devDependencies"].flatMap((key) => {
      const list = manifest[key];
      return list && typeof list === "object" ? Object.keys(list) : [];
    })
  );
}

/** @param {RootFileName} name @param {Set<string>} paths @param {Set<string>} packages */
function ownsRootFile(name, paths, packages) {
  const rule = ROOT_FILES[name];
  for (const path of paths) {
    if (path.startsWith("node_modules/") || path.includes("/node_modules/")) continue;
    if (path.slice(path.lastIndexOf("/") + 1) === name || rule.generator.test(path)) return true;
  }
  return rule.packages.some((pkg) => packages.has(pkg));
}

/** @param {PullReport} report @param {RegExp} pattern */
const hasFindingTitle = (report, pattern) =>
  (report.findings || []).some((finding) => pattern.test(finding.title || ""));
/** @type {Record<RootFileName, (report: PullReport) => unknown>} */
const rootFileNeeded = {
  "robots.txt": (report) => hasFindingTitle(report, /^Robots\.txt not found/),
  "sitemap.xml": (report) => hasFindingTitle(report, /^Sitemap not found/),
  "llms.txt": (report) => report.llmsTxt?.ok === false && (report.llmsTxt.status === 404 || report.llmsTxt.html)
};

/** @param {unknown} value */
const mdText = (value) =>
  String(value ?? "")
    .replace(/[\r\n]+/g, " ")
    .replace(/@/g, "@​")
    .replace(/[<>]/g, "")
    .trim();

/** @param {PullReport} report */
function reportHost(report) {
  try {
    return new URL(String(report.url || report.origin)).hostname;
  } catch {
    return "site";
  }
}

/** @param {PullReport} report */
function siteHome(report) {
  try {
    return `${new URL(String(report.url || report.origin)).origin}/`;
  } catch {
    return "/";
  }
}

/** @param {PullReport} report @param {unknown} reportId @param {Date} now */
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

/** @param {PullReport} report @param {PullRepoInput} repo */
export function planFixPullRequest(report, repo) {
  const paths = new Set(repo.paths);
  const kitReport = /** @type {import("./fix-kit-files.js").FixKitReport} @description the stored report */ (report);
  const kit = buildFixKitFiles(kitReport);
  /** @type {PullFile[]} */
  const files = repo.includeKit
    ? kit.map((file) => ({ path: `${KIT_FOLDER}/${file.path}`, content: file.content }))
    : [];
  /** @type {string[]} */
  const live = [];
  /** @type {KeptInKit[]} */
  const keptInKit = [];
  const webRoot = repo.truncated ? null : detectWebRoot(paths);
  const packages = packageNames(repo.packageJson);

  for (const name of /** @type {RootFileName[]} @description the keys of ROOT_FILES */ (Object.keys(ROOT_FILES))) {
    const file = kit.find((entry) => entry.path === name);
    if (!file || !rootFileNeeded[name](report)) continue;
    let reason = "";
    if (repo.truncated) reason = "the repository is too large to check safely";
    else if (webRoot === null) reason = "no folder served at the site root (such as public/) was found";
    else if (ownsRootFile(name, paths, packages)) reason = "the repository already has or generates one";
    if (reason) {
      keptInKit.push({ name, reason });
      continue;
    }
    const path = webRoot ? `${webRoot}/${name}` : name;
    files.push({ path, content: file.content });
    live.push(path);
  }

  const host = reportHost(report);
  const ops = (repo.ops || []).flatMap((op) => {
    const checked = validateOp(op, report.url || report.origin || "");
    return checked.ok && checked.op ? [checked.op] : [];
  });
  const llmsLive = live.some((path) => path.endsWith("llms.txt"));
  const siteLinks =
    llmsLive || hasFindingTitle(report, /^Your llms\.txt isn't linked/)
      ? [{ pageUrl: siteHome(report), key: "describedby", value: "/llms.txt" }]
      : [];
  const marked = new Set();
  const sources = new Map(
    [...(repo.templates instanceof Map ? repo.templates : Object.entries(repo.templates || {}))].map(([path, text]) => {
      if (!text.startsWith("\uFEFF")) return [path, text];
      marked.add(path);
      return [path, text.slice(1)];
    })
  );
  const templates = planTemplateEdits(ops, {
    paths,
    truncated: repo.truncated,
    packageJson: repo.packageJson,
    templates: sources,
    siteLinks
  });
  const written = new Set(files.map((file) => file.path));
  /** @type {PullEdit[]} */
  const edited = [];
  for (const edit of templates.edits) {
    if (edit.path.startsWith(`${KIT_FOLDER}/`) || written.has(edit.path) || !paths.has(edit.path)) continue;
    const content = marked.has(edit.path) ? `\uFEFF${edit.content}` : edit.content;
    files.push({ path: edit.path, content, mode: repo.modes?.get(edit.path) || "100644" });
    written.add(edit.path);
    edited.push({ path: edit.path, changes: edit.changes });
  }
  const templateSkipped = templates.skipped;

  /** @type {PullFixGroup[]} */
  const groups = groupedFixes(
    /** @type {import("./fix-kit-files.js").FixKitReport} @description the stored report */ (report)
  );
  const title = `SEO fixes for ${host}: ${groups.length} ${groups.length === 1 ? "problem" : "problems"} from SEO Fix Kit`;
  const body = pullRequestBody({
    report,
    groups,
    live,
    edited,
    templateSkipped,
    keptInKit,
    reportUrl: repo.reportUrl,
    includeKit: Boolean(repo.includeKit)
  });
  const editedLine = edited.length
    ? `\n\nEdits ${edited.length} page ${edited.length === 1 ? "template" : "templates"}: ${edited.map((edit) => edit.path).join(", ")}.`
    : "";
  return {
    files,
    live,
    edited,
    templateSkipped,
    keptInKit,
    title,
    body,
    commitMessage: `Add SEO Fix Kit fixes for ${host}\n\n${groups.length} ${forCount(groups.length, "problem", "problems")} from the audit of ${mdText(report.url || report.origin)}.${editedLine}`
  };
}

/** @param {unknown} value */
const mdCode = (value) => mdText(value).replace(/`/g, "'");

/** @param {{ report: PullReport, groups: PullFixGroup[], live: string[], edited: PullEdit[], templateSkipped: TemplateSkip[], keptInKit: KeptInKit[], reportUrl?: string, includeKit: boolean }} input */
function pullRequestBody({ report, groups, live, edited, templateSkipped, keptInKit, reportUrl, includeKit }) {
  /** @param {string} name */
  const kitFile = (name) => (includeKit ? `\`${KIT_FOLDER}/${name}\`` : `\`${name}\` in the Fix Kit download`);
  /** @type {Record<string, string>} */
  const severity = { critical: "Critical", warning: "Warning", notice: "Notice" };
  const lines = [
    `SEO Fix Kit audited \`${mdText(report.url || report.origin)}\` and found ${groups.length} distinct ${groups.length === 1 ? "problem" : "problems"}${report.score != null ? ` (score ${Number(report.score)}/100)` : ""}.`,
    "",
    "Nothing is live until you merge. Review each file like any other change."
  ];
  if (edited.length || live.length) {
    lines.push("", "### Goes live when you merge", "");
    for (const edit of edited) {
      const pages = [...new Set(edit.changes.map((change) => change.pageUrl))].map((page) => `\`${mdCode(page)}\``);
      const fields = [...new Set(edit.changes.map((change) => change.label))].join(", ");
      lines.push(`- \`${mdCode(edit.path)}\`: sets the ${fields} for ${pages.join(", ")}.`);
      for (const change of edit.changes) {
        const before = change.before === null ? "none" : `\`${mdCode(change.before).slice(0, 160)}\``;
        const after = `\`${mdCode(change.after).slice(0, 160)}\``;
        lines.push(`  - ${mdText(change.label)}: ${before} → ${after}`);
      }
    }
    for (const path of live) lines.push(`- \`${path}\` (new file; the site has none today)`);
  }
  lines.push(
    "",
    includeKit
      ? `### Reference files in \`${KIT_FOLDER}/\``
      : `### More in the Fix Kit${reportUrl ? ` ([download it from the report](${reportUrl}))` : ""}`,
    "",
    ...(includeKit
      ? []
      : ["This pull request changes only the files above. The Fix Kit is not added to your repository.", ""]),
    `- ${kitFile("FIXES.md")}: every problem with its pages, the fix and a done-when check.`,
    `- ${kitFile("code/")}: the tags and elements each page needs, ready to paste into its template.`,
    `- ${kitFile("AI-PROMPT.txt")}: hand it to Copilot, Cursor or Claude in this repo to apply the page fixes.`
  );
  for (const kept of keptInKit) {
    lines.push(`- ${kitFile(kept.name)} was not placed at the site root because ${kept.reason}.`);
  }
  if (templateSkipped.length) {
    lines.push(
      "",
      "### Left for you",
      "",
      `These page changes weren't made in code because an automatic edit wasn't safe. Each one is in ${kitFile("FIXES.md")} and ${kitFile("code/")}.`,
      ""
    );
    for (const skip of templateSkipped.slice(0, MAX_LISTED_SKIPS)) {
      lines.push(`- ${mdText(skip.label)} on \`${mdCode(skip.pageUrl)}\`: ${mdText(skip.reason)}`);
    }
    if (templateSkipped.length > MAX_LISTED_SKIPS) {
      lines.push(`- …and ${templateSkipped.length - MAX_LISTED_SKIPS} more.`);
    }
  }
  lines.push("", "### Fix checklist", "");
  groups.slice(0, MAX_LISTED_FIXES).forEach((group) => {
    const pages = group.pages.length ? ` · ${group.pages.length} ${group.pages.length === 1 ? "page" : "pages"}` : "";
    const gain = group.scoreGain
      ? ` · about +${Number(group.scoreGain)} ${forCount(group.scoreGain, "point", "points")}`
      : "";
    lines.push(`- [ ] **${severity[String(group.severity)] || "Notice"}**: ${mdText(group.title)}${pages}${gain}`);
  });
  if (groups.length > MAX_LISTED_FIXES) {
    lines.push(`- …and ${groups.length - MAX_LISTED_FIXES} more in ${kitFile("FIXES.md")}.`);
  }
  lines.push("", "### After merging", "", "Deploy, then rerun the audit. Each fix shows as fixed or still open.");
  if (reportUrl) lines.push("", `[Open the report](${reportUrl})`);
  lines.push("", "---", "_Opened by SEO Fix Kit. No ranking promise is made._");
  const body = lines.join("\n");
  return body.length > MAX_BODY_CHARS ? `${body.slice(0, MAX_BODY_CHARS)}\n\n…` : body;
}

/** @param {{ files: { content: string }[] }} plan */
export function planBytes(plan) {
  const encoder = new TextEncoder();
  return plan.files.reduce((total, file) => total + encoder.encode(file.content).length, 0);
}
