import { citationChecklistRows } from "./local-seo-pack.js";
import { youtubeIdFromUrl } from "./youtube-embeds.js";
import { issuePatternKey } from "./audit-engine.js";
import { reportFixPrompt, reportPlatform, siteFramework } from "./ai-fix-prompt.js";
import { fixTopic, frameworkGuide, verifyCommand, whereToFix } from "./fix-guidance.js";
import { llmsTxt, robotsTxt, sitemapXml } from "./free-tools/generators.js";
import { lineDiff, rewriteRobots } from "./robots-rewrite.js";
import { clipAtWord, csv, plural, slug } from "./text.js";
import { pathHeading } from "./snippet-builders.js";
import { withFreshSnippets } from "./fresh-snippets.js";
import { reportExportFilename } from "./table-csv.js";
import { extractionCsvRows } from "./custom-extraction.js";
import { GROWTH_PLAYBOOK_PATH, buildGrowthPlaybook } from "./playbook-files.js";
import { STORE_FEED_DESCRIPTIONS, expiredItemsCsvRows, storeFeedFiles } from "./store-markup.js";
import { VERTICAL_FILE_DESCRIPTIONS, verticalFixFiles } from "./vertical-rules.js";
import { forCount } from "./for-count.js";

/** @typedef {import("./audit/types").AuditPage} AuditPage */
/** @typedef {import("./audit/types").RenderedPageFacts} RenderedPageFacts */
/** @typedef {"critical" | "warning" | "notice"} FixSeverity */
/** @typedef {{ url?: string, kind?: string, words?: number | null, action?: string, snippet?: string }} UserPageRow */
/** @typedef {{ source?: string, anchor?: string, target?: string, targetLinkScore?: number | null }} LinkSuggestionRow */
/** @typedef {{ title?: string, severity?: string, pageUrl?: string | null, snippet?: string, userPages?: UserPageRow[], linkSuggestions?: LinkSuggestionRow[] }} KitFinding */
/** @typedef {{ title?: string, severity?: string, pageUrl?: string | null, fix?: string, snippet?: string, proof?: unknown, acceptance?: string, estimatedEffort?: string, scoreGain?: unknown }} KitRepairItem */
/** @typedef {{ url: string, finalUrl?: string, status?: number | null, indexable?: boolean | null, indexabilityReasons?: string[], linkScore?: number | null, inlinks?: number | null, contentInlinks?: number | null, title?: string, h1?: string, wordCount?: number | null, critical?: number, warnings?: number, notices?: number, description?: string, metaDescription?: string, images?: string[], videos?: string[] }} KitPageSummary */
/** @typedef {{ agent: string, product?: string, rule?: string }} BlockedBot */
/** @typedef {{ blockedAnswerBots?: BlockedBot[], blockedSearch?: BlockedBot[], sitemaps?: string[], path?: string }} KitCrawlerAccess */
/** @typedef {{ url?: string, origin?: string, score?: number | null, scannedAt?: string, sitemapUrl?: string, findings?: KitFinding[], repairPlan?: KitRepairItem[], pageSummaries?: KitPageSummary[], pages?: AuditPage[], crawlerAccess?: KitCrawlerAccess | null, robotsTxt?: { body?: string | null } | null, llmsTxt?: { ok?: boolean } | null, customExtraction?: Parameters<typeof extractionCsvRows>[0], localSeoPack?: Parameters<typeof citationChecklistRows>[0] }} KitReportFields */
/** @typedef {KitReportFields & NonNullable<Parameters<typeof storeFeedFiles>[0]> & NonNullable<Parameters<typeof verticalFixFiles>[0]> & NonNullable<Parameters<typeof buildGrowthPlaybook>[0]>} FixKitReport */
/** @typedef {{ key: string, title: string, severity: FixSeverity, fix: string, snippet: string, snippetPage: string, proofs: { page: string, proof: string }[], snippets: Map<string, string>, acceptance: string, effort: string, scoreGain: number, pages: string[] }} FixGroup */
/** @typedef {{ path: string, page: string, fixes: string[], content: string }} CodeFile */
/** @typedef {{ path: string, page?: string, fixes?: string[] }} CodeFileRef */
/** @typedef {{ path: string, content: string, description?: string, header?: unknown[], page?: string, fixes?: string[], sections?: string[] }} KitFile */

/** @type {Record<FixSeverity, number>} */
const SEVERITY_ORDER = { critical: 0, warning: 1, notice: 2 };
/** @type {Record<FixSeverity, string>} */
const SEVERITY_LABEL = { critical: "Critical", warning: "Warning", notice: "Notice" };

/** @param {unknown} value
 * @returns {value is FixSeverity} */
const isSeverity = (value) =>
  Object.hasOwn(
    SEVERITY_ORDER,
    /** @type {PropertyKey} @description Object.hasOwn turns any value, undefined included, into a property key */ (
      value
    )
  );

