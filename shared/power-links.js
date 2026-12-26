import { contentTokens } from "./aeo-signals.js";
import { stripRawTextBlocks } from "./html.js";
import { LINK_ISSUE_ID, linkMention } from "./fix-apply/content-links.js";
import { LINK_PREFIX, comparableHost, decodeEntities, readLinks } from "./fix-apply/ops.js";
import { brandToken, isBrandQuery } from "./search-opportunities.js";
import { pageKey } from "./search-data.js";

export const POWER_LINK_LIMITS = {
  powerPages: 8,
  perTarget: 3,
  perSource: 5,
  total: 20,
  minPosition: 5,
  maxPosition: 15,
  backlinkWeight: 5
};

export const DEFAULT_SENTENCE = (/** @type {unknown} */ anchor) =>
  `Read more about [${String(anchor).replace(/[[\]]/g, "")}].`;

const MIN_PARAGRAPH = 40;
const SNIPPET = 240;

const pathOf = (/** @type {string} */ url) => {
  try {
    const parsed = new URL(url);
    return `${parsed.pathname}${parsed.search}` || "/";
  } catch {
    return String(url || "");
  }
};

const number = (/** @type {unknown} */ value) => {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
};

const round1 = (/** @type {number} */ value) => Math.round(value * 10) / 10;

/** @typedef {{ query: string, pageUrl: string, clicks: number, impressions: number, position: number }} SearchRow */
/** @typedef {{ url: string, path: string, title: string, inlinks: number, backlinks: number, score: number }} PowerPage */
/** @typedef {{ url: string, path: string, position: number, clicks: number, impressions: number, query: string,
 *   queryClicks: number, queryImpressions: number }} AlmostPage */

/** @param {any} [report] an audit report
 * @returns {SearchRow[]} */
export function searchRows(report = {}) {
  const rows =
    report.keywordRankAudit?.rows || report.keyword_rank_audit?.rows || report.keywordRows || report.keyword_rows || [];
  const out = rows
    .filter((/** @type {any} */ row) => row?.query && row?.pageUrl)
    .map((/** @type {any} */ row) => ({
      query: String(row.query).trim(),
      pageUrl: String(row.pageUrl),
      clicks: number(row.clicks),
      impressions: number(row.impressions),
      position: number(row.position)
    }));
  if (out.length) return out;
  const striking = (report.searchOpportunities || report.search_opportunities)?.strikingDistance || [];
  return striking.flatMap((/** @type {any} */ page) =>
    (page.queries || []).map((/** @type {any} */ query) => ({
      query: String(query.query || "").trim(),
      pageUrl: String(page.url || ""),
      clicks: 0,
      impressions: number(query.impressions),
      position: number(query.position)
    }))
  );
}

/** @param {any} [report] @returns {Map<string, number>} */
function liveBacklinks(report = {}) {
  const counts = new Map();
  for (const row of (report.backlinkAudit || report.backlink_audit)?.rows || []) {
    if (row?.lost || row?.live === false) continue;
    const key = pageKey(row.targetUrl);
    if (key) counts.set(key, (counts.get(key) || 0) + 1);
  }
  return counts;
}

/** @param {any} [report] an audit report
 * @param {number} [limit]
 * @returns {PowerPage[]} */
export function powerPages(report = {}, limit = POWER_LINK_LIMITS.powerPages) {
  const backlinks = liveBacklinks(report);
  const seen = new Set();
  /** @type {PowerPage[]} */
  const pages = [];
  for (const page of report.pageSummaries || report.page_summaries || []) {
    const url = page?.finalUrl || page?.url;
    const key = pageKey(url);
    if (!key || seen.has(key) || page.indexable === false) continue;
    if (page.status && (page.status < 200 || page.status >= 300)) continue;
    seen.add(key);
    const inlinks = number(page.inlinks);
    const links = backlinks.get(key) || 0;
    const score = inlinks + links * POWER_LINK_LIMITS.backlinkWeight;
    if (score > 0) pages.push({ url, path: pathOf(url), title: page.title || "", inlinks, backlinks: links, score });
  }
  return pages.sort((a, b) => b.score - a.score || a.url.localeCompare(b.url)).slice(0, limit);
}

/** @param {any} [report] an audit report
 * @param {SearchRow[]} [rows]
 * @returns {AlmostPage[]} */
