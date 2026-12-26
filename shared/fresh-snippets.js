import { issuePatternKey } from "./fix-patterns.js";
import { appendReportDeltaBrief } from "./report-delta.js";
import { buildRepairBrief, siteHeadingContext } from "./audit-engine.js";
import {
  DESCRIPTION_PLACEHOLDER,
  TITLE_PLACEHOLDER,
  descriptionSnippet,
  headingSnippet,
  isBrandHeading,
  titleSnippet
} from "./snippet-builders.js";

const DESCRIPTION_RANGE = [70, 165];
const HEADING_PLACEHOLDER = "<h1>[Name the topic of this page]</h1>";

const decode = (value = "") =>
  String(value)
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&amp;/g, "&");

const descriptionContent = (snippet = "") => {
  const match = String(snippet).match(/<meta[^>]*\bcontent="([^"]*)"/i);
  return match ? decode(match[1]).trim() : null;
};

/** @param {string} snippet @returns {boolean} whether a meta description snippet meets its own done-when rule */
export function descriptionSnippetFits(snippet = "") {
  const content = descriptionContent(snippet);
  if (content === null) return true;
  const length = [...content].length;
  return length >= DESCRIPTION_RANGE[0] && length <= DESCRIPTION_RANGE[1];
}

const isPlaceholder = (snippet = "") =>
  snippet === HEADING_PLACEHOLDER || snippet.includes(DESCRIPTION_PLACEHOLDER) || snippet.includes(TITLE_PLACEHOLDER);

const headingText = (snippet = "") => {
  const match = String(snippet).match(/<h1[^>]*>([\s\S]*?)<\/h1>/i);
  return match ? decode(match[1]).trim() : "";
};

/** @param {string} snippet @param {any} [facts] @param {any} [context] @returns {boolean} whether an H1 snippet names the page rather than only repeating the site name */
const headingSnippetFits = (snippet, facts = {}, context = {}) => {
  const text = headingText(snippet);
  return Boolean(text) && !isBrandHeading(text, facts, context);
};

/** @typedef {import("./audit/types").SnippetFacts} SnippetFacts */
/** @typedef {ReturnType<ReturnType<typeof siteHeadingContext>>} HeadingContext */
/** @typedef {{ build: (facts?: SnippetFacts, context?: HeadingContext) => string, fromSummary?: boolean, check?: (snippet: string, facts?: SnippetFacts, context?: HeadingContext) => boolean }} Builder */

/** @type {Record<string, Builder>} */
const BUILDERS = {
  "Missing H1": { build: headingSnippet, fromSummary: true, check: headingSnippetFits },
  "Missing meta description": { build: descriptionSnippet, check: descriptionSnippetFits },
  "Meta description needs tightening": { build: descriptionSnippet, check: descriptionSnippetFits },
  "Missing or weak title": { build: titleSnippet }
};

/** @param {{ url?: string, pages?: { url?: string, finalUrl?: string, rendered?: unknown }[], pageSummaries?: { url?: string, title?: string }[] }} report */
function pageFacts(report = {}) {
  const facts = new Map();
  for (const page of report.pages || []) {
    if (!page?.rendered || typeof page.rendered !== "object") continue;
    for (const url of [page.url, page.finalUrl]) if (url && !facts.has(url)) facts.set(url, page.rendered);
  }
  const titles = new Map();
  for (const page of report.pageSummaries || []) {
    if (page?.url && page.title) titles.set(page.url, { title: page.title });
  }
  const seen = new Map();
  for (const [url, page] of [...titles, ...facts]) if (!seen.has(url)) seen.set(url, { url, title: page?.title });
  const context = siteHeadingContext([...seen.values()], report.url || "");
  return { facts, titles, context };
}

/** @param {any} item @param {{ facts: Map<string, any>, titles: Map<string, any>, context: (url: string, title: string) => any }} known */
function freshSnippet(item, known) {
  const stored = String(item?.snippet || "");
  if (!stored) return stored;
  const rule = BUILDERS[issuePatternKey(item.title)];
  if (!rule) return stored;
  const page = item.pageUrl || "";
  const facts = known.facts.get(page) || (rule.fromSummary ? known.titles.get(page) : null);
  const context = known.context(page, facts?.title || "");
  let snippet = stored;
  if (facts) {
    const built = rule.build(facts, context);
    const storedUsable = !isPlaceholder(stored) && (!rule.check || rule.check(stored, facts, context));
    snippet = isPlaceholder(built) && storedUsable ? stored : built;
  }
  return rule.check && !rule.check(snippet, facts || {}, context) ? "" : snippet;
}

/** @param {any} report @returns {any} the report with title, H1 and description snippets rebuilt from its stored page facts, and stored ones that fail their own done-when rule dropped */
export function withFreshSnippets(report = {}) {
  const known = pageFacts(report);
  const refresh = (/** @type {any[] | undefined} */ list) =>
    Array.isArray(list)
      ? list.map((item) => {
          if (!item?.snippet) return item;
          const snippet = freshSnippet(item, known);
          return snippet === item.snippet ? item : { ...item, snippet: snippet || null };
        })
      : list;
  return { ...report, repairPlan: refresh(report.repairPlan), findings: refresh(report.findings) };
}

/** @param {any} report @returns {string} the repair brief rebuilt from the stored report, or the stored brief when the report lacks what a rebuild needs */
export function repairBriefForDownload(report = {}) {
  const stored = report.repairBrief || "# SEO Fix Kit repair brief\n";
  const complete =
    !report.storageNote &&
    report.summary &&
    Array.isArray(report.findings) &&
    Array.isArray(report.repairPlan) &&
    (report.pages === undefined || Array.isArray(report.pages));
  if (!complete) return stored;
  try {
    const brief = buildRepairBrief({ ...withFreshSnippets(report), pages: report.pages || [] });
    return report.reportDelta ? appendReportDeltaBrief(brief, report.reportDelta) : brief;
  } catch {
    return stored;
  }
}