/** @param {string} url @param {string} [origin] */
function pageSlug(url, origin) {
  try {
    const parsed = new URL(url);
    if (origin && parsed.origin === origin && parsed.pathname === "/" && !parsed.search) return "home";
    return slug(`${parsed.pathname}${parsed.search}`, "home", 60);
  } catch {
    return slug(url, "page", 60);
  }
}

/** @param {FixKitReport} [report] */
const userPageRows = (report = {}) => (report.findings || []).flatMap((finding) => finding.userPages || []);

/** @param {FixKitReport} [report]
 * @returns {FixGroup[]} */
export function groupedFixes(report = {}) {
  /** @type {Map<string, FixGroup>} */
  const groups = new Map();
  for (const item of report.repairPlan || []) {
    const severity = item.severity;
    if (!isSeverity(severity)) continue;
    const key = issuePatternKey(item.title);
    /** @type {FixGroup} */
    const group = groups.get(key) || {
      key,
      title: key,
      severity,
      fix: item.fix || "",
      snippet: item.snippet || "",
      snippetPage: item.snippet ? item.pageUrl || "" : "",
      proofs: [],
      snippets: new Map(),
      acceptance: item.acceptance || "",
      effort: item.estimatedEffort || "",
      scoreGain: 0,
      pages: []
    };
    if (SEVERITY_ORDER[severity] < SEVERITY_ORDER[group.severity]) group.severity = severity;
    if (!group.snippet && item.snippet) {
      group.snippet = item.snippet;
      group.snippetPage = item.pageUrl || "";
    }
    if (item.snippet && item.pageUrl && !group.snippets.has(item.pageUrl))
      group.snippets.set(item.pageUrl, item.snippet);
    const proof = String(item.proof || "").trim();
    if (proof && !group.proofs.some((entry) => entry.proof === proof)) {
      group.proofs.push({ page: item.pageUrl || "", proof });
    }
    group.scoreGain = Math.max(group.scoreGain, Number(item.scoreGain || 0));
    const page = item.pageUrl || "";
    if (page && !group.pages.includes(page)) group.pages.push(page);
    groups.set(key, group);
  }
  return [...groups.values()].sort(
    (a, b) => SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity] || b.scoreGain - a.scoreGain
  );
}

/** @param {FixKitReport} [report] */
function indexablePages(report = {}) {
  const noindexed = new Set(
    (report.findings || []).filter((finding) => /noindex/i.test(finding.title || "")).map((finding) => finding.pageUrl)
  );
  const userPages = new Set(userPageRows(report).map((row) => row.url));
  return (report.pageSummaries || [])
    .filter((page) => page.indexable !== false)
    .filter((page) => Number(page.status) >= 200 && Number(page.status) < 300)
    .filter((page) => !page.finalUrl || page.finalUrl === page.url)
    .filter((page) => !noindexed.has(page.url))
    .filter((page) => !userPages.has(page.url))
    .map((page) => page.url);
}

/** @type {Record<string, string>} */
const XML_ENTITIES = { "<": "&lt;", ">": "&gt;", "&": "&amp;", "'": "&apos;", '"': "&quot;" };

/** @param {unknown} [value] */
const xml = (value = "") =>
  String(value)
    .replace(/(?![\t\n\r])\p{Cc}|\p{Cs}|[\uFFFE\uFFFF]/gu, "")
    .replace(/[<>&'"]/g, (char) => XML_ENTITIES[char]);

const VIDEO_DESCRIPTION_MAX = 2048;

/** @param {string} value */
const locKey = (value) => {
  try {
    const url = new URL(value);
    url.hash = "";
    return url.href.replace(/[^\x21-\x7e]|[\\^`{|}"<>]/gu, encodeURIComponent);
  } catch {
    return value;
  }
};

/** @param {string} [sitemap] @param {KitPageSummary[]} [summaries] */
export function withMedia(sitemap = "", summaries = []) {
  const byUrl = new Map(summaries.map((page) => [locKey(page.url), page]));
  let images = 0;
  let videos = 0;
  const filled = sitemap.replace(/<loc>([^<]+)<\/loc>/g, (match, loc) => {
    const page = byUrl.get(loc.replace(/&apos;/g, "'").replace(/&amp;/g, "&"));
    if (!page) return match;
    const extra = [
      ...(page.images || []).map((src) => {
        images += 1;
        return `\n    <image:image><image:loc>${xml(src)}</image:loc></image:image>`;
      }),
      ...(page.title && page.description ? page.videos || [] : [])
        .map((src) => ({ src, id: youtubeIdFromUrl(src) }))
        .filter((video) => video.id)
        .map(({ src, id }) => {
          videos += 1;
          return `\n    <video:video><video:thumbnail_loc>https://i.ytimg.com/vi/${xml(id)}/hqdefault.jpg</video:thumbnail_loc><video:title>${xml(page.title)}</video:title><video:description>${xml(String(page.description).slice(0, VIDEO_DESCRIPTION_MAX))}</video:description><video:player_loc>${xml(src)}</video:player_loc></video:video>`;
        })
    ];
    return match + extra.join("");
  });
  if (!images && !videos) return sitemap;
  const namespaces = [
    images ? ' xmlns:image="http://www.google.com/schemas/sitemap-image/1.1"' : "",
    videos ? ' xmlns:video="http://www.google.com/schemas/sitemap-video/1.1"' : ""
  ].join("");
  return filled.replace(/<urlset\b([^>]*)>/, `<urlset$1${namespaces}>`);
}