export function almostPages(report = {}, rows = searchRows(report)) {
  const site = report.url || report.origin || "";
  const host = comparableHost(site);
  const brand = brandToken(host);
  const blocked = new Set(
    (report.pageSummaries || report.page_summaries || [])
      .filter((/** @type {any} */ page) => page?.indexable === false)
      .map((/** @type {any} */ page) => pageKey(page.finalUrl || page.url))
  );
  /** @type {Map<string, { url: string, clicks: number, impressions: number, weighted: number, queries: SearchRow[] }>} */
  const pages = new Map();
  for (const row of rows) {
    const key = pageKey(row.pageUrl);
    if (!key || blocked.has(key) || (host && comparableHost(row.pageUrl) !== host)) continue;
    const page = pages.get(key) || { url: row.pageUrl, clicks: 0, impressions: 0, weighted: 0, queries: [] };
    page.clicks += row.clicks;
    page.impressions += row.impressions;
    page.weighted += row.position * row.impressions;
    page.queries.push(row);
    pages.set(key, page);
  }
  const performance = new Map(
    ((report.searchPerformance || report.search_performance)?.pages || []).map((/** @type {any} */ page) => [
      pageKey(page.url),
      page
    ])
  );
  /** @type {AlmostPage[]} */
  const out = [];
  for (const [key, page] of pages) {
    const measured = performance.get(key);
    const position =
      number(measured?.position) ||
      (page.impressions ? page.weighted / page.impressions : number(page.queries[0]?.position));
    if (position < POWER_LINK_LIMITS.minPosition || position > POWER_LINK_LIMITS.maxPosition) continue;
    const top = page.queries
      .filter((row) => row.query.length <= 100 && !isBrandQuery(row.query, brand) && contentTokens(row.query).length)
      .sort((a, b) => b.clicks - a.clicks || b.impressions - a.impressions || a.query.localeCompare(b.query))[0];
    if (!top) continue;
    out.push({
      url: page.url,
      path: pathOf(page.url),
      position: round1(position),
      clicks: number(measured?.clicks) || page.clicks,
      impressions: number(measured?.impressions) || page.impressions,
      query: top.query,
      queryClicks: top.clicks,
      queryImpressions: top.impressions
    });
  }
  return out.sort((a, b) => b.impressions - a.impressions || a.position - b.position || a.url.localeCompare(b.url));
}

/** @param {unknown} html */
function withoutHidden(html) {
  let source = String(html || "");
  for (let previous = ""; previous !== source;) {
    previous = source;
    source = stripRawTextBlocks(source.replace(/<!--[\s\S]*?(?:-->|$)/g, ""), [
      "script",
      "style",
      "noscript",
      "template"
    ]);
  }
  return source;
}

/** @param {string} [html] */
function mainHtml(html = "") {
  const source = withoutHidden(html);
  const main =
    /<main\b[^>]*>([\s\S]*?)<\/main\s*>/i.exec(source) || /<article\b[^>]*>([\s\S]*?)<\/article\s*>/i.exec(source);
  return main
    ? main[1]
    : source.replace(/<(header|nav|footer|aside)\b[\s\S]*?<\/\1\s*>/gi, "").replace(/^[\s\S]*?<body\b[^>]*>/i, "");
}

const plainText = (/** @type {string} */ html) =>
  decodeEntities(String(html).replace(/<[^>]*>/g, " "))
    .replace(/\s+/g, " ")
    .trim();

/** @param {string} [html] */
export function paragraphsOf(html = "") {
  const out = [];
  for (const match of mainHtml(html).matchAll(/<p\b[^>]*>([\s\S]*?)<\/p\s*>/gi)) {
    const text = plainText(match[1]);
    if (text.length >= MIN_PARAGRAPH) out.push({ html: match[1], text });
  }
  return out;
}

const snippet = (/** @type {string} */ text) =>
  text.length > SNIPPET ? `${text.slice(0, SNIPPET - 1).trimEnd()}…` : text;

/** @param {string} [html] @param {string} [query] */
export function pickSpot(html = "", query = "") {
  const paragraphs = paragraphsOf(html);
  for (const paragraph of paragraphs) {
    if (linkMention(paragraph.html, query, "#").linked) return { kind: "mention", text: snippet(paragraph.text) };
  }
  const wanted = contentTokens(query);
  /** @type {{ paragraph: { html: string, text: string }, shared: string[] } | null} */
  let best = null;
  for (const paragraph of paragraphs) {
    const words = new Set(contentTokens(paragraph.text));
    const shared = wanted.filter((word) => words.has(word));
    if (shared.length && (!best || shared.length > best.shared.length)) best = { paragraph, shared };
  }
  if (best) return { kind: "related", text: snippet(best.paragraph.text), words: best.shared };
  return { kind: "end", text: "" };
}