const PAGE_COLUMN_NOTES = {
  "Why not indexable": "whether search engines can index it and why not",
  "Internal link score": "internal link score",
  "Inbound internal links": "inbound links"
};

/** @param {FixKitReport} [report] */
function pagesCsvRows(report = {}) {
  const summaries = report.pageSummaries || [];
  if (!summaries.length) return [];
  /** @type {(string | number)[][]} */
  const rows = [
    [
      "URL",
      "Final URL",
      "Status",
      "Indexable",
      "Why not indexable",
      "Internal link score",
      "Inbound internal links",
      "Inbound links from page text",
      "Title",
      "H1",
      "Words",
      "Critical",
      "Warnings",
      "Notices"
    ],
    ...summaries.map((page) => [
      page.url,
      page.finalUrl || page.url,
      page.status ?? "",
      page.indexable === true ? "Yes" : page.indexable === false ? "No" : "",
      (page.indexabilityReasons || []).join("; "),
      page.linkScore ?? "",
      page.inlinks ?? "",
      page.contentInlinks ?? "",
      page.title || "",
      page.h1 || "",
      page.wordCount ?? "",
      page.critical ?? 0,
      page.warnings ?? 0,
      page.notices ?? 0
    ])
  ];
  const keep = rows[0].map((_, column) => rows.slice(1).some((row) => row[column] !== ""));
  return rows.map((row) => row.filter((_, column) => keep[column]));
}

/** @param {unknown[]} [header] */
function pagesCsvDescription(header = []) {
  const notes = [
    "status",
    ...Object.entries(PAGE_COLUMN_NOTES)
      .filter(([column]) => header.includes(column))
      .map(([, note]) => note),
    ...[
      ["Title", "title"],
      ["H1", "H1"],
      ["Words", "words"]
    ]
      .filter(([column]) => header.includes(column))
      .map(([, note]) => note),
    "problems"
  ];
  return `Every page the audit loaded: ${notes.slice(0, -1).join(", ")} and ${notes.at(-1)}.`;
}

/** @param {FixKitReport} [report] */
function brokenLinks(report = {}) {
  /** @type {unknown[][]} */
  const rows = [];
  const seen = new Set();
  for (const page of report.pages || []) {
    for (const check of page.linkChecks || []) {
      const status = Number(check?.status || 0);
      if (check?.ok !== false && status < 400) continue;
      if (status === 429 || status === 403) continue;
      const key = `${page.url} ${check.url}`;
      if (!check.url || seen.has(key)) continue;
      seen.add(key);
      rows.push([page.url, check.url, status || check.error || "no response"]);
    }
  }
  return rows;
}

/** @param {unknown} [snippet] */
export const isHtmlSnippet = (snippet = "") => String(snippet).trim().startsWith("<");

/** @param {unknown} [snippet] */
export function snippetLanguage(snippet = "") {
  const text = String(snippet).trim();
  if (text.startsWith("<")) return "html";
  if (/^[{["]/.test(text)) return "json";
  return "text";
}

/** @param {FixKitReport} [report]
 * @returns {CodeFile[]} */
function headSnippetFiles(report = {}) {
  /** @type {Map<string, (KitFinding & { snippet: string })[]>} */
  const byPage = new Map();
  for (const finding of report.findings || []) {
    if (!isHtmlSnippet(finding.snippet) || !isSeverity(finding.severity)) continue;
    const page = finding.pageUrl || report.url || "";
    const list = byPage.get(page) || [];
    if (!list.some((entry) => entry.snippet === finding.snippet))
      list.push(
        /** @type {KitFinding & { snippet: string }} @description isHtmlSnippet matched, so the snippet is a string that starts with "<" */ (
          finding
        )
      );
    byPage.set(page, list);
  }
  const used = new Set();
  return [...byPage.entries()].map(([page, findings]) => {
    let name = pageSlug(page, report.origin);
    while (used.has(name)) name = `${name}-2`;
    used.add(name);
    const body = findings
      .map((finding) => `<!-- Fixes: ${String(finding.title).replace(/--/g, "-")} -->\n${finding.snippet.trim()}`)
      .join("\n\n");
    return {
      path: `code/${name}.html`,
      page,
      fixes: findings.map((finding) => String(finding.title || "")),
      content: `<!-- Code for ${page}. Title, meta and link tags go in <head>; replace the old tag if one exists. Other elements go where the page content is. -->\n\n${body}\n`
    };
  });
}

/** @param {FixKitReport} [report]
 * @returns {KitFile | KitFile[] | null} */
function robotsFile(report = {}) {
  const origin = report.origin || "";
  const sitemap = report.sitemapUrl || (origin && indexablePages(report).length ? `${origin}/sitemap.xml` : "");
  const access = report.crawlerAccess;
  if ((report.findings || []).some((finding) => /^Robots\.txt not found/.test(finding.title || ""))) {
    return {
      path: "robots.txt",
      description: "Your site has no robots.txt, so this is a complete one. Upload it to your site root.",
      content: robotsTxt({ access: "allow", sitemaps: sitemap }).code
    };
  }
  if (!access) {
    if (!sitemap) return null;
    return {
      path: "robots-additions.txt",
      description:
        "The audit could not read your robots.txt, so this holds only the line to add to it. Don't replace your robots.txt with it.",
      content: `# Add this line to your existing robots.txt at ${origin}/robots.txt, unless it is there already.\n# The audit could not read that file, so nothing else in it was checked or changed.\n\nSitemap: ${sitemap}\n`
    };
  }
  const blockedAnswers = access.blockedAnswerBots || [];
  const blockedSearch = access.blockedSearch || [];
  const current = report.robotsTxt?.body;
  if (typeof current === "string") {
    const unblock = [...blockedSearch, ...blockedAnswers].map((bot) => bot.agent);
    const addSitemap = !(access.sitemaps || []).length && sitemap;
    if (!unblock.length && !addSitemap) return null;
    const content = rewriteRobots(current, { unblock, path: access.path || "/", sitemap: addSitemap ? sitemap : "" });
    return [
      {
        path: "robots.txt",
        description:
          "Your current robots.txt with the changes in robots.txt.diff made. Upload it to your site root in place of the old one.",
        content
      },
      {
        path: "robots.txt.diff",
        content: `# Changes to ${origin}/robots.txt. Lines starting with - are removed, + are added.\n\n${lineDiff(current.replace(/\r\n?/g, "\n").replace(/\n+$/, ""), content.replace(/\n$/, ""))}\n`
      }
    ];
  }
  const lines = [];
  for (const bot of [...blockedSearch, ...blockedAnswers]) {
    lines.push(`# ${bot.agent} (${bot.product}) is blocked${bot.rule ? ` by "${bot.rule}"` : ""}.`);
    lines.push(`User-agent: ${bot.agent}`, "Allow: /", "");
  }
  if (!(access.sitemaps || []).length && sitemap) lines.push(`Sitemap: ${sitemap}`, "");
  if (!lines.length) return null;
  const onlySitemap = !blockedSearch.length && !blockedAnswers.length;
  return {
    path: "robots-additions.txt",
    ...(onlySitemap
      ? { description: "The Sitemap line your robots.txt is missing. Add it and keep everything else in the file." }
      : {}),
    content: `# Add these lines to your existing robots.txt at ${origin}/robots.txt.\n# Remove or narrow the rule each comment names, or the block stays in place.\n\n${lines.join("\n")}`
  };
}

const LLMS_SUMMARY_TODO = "TODO: one sentence on what the site offers and who it is for.";

const TITLE_PARTS = /\s[|\-–—]\s/;

/** @param {string} text */
const squashName = (text) => text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");

/** @param {string} title
 * @param {string} name
 * @returns {string} the title without the site name, with any pipe as an en dash
 */
function titleWithoutBrand(title, name) {
  const brand = squashName(name);
  const parts = title.split(TITLE_PARTS).map((part) => part.trim());
  const kept = brand ? parts.filter((part) => squashName(part) !== brand) : parts;
  return kept
    .join(" – ")
    .replace(/\s*\|\s*/g, " – ")
    .trim();
}

/** @param {string} url */
function llmsPathOf(url) {
  try {
    return new URL(url).pathname;
  } catch {
    return url;
  }
}

/** @param {FixKitReport} [report] */
function llmsFile(report = {}) {
  if (report.llmsTxt?.ok) return null;
  /** @type {Partial<RenderedPageFacts>} */
  const first = report.pages?.[0]?.rendered || {};
  const summaries = (report.pageSummaries || []).filter(
    (page) => Number(page.status) >= 200 && Number(page.status) < 300
  );
  /** @type {Partial<KitPageSummary>} */
  const home = summaries.find((page) => page.url === report.url) || summaries[0] || {};
  const title = first.title || home.title || "";
  const name =
    String(first.openGraph?.siteName || "").trim() ||
    title.split(TITLE_PARTS)[0].trim() ||
    reportHostname(report).replace(/^www\./, "");
  const listed = summaries.filter((page) => String(page.title || "").trim()).slice(0, 25);
  const titled = listed.map((page) => titleWithoutBrand(String(page.title).trim(), name));
  /** @type {Map<string, number>} */
  const seen = new Map();
  for (const text of titled) if (text) seen.set(text, (seen.get(text) || 0) + 1);
  const links = listed
    .map((page, index) => {
      const path = llmsPathOf(page.url);
      const h1 = String(page.h1 || "")
        .replace(/\s+/g, " ")
        .replace(/\|/g, "–")
        .trim();
      const unique = titled[index] && seen.get(titled[index]) === 1 ? titled[index] : "";
      const label = unique || (path === "/" ? "Home" : h1 || pathHeading(page.url) || titled[index] || path);
      return `${label.replaceAll("|", "–")} | ${page.url.replaceAll("|", "%7C")}`;
    })
    .join("\n");
  const summary =
    first.description || first.openGraph?.description || home.description || home.metaDescription || LLMS_SUMMARY_TODO;
  return {
    path: "llms.txt",
    content: llmsTxt({ siteName: name, summary, links: links ? `## Pages\n${links}` : "" }).code
  };
}

const PROJECTION_FIXES = 3;

/** @param {unknown} score @param {{ scoreGain?: unknown }[]} [groups] */
export function fixKitProjection(score, groups = []) {
  const now = Number(score);
  if (score === null || score === undefined || score === "" || !Number.isFinite(now)) return null;
  const top = groups.slice(0, PROJECTION_FIXES);
  const gain = top.reduce((sum, group) => sum + Math.max(0, Number(group.scoreGain) || 0), 0);
  const to = Math.min(100, now + gain);
  return to > now ? { from: now, to, fixes: top.length } : null;
}

/** @param {ReturnType<typeof fixKitProjection>} projection @param {number} total */
function projectionLine(projection, total) {
  if (!projection) return "";
  const which =
    projection.fixes >= total
      ? total === 1
        ? "Fixing it"
        : total === 2
          ? "Fixing both"
          : `Fixing all ${total}`
      : projection.fixes === 1
        ? "Fixing the top problem"
        : `Fixing the top ${projection.fixes}`;
  return ` ${which} could take it to about ${projection.to}.`;
}

/** @param {FixGroup[]} groups @param {CodeFileRef[]} codeFiles */
function extraCodeFixes(groups, codeFiles) {
  const listed = new Set(groups.map((group) => group.key));
  return codeFiles
    .map((file) => ({
      path: file.path,
      page: file.page,
      titles: [...new Set((file.fixes || []).filter((title) => !listed.has(issuePatternKey(title))))]
    }))
    .filter((file) => file.titles.length);
}

const SHOWN_PAGES = 10;
const SHOWN_PROOFS = 3;
const PROOF_CHARS = 240;

/** @param {FixGroup} group */
function foundLines(group) {
  const proofs = group.proofs || [];
  if (!proofs.length) return [];
  if (proofs.length === 1) return [`- Found: ${clipAtWord(proofs[0].proof, PROOF_CHARS)}`];
  const lines = [
    "- Found:",
    ...proofs
      .slice(0, SHOWN_PROOFS)
      .map((entry) => `  - ${entry.page ? `${entry.page}: ` : ""}${clipAtWord(entry.proof, PROOF_CHARS)}`)
  ];
  if (proofs.length > SHOWN_PROOFS) lines.push(`  - and ${proofs.length - SHOWN_PROOFS} more in the report`);
  return lines;
}

/** @param {FixGroup} group @param {CodeFile[]} [codeFiles] */
function snippetNote(group, codeFiles = []) {
  if (group.pages.length < 2 || !group.snippetPage) return "";
  const variants = new Set(group.snippets.values());
  if (variants.size === 1 && group.pages.every((page) => group.snippets.has(page)))
    return "Same code on every page listed.";
  const own = codeFiles.filter(
    (file) =>
      file.page !== group.snippetPage &&
      group.pages.includes(file.page) &&
      (file.fixes || []).some((title) => issuePatternKey(title) === group.key)
  );
  const others = group.pages.length - 1;
  if (own.length >= others) {
    const names = own.slice(0, 3).map((file) => file.path);
    return `Code for ${group.snippetPage} only. Each other page has its own version in ${names.join(", ")}${own.length > 3 ? ` and ${own.length - 3} more ${forCount(own.length - 3, "file", "files")} in code/` : ""}.`;
  }
  return `Code for ${group.snippetPage} only. Adapt it for each other page; don't paste the same text on every page.`;
}

/** @param {FixKitReport} report @param {FixGroup[]} groups @param {CodeFile[]} [codeFiles] */
function fixesMarkdown(report, groups, codeFiles = []) {
  const guide = frameworkGuide(siteFramework(report));
  const projection = fixKitProjection(report.score, groups);
  const lines = [
    `# Fix list for ${report.url || report.origin}`,
    "",
    `Score now: ${report.score ?? "?"}/100.${projectionLine(projection, groups.length)}`,
    groups.length
      ? `${plural(groups.length, "distinct problem")}, most important first. Tick each one off when its "Done when" check passes, then rerun the audit.`
      : "No problems to fix. Keep this kit for the site-root files.",
    ""
  ];
  groups.forEach((group, index) => {
    lines.push(`## ${index + 1}. ${group.title}`);
    lines.push("");
    lines.push(
      `- [ ] ${SEVERITY_LABEL[group.severity]}${group.scoreGain ? ` · about +${group.scoreGain} ${forCount(group.scoreGain, "point", "points")}` : ""}${group.effort ? ` · effort: ${group.effort}` : ""}`
    );
    if (group.pages.length) {
      lines.push(
        `- Pages (${group.pages.length}): ${group.pages.slice(0, SHOWN_PAGES).join(", ")}${group.pages.length > SHOWN_PAGES ? `, and ${group.pages.length - SHOWN_PAGES} more (all in fixes.csv)` : ""}`
      );
    }
    lines.push(...foundLines(group));
    if (group.fix) lines.push(`- Fix: ${group.fix}`);
    const topic = fixTopic(group.title);
    const where = whereToFix(topic, guide);
    if (where)
      lines.push(
        `- Where in ${/** @type {{ name: string }} @description a place to change is only named with a guide */ (guide).name}: ${where}`
      );
    if (group.acceptance) lines.push(`- Done when: ${group.acceptance}`);
    const verify = verifyCommand(topic, group.pages[0] || report.url);
    if (verify) {
      lines.push(
        `- Check${group.pages.length > 1 ? " (first page only; run it again with each other page's address)" : ""}: \`${verify}\``
      );
    }
    if (group.snippet) {
      const note = snippetNote(group, codeFiles);
      if (note) lines.push(`- ${note}`);
      lines.push("", `\`\`\`${snippetLanguage(group.snippet)}`, group.snippet.trim(), "```");
    }
    lines.push("");
  });
  const extras = extraCodeFixes(groups, codeFiles);
  if (extras.length) {
    lines.push(
      "## Also in code/",
      "",
      "Smaller fixes that are ready to paste but not in the list above. Each file says which tag fixes what.",
      ""
    );
    for (const extra of extras) {
      lines.push(`- [ ] **${extra.path}** (${extra.page}): ${extra.titles.join("; ")}`);
    }
    lines.push("");
  }
  return lines.join("\n");
}

/** @param {string | number | Date | null} [value] */
export function fixKitDate(value) {
  const date = new Date(value || "");
  if (Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }).format(
    date
  );
}

/** @type {[RegExp, string][]} */
const FALLBACK_DESCRIPTIONS = [
  [
    /^citations\.csv$/,
    "Directories and listing sites to add your business to, with your details filled in, most important first."
  ],
  [/\.csv$/, "A spreadsheet that goes with the matching problem in FIXES.md."],
  [/\.tsv$/, "A product feed that goes with the matching problem in FIXES.md."],
  [/./, "A file that goes with the matching problem in FIXES.md."]
];

/** @param {FixKitReport} report @param {FixGroup[]} groups @param {CodeFileRef[]} codeFiles @returns {string[]} the open problems the audit found that are neither in FIXES.md's list nor in code/ */
function problemsNotInKit(report, groups, codeFiles) {
  const covered = new Set([
    ...groups.map((group) => group.key),
    ...codeFiles.flatMap((file) => (file.fixes || []).map((title) => issuePatternKey(title)))
  ]);
  const left = (report.findings || [])
    .filter((finding) => isSeverity(finding?.severity))
    .map((finding) => issuePatternKey(finding.title))
    .filter((key) => !covered.has(key));
  return [...new Set(left)];
}

/** @param {FixKitReport} report @param {FixGroup[]} groups @param {CodeFileRef[]} codeFiles @returns {string} what FIXES.md holds, and where any problem it leaves out is */
function fixesDescription(report, groups, codeFiles) {
  const extras = extraCodeFixes(groups, codeFiles).length
    ? ", then the smaller fixes that have ready code in code/"
    : "";
  const left = problemsNotInKit(report, groups, codeFiles);
  const how = "with pages, points, the fix and a done-when check";
  if (!left.length && !extras) return `Every problem the audit found, once each, most important first, ${how}.`;
  const lead = `${plural(groups.length, "problem")} from the audit's fix order, once each, most important first, ${how}${extras}.`;
  if (!left.length) return lead;
  const named = `${left.slice(0, 5).join("; ")}${left.length > 5 ? `; and ${left.length - 5} more` : ""}`;
  return `${lead} Not in this kit: ${plural(left.length, "other problem")} (${named}). ${left.length === 1 ? "It is" : "They are"} on the report's To fix list and in its Excel download.`;
}

/** @param {FixKitReport} report @param {KitFile[]} files @param {FixGroup[]} groups */
function readme(report, files, groups) {
  const pagesFile = files.find((file) => file.path === "pages.csv");
  const platform = reportPlatform(report);
  /** @type {Record<string, string>} */
  const describe = {
    "FIXES.md": fixesDescription(
      report,
      groups,
      files.filter((file) => file.path.startsWith("code/"))
    ),
    "fixes.csv": "The same list for a spreadsheet, Trello, Jira, Asana or Linear import.",
    "AI-PROMPT.txt": "Paste into ChatGPT, Claude or Cursor and it works through the fixes in order.",
    "robots.txt.diff": "What changes in your current robots.txt, line by line. Your other rules stay as they are.",
    "robots-additions.txt": "Lines to add to your robots.txt so search and AI answer crawlers can read the site.",
    "sitemap.xml": "Every indexable page the audit found. Upload it to your site root if you have no sitemap.",
    "llms.txt":
      "A starter llms.txt for AI tools. Check the site name and the summary line that starts with >, and replace that line if it says TODO. Then upload it to your site root.",
    "broken-links.csv": "Every broken link, the page it sits on, and the error. Fix the link or add a redirect.",
    "internal-links.csv":
      "Pages that already mention a weaker page without linking to it, with the words to turn into the link.",
    "user-pages.csv":
      "Search results, share links, print copies and thin user pages that search engines can index, with the exact noindex or canonical tag for each.",
    "pages.csv": pagesCsvDescription(pagesFile?.header),
    "extraction.csv": "What your custom extraction rules found on each page, with the number of matches per rule.",
    ...STORE_FEED_DESCRIPTIONS,
    ...VERTICAL_FILE_DESCRIPTIONS
  };
  const lines = [
    `# SEO Fix Kit files for ${report.url || report.origin}`,
    "",
    `Made from your audit on ${fixKitDate(report.scannedAt) || "the report date"}${platform ? ` (site built with ${platform})` : ""}. ${groups.length ? `${plural(groups.length, "problem")} to fix.` : "No problems to fix."}`,
    "",
    "## What's inside",
    ""
  ];
  for (const file of files) {
    if (file.path.startsWith("code/") || file.path === GROWTH_PLAYBOOK_PATH) continue;
    const text =
      file.description ||
      describe[file.path] ||
      /** @type {[RegExp, string]} @description the last fallback pattern matches every non-empty path */ (
        FALLBACK_DESCRIPTIONS.find(([pattern]) => pattern.test(file.path))
      )[1];
    lines.push(`- **${file.path}**: ${text}`);
  }
  const codeFiles = files.filter((file) => file.path.startsWith("code/"));
  if (codeFiles.length) {
    lines.push(
      `- **code/** (${plural(codeFiles.length, "file")}): ready-to-paste code for each page (head tags and page elements), one file per page.`
    );
  }
  const playbook = files.find((file) => file.path === GROWTH_PLAYBOOK_PATH);
  if (playbook) {
    lines.push(
      `- **${GROWTH_PLAYBOOK_PATH}**: growth work after the fixes, written from this audit's pages and data: ${(playbook.sections || []).join(", ")}.`
    );
  }
  const rootFiles = ["robots.txt", "sitemap.xml", "llms.txt"].filter((name) =>
    files.some((file) => file.path === name)
  );
  const steps = [
    "Start at the top of FIXES.md. Critical problems first.",
    codeFiles.length ? "Paste the code from code/ into each page, or hand the folder to your developer." : "",
    rootFiles.includes("robots.txt")
      ? files.some((file) => file.path === "robots.txt.diff")
        ? "Upload robots.txt to your site root in place of the old one. robots.txt.diff shows what changed."
        : "Upload robots.txt to your site root. Your site has none yet."
      : "",
    rootFiles.includes("sitemap.xml") ? "Upload sitemap.xml to your site root if your site has no sitemap yet." : "",
    rootFiles.includes("llms.txt") ? "Upload llms.txt to your site root once its summary line is filled in." : "",
    files.some((file) => file.path === "robots-additions.txt")
      ? "Add the lines in robots-additions.txt to your robots.txt. Keep everything else in it."
      : "",
    "Rerun the audit in SEO Fix Kit. Each fix shows as fixed or still open."
  ].filter(Boolean);
  lines.push(
    "",
    "## How to use it",
    "",
    ...steps.map((step, index) => `${index + 1}. ${step}`),
    "",
    "Nothing here was applied to your site. Review each change before it goes live. No ranking promise is made."
  );
  return `${lines.join("\n")}\n`;
}

/** @param {FixKitReport} [stored]
 * @returns {KitFile[]} */
export function buildFixKitFiles(stored = {}) {
  /** @type {FixKitReport} */
  const report = withFreshSnippets(stored);
  const groups = groupedFixes(report);
  const codeFiles = headSnippetFiles(report);
  /** @type {KitFile[]} */
  const files = [];
  files.push({ path: "FIXES.md", content: fixesMarkdown(report, groups, codeFiles) });
  files.push({
    path: "fixes.csv",
    content: csv([
      ["Priority", "Severity", "Problem", "Points", "Pages", "Fix", "Done when", "Status"],
      ...groups.map((group, index) => [
        index + 1,
        SEVERITY_LABEL[group.severity],
        group.title,
        group.scoreGain || "",
        group.pages.join(" "),
        group.fix,
        group.acceptance,
        "Open"
      ])
    ])
  });
  const prompt = reportFixPrompt(report, { limit: 15 });
  if (prompt) files.push({ path: "AI-PROMPT.txt", content: `${prompt}\n` });
  const robots = robotsFile(report);
  if (robots) files.push(...[robots].flat());
  const pages = indexablePages(report);
  if (pages.length)
    files.push({
      path: "sitemap.xml",
      content: withMedia(sitemapXml({ urls: pages.join("\n") }).code, report.pageSummaries || [])
    });
  const llms = llmsFile(report);
  if (llms) files.push(llms);
  const broken = brokenLinks(report);
  if (broken.length)
    files.push({ path: "broken-links.csv", content: csv([["Page", "Broken link", "Error"], ...broken]) });
  const linkRows = (report.findings || []).flatMap((finding) => finding.linkSuggestions || []);
  if (linkRows.length)
    files.push({
      path: "internal-links.csv",
      content: csv([
        ["Source page", "Link text", "Target page", "Target link score"],
        ...linkRows.map((row) => [row.source, row.anchor, row.target, row.targetLinkScore])
      ])
    });
  const userRows = userPageRows(report);
  if (userRows.length)
    files.push({
      path: "user-pages.csv",
      content: csv([
        ["Page", "Kind", "Words", "Fix", "Tag to add"],
        ...userRows.map((row) => [row.url, row.kind, row.words ?? "", row.action, row.snippet])
      ])
    });
  const pageRows = pagesCsvRows(report);
  if (pageRows.length) files.push({ path: "pages.csv", header: pageRows[0], content: csv(pageRows) });
  const extractionRows = extractionCsvRows(report.customExtraction);
  if (extractionRows.length) files.push({ path: "extraction.csv", content: csv(extractionRows) });
  const citationRows = citationChecklistRows(report.localSeoPack, {
    website: report.url || "",
    description: report.pages?.[0]?.rendered?.description || report.pages?.[0]?.static?.description || ""
  });
  if (citationRows.length > 1) files.push({ path: "citations.csv", content: csv(citationRows) });
  files.push(...storeFeedFiles(report));
  files.push(...verticalFixFiles(report));
  const expiredRows = expiredItemsCsvRows(report);
  if (expiredRows.length) files.push({ path: "expired-items.csv", content: csv(expiredRows) });
  files.push(...codeFiles);
  const playbook = buildGrowthPlaybook(report);
  if (playbook) files.push(playbook);
  files.unshift({ path: "README.md", content: readme(report, files, groups) });
  return files;
}

/** @param {FixKitReport} [report] */
export function fixKitManifest(report = {}) {
  const files = buildFixKitFiles(report);
  const groups = groupedFixes(report);
  const codeFiles = files.filter((file) => file.path.startsWith("code/")).length;
  const brokenFile = files.find((file) => file.path === "broken-links.csv");
  return {
    problems: groups.length,
    codeFiles,
    brokenLinks: brokenFile ? brokenFile.content.trim().split("\n").length - 1 : 0,
    sitemapPages: indexablePages(report).length,
    files: files
      .filter((file) => !file.path.startsWith("code/") && file.path !== GROWTH_PLAYBOOK_PATH)
      .map((file) => file.path)
  };
}

/** @param {FixKitReport} report */
function reportHostname(report) {
  try {
    return new URL(report.url || report.origin || "").hostname;
  } catch {
    return "";
  }
}

/** @param {FixKitReport} [report] */
export function fixKitFilename(report = {}) {
  return reportExportFilename({ host: reportHostname(report), what: "fix kit", date: report.scannedAt, ext: "zip" });
}

/** @param {FixKitReport} [report] */
export function fixKitZipFiles(report = {}) {
  const folder = fixKitFilename(report).replace(/\.zip$/, "");
  return buildFixKitFiles(report).map((file) => ({
    path: `${folder}/${file.path}`,
    content:
      file.path.endsWith(".csv") && typeof file.content === "string" && !file.content.startsWith("\uFEFF")
        ? `\uFEFF${file.content.replace(/\r?\n/g, "\r\n")}`
        : file.content
  }));
}