/** @param {string} [html] @param {string} [pageUrl] */
export function linkedTargets(html = "", pageUrl = "") {
  return new Set(Object.keys(readLinks(html, pageUrl)).map(pageKey).filter(Boolean));
}

/** @param {any} [report] @returns {Map<string, Set<string>>} */
function crawlLinks(report = {}) {
  const links = new Map();
  for (const edge of (report.crawlIntelligence || report.crawl_intelligence)?.checks?.linkGraph?.edges || []) {
    const from = pageKey(edge?.from);
    const to = pageKey(edge?.to);
    if (!from || !to) continue;
    if (!links.has(from)) links.set(from, new Set());
    links.get(from).add(to);
  }
  return links;
}

/** @param {any} [report] an audit report */
export function powerLinkPlan(report = {}) {
  const rows = searchRows(report);
  return { power: powerPages(report), almost: almostPages(report, rows), rows: rows.length };
}

/** @param {{ report?: any, power?: PowerPage[], almost?: AlmostPage[], htmlByUrl?: Map<string, string>,
 *   limits?: Partial<typeof POWER_LINK_LIMITS> }} [input] */
export function powerLinkSuggestions({
  report = {},
  power = [],
  almost = [],
  htmlByUrl = new Map(),
  limits = {}
} = {}) {
  const caps = { ...POWER_LINK_LIMITS, ...limits };
  const crawl = crawlLinks(report);
  const sources = power
    .filter((page) => typeof htmlByUrl.get(page.url) === "string")
    .map((page) => {
      const html = /** @type {string} */ (htmlByUrl.get(page.url));
      const key = pageKey(page.url);
      return { ...page, key, html, links: new Set([...linkedTargets(html, page.url), ...(crawl.get(key) || [])]) };
    });
  const perSource = new Map();
  const suggestions = [];
  const skipped = { alreadyLinked: 0, self: 0 };
  for (const target of almost) {
    if (suggestions.length >= caps.total) break;
    const targetKey = pageKey(target.url);
    let count = 0;
    for (const source of sources) {
      if (count >= caps.perTarget || suggestions.length >= caps.total) break;
      if (source.key === targetKey) {
        skipped.self += 1;
        continue;
      }
      if (source.links.has(targetKey)) {
        skipped.alreadyLinked += 1;
        continue;
      }
      if ((perSource.get(source.key) || 0) >= caps.perSource) continue;
      const spot = pickSpot(source.html, target.query);
      const value = DEFAULT_SENTENCE(target.query);
      suggestions.push({
        id: `${source.key}>${targetKey}`,
        source: source.url,
        sourcePath: source.path,
        sourceInlinks: source.inlinks,
        sourceBacklinks: source.backlinks,
        target: target.url,
        targetPath: target.path,
        position: target.position,
        impressions: target.impressions,
        clicks: target.clicks,
        anchor: target.query,
        spot,
        op: { pageUrl: source.url, key: `${LINK_PREFIX}${target.url}`, value, issueIds: [LINK_ISSUE_ID] }
      });
      perSource.set(source.key, (perSource.get(source.key) || 0) + 1);
      count += 1;
    }
  }
  return { suggestions, skipped };
}

/** @param {{ power?: unknown[], almost?: unknown[], rows?: number }} [plan]
 * @param {number} [read] power pages whose HTML loaded */
export function powerLinkReason({ power = [], almost = [], rows = 0 } = {}, read = 0) {
  if (!rows) return "no_search_data";
  if (!almost.length) return "no_almost_pages";
  if (!power.length) return "no_power_pages";
  if (!read) return "power_pages_unreadable";
  return "";
}

export const POWER_LINK_REASONS = {
  no_search_data:
    "This report has no Search Console data. Connect Search Console (or import a Search Console export) and run the audit again.",
  no_almost_pages: "No page sits at an average position of 5 to 15 for a non-brand search right now.",
  no_power_pages: "The crawl found no pages with internal links pointing at them.",
  power_pages_unreadable: "Your most-linked pages didn't load just now, so we couldn't check their links. Try again."
};
