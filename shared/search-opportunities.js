import { hasNoindex } from "./robots-directives.js";
// upstream: analyses and thresholds adapted from the google-search-console skill in github.com/Illyism/seo-skills (MIT License, Copyright (c) 2026 Ilias Ism).
import { goldenPages } from "./golden-pages.js";
import { hostKey, pageKey } from "./search-data.js";
import { pathOnly as path } from "./url.js";
import { forCount } from "./for-count.js";

/** @typedef {import("./audit/types").AuditPage} AuditPage */
/** @typedef {import("./audit/types").RepairPlanItem} RepairPlanItem */
/** @typedef {import("./search-data.js").SearchConsoleRow} SearchConsoleRow */
/** @typedef {import("./golden-pages.js").QueryPageRow} QueryPageRow */
/** @typedef {{ query: string, clicks: number, impressions: number, weighted: number, pages: QueryPageRow[] }} QueryGroup */
/** @typedef {{ googleAiImpressions: number, answerCitations: number, bingCitations: number }} AiCitation */
/** @typedef {{ indexStatusResult?: { verdict?: string, robotsTxtState?: string, indexingState?: string, pageFetchState?: string, userCanonical?: string, googleCanonical?: string, coverageState?: string, lastCrawlTime?: string } } | null} InspectionResult */
/** @typedef {{ path?: unknown, errors?: unknown, warnings?: unknown, lastDownloaded?: unknown, isPending?: unknown }} SearchConsoleSitemap */
/** @typedef {{ host: string, range?: unknown, queries?: SearchConsoleRow[], previousQueries?: SearchConsoleRow[] | null, longQueries?: SearchConsoleRow[], gscPages?: SearchConsoleRow[], gscPagesPrevious?: SearchConsoleRow[] | null, inspections?: { url: string, result?: InspectionResult }[] | null, sitemaps?: SearchConsoleSitemap[] | null, aiPages?: unknown, aiCitedUrls?: unknown, bingAiPages?: unknown, now?: number }} SearchOpportunityInput */
/** @typedef {Omit<ReturnType<typeof buildSearchOpportunities>, "unseenCrawledPages" | "goldenPages"> & { unseenCrawledPages: string[], goldenPages: ReturnType<typeof import("./golden-pages.js").gateGoldenPages> }} SearchOpportunities */

export const SEARCH_CONSOLE_ROW_LIMIT = 5000;
export const INSPECTION_LIMIT = 15;
export const LIST_LIMIT = 15;
const SMALL_SITE_IMPRESSIONS = 50_000;
const STALE_SITEMAP_DAYS = 30;
const DAY_MS = 86_400_000;

export const CTR_FLOORS = [
  { maxPosition: 1.5, floor: 0.14 },
  { maxPosition: 2.5, floor: 0.07 },
  { maxPosition: 3.5, floor: 0.045 },
  { maxPosition: 5.5, floor: 0.025 },
  { maxPosition: 8, floor: 0.012 }
];

/** @param {number} position */
export function ctrFloor(position) {
  if (!(position >= 1)) return 0;
  return CTR_FLOORS.find((band) => position <= band.maxPosition)?.floor || 0;
}

const SECOND_LEVEL = new Set(["co", "com", "net", "org", "gov", "ac", "edu"]);

/** @param {unknown} host */
export function brandToken(host) {
  const parts = hostKey(host).split(".").filter(Boolean);
  if (parts.length < 2) return "";
  const tld = parts[parts.length - 1];
  const second = parts[parts.length - 2];
  const label = parts.length >= 3 && tld.length === 2 && SECOND_LEVEL.has(second) ? parts[parts.length - 3] : second;
  const token = label.replace(/[^a-z0-9]/g, "");
  return token.length >= 3 ? token : "";
}

/** @param {unknown} query @param {string} brand */
export function isBrandQuery(query, brand) {
  if (!brand) return false;
  return String(query || "")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "")
    .includes(brand);
}

/** @param {unknown} value */
function metric(value) {
  const number = Number(value);
  return Number.isFinite(number) && number > 0 ? number : 0;
}

/** @param {unknown} query */
export function wordCount(query) {
  return String(query || "")
    .trim()
    .split(/\s+/)
    .filter(Boolean).length;
}

/** @param {unknown} url */
function hostOf(url) {
  try {
    return new URL(String(url || "")).hostname;
  } catch {
    return "";
  }
}

/** @param {SearchConsoleRow[]} [rows] @param {string} [host] */
export function queryPageRows(rows = [], host = "") {
  const wanted = hostKey(host);
  /** @type {Map<string, QueryPageRow>} */
  const merged = new Map();
  for (const row of Array.isArray(rows) ? rows : []) {
    const query = String(row?.keys?.[0] || "")
      .trim()
      .toLowerCase();
    const page = String(row?.keys?.[1] || "");
    const key = pageKey(page);
    if (!query || !key || hostKey(hostOf(page)) !== wanted) continue;
    const impressions = metric(row.impressions);
    const clicks = Math.min(metric(row.clicks), impressions);
    const position = metric(row.position);
    const id = `${query}\n${key}`;
    const old = merged.get(id);
    if (!old) {
      merged.set(id, { query, page, clicks, impressions, position });
      continue;
    }
    const total = old.impressions + impressions;
    old.position = total > 0 ? (old.position * old.impressions + position * impressions) / total : old.position;
    old.clicks += clicks;
    old.impressions = total;
  }
  return [...merged.values()];
}

/** @param {QueryPageRow[]} rows */
function byQuery(rows) {
  /** @type {Map<string, QueryGroup>} */
  const queries = new Map();
  for (const row of rows) {
    const entry = queries.get(row.query) || { query: row.query, clicks: 0, impressions: 0, weighted: 0, pages: [] };
    entry.clicks += row.clicks;
    entry.impressions += row.impressions;
    entry.weighted += row.position * row.impressions;
    entry.pages.push(row);
    queries.set(row.query, entry);
  }
  return queries;
}

/** @param {number} value */
const round1 = (value) => Math.round(value * 10) / 10;
/** @template T @param {Iterable<T>} items @param {(item: T) => number} score @param {number} [limit] @returns {T[]} */
const topBy = (items, score, limit = LIST_LIMIT) => [...items].sort((a, b) => score(b) - score(a)).slice(0, limit);

/** @param {QueryPageRow[]} rows @param {{ brand?: string, minImpressions?: number }} [options] */
export function strikingDistancePages(rows, { brand = "", minImpressions = 100 } = {}) {
  /** @type {Map<string, { url: string, impressions: number, clicks: number, queries: { query: string, impressions: number, position: number }[] }>} */
  const pages = new Map();
  for (const row of rows) {
    if (row.position < 5 || row.position > 20 || row.impressions < minImpressions) continue;
    if (isBrandQuery(row.query, brand)) continue;
    const key = pageKey(row.page);
    const page = pages.get(key) || { url: row.page, impressions: 0, clicks: 0, queries: [] };
    page.impressions += row.impressions;
    page.clicks += row.clicks;
    page.queries.push({ query: row.query, impressions: row.impressions, position: round1(row.position) });
    pages.set(key, page);
  }
  return topBy(pages.values(), (page) => page.impressions).map((page) => ({
    ...page,
    queries: topBy(page.queries, (query) => query.impressions, 5)
  }));
}

/** @param {QueryPageRow[]} rows @param {{ brand?: string, minImpressions?: number }} [options] */
export function ctrLeaks(rows, { brand = "", minImpressions = 200 } = {}) {
  const leaks = [];
  for (const row of rows) {
    if (row.position < 1 || row.position > 8 || row.impressions < minImpressions) continue;
    if (isBrandQuery(row.query, brand)) continue;
    const floor = ctrFloor(row.position);
    const ctr = row.impressions ? row.clicks / row.impressions : 0;
    if (!(ctr < floor)) continue;
    leaks.push({
      query: row.query,
      url: row.page,
      impressions: row.impressions,
      clicks: row.clicks,
      position: round1(row.position),
      ctr,
      expectedCtr: floor,
      missedClicks: Math.max(1, Math.round(floor * row.impressions - row.clicks))
    });
  }
  return topBy(leaks, (leak) => leak.missedClicks);
}

/** @param {QueryPageRow[]} current @param {QueryPageRow[]} previous @param {{ previousComplete?: boolean }} [options] */
export function breakoutQueries(current, previous, { previousComplete = true } = {}) {
  const before = byQuery(previous);
  /** @type {{ query: string, url: string, impressions: number, previousImpressions: number, position: number, kind: string }[]} */
  const breakouts = [];
  /** @type {{ query: string, url: string, impressions: number, previousImpressions: number, position: number }[]} */
  const fanOut = [];
  for (const entry of byQuery(current).values()) {
    const old = before.get(entry.query);
    const previousImpressions = old?.impressions || 0;
    const lead = topBy(entry.pages, (page) => page.impressions, 1)[0];
    const item = {
      query: entry.query,
      url: lead?.page || "",
      impressions: entry.impressions,
      previousImpressions,
      position: entry.impressions ? round1(entry.weighted / entry.impressions) : 0
    };
    const isNew = !old && previousComplete && entry.impressions >= 50;
    const spiked = previousImpressions > 0 && entry.impressions >= 75 && entry.impressions >= 3 * previousImpressions;
    if (isNew || spiked) breakouts.push({ ...item, kind: isNew ? "new" : "spike" });
    if (wordCount(entry.query) >= 5 && entry.impressions >= 20) fanOut.push(item);
  }
  return { breakouts: topBy(breakouts, (item) => item.impressions), fanOut: topBy(fanOut, (item) => item.impressions) };
}

export const COMPARISON_QUERY =
  /\b(vs|versus|compare|compared|comparing|comparisons?|alternatives?|competitors?|instead of|replacements?|better than|difference between|switch from|switching from)\b/i;
export const QUESTION_QUERY =
  /^(who|what|when|where|why|how|which|can|could|should|would|will|do|does|did|is|are|was|were|has|have)\b/i;
const COMPARISON_PAGE = /(?:^|[/_.-])(vs|versus|compar\w*|alternatives?|competitors?)(?:$|[/_.-])/i;
const MIN_INTENT_IMPRESSIONS = 20;

/** @param {QueryPageRow[]} rows @param {RegExp} pattern @param {string} brand */
function intentEntries(rows, pattern, brand) {
  const entries = [];
  for (const entry of byQuery(rows).values()) {
    if (!pattern.test(entry.query) || entry.impressions < MIN_INTENT_IMPRESSIONS) continue;
    const position = entry.impressions ? entry.weighted / entry.impressions : 0;
    const ctr = entry.impressions ? entry.clicks / entry.impressions : 0;
    const lead = topBy(entry.pages, (page) => page.impressions, 1)[0];
    entries.push({
      query: entry.query,
      url: lead?.page || "",
      impressions: entry.impressions,
      clicks: entry.clicks,
      position: round1(position),
      ctr,
      brand: isBrandQuery(entry.query, brand),
      lowClicks: ctr < Math.max(ctrFloor(position), 0.01)
    });
  }
  return entries;
}

/** @param {string} url */
function urlPath(url) {
  try {
    return new URL(url).pathname;
  } catch {
    return "";
  }
}

/** @param {QueryPageRow[]} rows @param {{ brand?: string }} [options] */
export function comparisonQueries(rows, { brand = "" } = {}) {
  return topBy(
    intentEntries(rows, COMPARISON_QUERY, brand).filter(
      (item) => (item.position >= 4 && item.position <= 20) || (item.impressions >= 100 && item.lowClicks)
    ),
    (item) => item.impressions
  ).map(({ lowClicks, ...item }) => {
    const dedicated = COMPARISON_PAGE.test(urlPath(item.url));
    return { ...item, lowClicks, action: dedicated ? "update" : "create", suggestedPath: `/${slug(item.query)}` };
  });
}

/** @param {QueryPageRow[]} rows @param {{ brand?: string }} [options] */
export function questionQueries(rows, { brand = "" } = {}) {
  return topBy(
    intentEntries(rows, QUESTION_QUERY, brand).filter((item) => item.lowClicks && item.position <= 30),
    (item) => item.impressions
  ).map((item) => ({ ...item, heading: questionHeading(item.query) }));
}

/** @param {unknown} text */
export function slug(text) {
  return String(text || "")
    .toLowerCase()
    .replace(/\bversus\b/g, "vs")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);
}

/** @param {unknown} text */
export function titleCase(text) {
  return String(text || "")
    .trim()
    .split(/\s+/)
    .map((word) =>
      /^(vs|or|and|of|to|for|the|a|an|in|on)$/.test(word) ? word : `${word[0]?.toUpperCase() || ""}${word.slice(1)}`
    )
    .join(" ")
    .replace(/^./, (char) => char.toUpperCase());
}

/** @param {unknown} query */
export function questionHeading(query) {
  const text = String(query || "")
    .trim()
    .replace(/\s+/g, " ")
    .replace(/[?.!\s]+$/, "");
  return text ? `${text[0].toUpperCase()}${text.slice(1)}?` : "";
}

/** @param {QueryPageRow[]} rows */
export function cannibalization(rows) {
  const groups = [];
  for (const entry of byQuery(rows).values()) {
    if (entry.impressions < 100 || entry.pages.length < 2) continue;
    const owned = entry.pages.some(
      (page) => page.position > 0 && page.position <= 2.5 && entry.clicks > 0 && page.clicks >= 0.85 * entry.clicks
    );
    if (owned) continue;
    const position = entry.weighted / entry.impressions;
    if (position < 4) continue;
    const competing = entry.pages.filter((page) => page.impressions >= 0.15 * entry.impressions);
    if (competing.length < 2) continue;
    groups.push({
      query: entry.query,
      impressions: entry.impressions,
      clicks: entry.clicks,
      position: round1(position),
      pages: topBy(competing, (page) => page.impressions, 5).map((page) => ({
        url: page.page,
        impressions: page.impressions,
        clicks: page.clicks,
        position: round1(page.position),
        share: page.impressions / entry.impressions
      }))
    });
  }
  return topBy(groups, (group) => group.impressions, 10);
}

/** @description How often AI answers point at each of the site's pages, keyed by pageKey: impressions in Google AI
 *   Overviews and AI Mode (Search Console's generative AI scope), citations in the answers the site's AI visibility
 *   checks sampled, and citations in a Bing AI Performance export.
 * @param {{ aiPages?: unknown, citedUrls?: unknown, bingPages?: unknown }} input
 * @param {string} [host] only pages on this host count; empty counts every page
 * @returns {Map<string, { googleAiImpressions: number, answerCitations: number, bingCitations: number }>}
 */
export function aiCitationIndex({ aiPages, citedUrls, bingPages } = {}, host = "") {
  const wanted = host ? hostKey(host) : "";
  /** @type {Map<string, AiCitation>} */
  const index = new Map();
  /** @param {unknown} url @param {keyof AiCitation} field @param {number} amount */
  const bump = (url, field, amount) => {
    const key = pageKey(url);
    if (!key || !(amount > 0)) return;
    if (wanted && hostKey(hostOf(url)) !== wanted) return;
    const entry = index.get(key) || { googleAiImpressions: 0, answerCitations: 0, bingCitations: 0 };
    entry[field] += amount;
    index.set(key, entry);
  };
  for (const row of Array.isArray(aiPages) ? aiPages : [])
    bump(row?.keys?.[0], "googleAiImpressions", metric(row?.impressions));
  for (const url of Array.isArray(citedUrls) ? citedUrls : []) bump(url, "answerCitations", 1);
  for (const row of Array.isArray(bingPages) ? bingPages : []) bump(row?.key, "bingCitations", metric(row?.citations));
  return index;
}

/** @param {AiCitation | undefined} ai */
const aiWeight = (ai) => (ai ? ai.answerCitations + ai.bingCitations : 0);
/** @param {AiCitation | undefined} ai */
const aiCited = (ai) => Boolean(ai && (ai.answerCitations || ai.bingCitations || ai.googleAiImpressions));

/** @description Adds what AI answers cite to each split search: every page gets its AI numbers, and the group says
 *   which page to keep and whether merging is safe. A page AI answers already cite is the one to keep, because a
 *   301 sends people on but drops the passage the answer quoted until the engine finds it again. When AI cites
 *   more than one of the pages, each holds a different answer, so the advice is to retitle them apart, not merge.
 * @template {{ query: string, pages: { url: string, clicks: number, impressions: number }[] }} G
 * @param {G[]} groups
 * @param {Map<string, AiCitation> | null | undefined} index
 * @returns {(Omit<G, "pages"> & { pages: (G["pages"][number] & { ai?: AiCitation })[], keep?: string, aiAdvice?: string })[]}
 */
export function withAiCitations(groups, index) {
  if (!index?.size) return groups;
  return groups.map((group) => {
    /** @type {(G["pages"][number] & { ai?: AiCitation })[]} */
    const pages = group.pages.map((page) => {
      const ai = index.get(pageKey(page.url));
      return aiCited(ai) ? { ...page, ai } : page;
    });
    const cited = /** @type {(G["pages"][number] & { ai: AiCitation })[]} the filter keeps the pages that have ai */ (
      pages.filter((page) => page.ai)
    ).sort(
      (a, b) =>
        aiWeight(b.ai) - aiWeight(a.ai) ||
        b.ai.googleAiImpressions - a.ai.googleAiImpressions ||
        b.clicks - a.clicks ||
        b.impressions - a.impressions
    );
    if (!cited.length) return { ...group, pages };
    return { ...group, pages, keep: cited[0].url, aiAdvice: cited.length > 1 ? "retitle" : "merge-into-cited" };
  });
}

/** @param {{ googleAiImpressions: number, answerCitations: number, bingCitations: number }} ai */
export function aiCitationLabel(ai) {
  const parts = [];
  if (ai.answerCitations) parts.push(`${ai.answerCitations} AI answer citation${ai.answerCitations === 1 ? "" : "s"}`);
  if (ai.bingCitations) parts.push(`${ai.bingCitations} Bing AI citation${ai.bingCitations === 1 ? "" : "s"}`);
  if (ai.googleAiImpressions)
    parts.push(
      forCount(
        ai.googleAiImpressions,
        "1 Google AI impression",
        `${new Intl.NumberFormat("en-US").format(ai.googleAiImpressions)} Google AI impressions`
      )
    );
  return parts.join(", ");
}

/** @param {SearchConsoleRow[] | null} [currentPages] @param {SearchConsoleRow[] | null} [previousPages] @param {string} [host] @param {{ minImpressions?: number }} [options] */
export function vanishedPages(currentPages = [], previousPages = [], host = "", { minImpressions = 50 } = {}) {
  const wanted = hostKey(host);
  /** @type {Set<string>} */
  const now = new Set();
  for (const row of currentPages || []) {
    if (metric(row?.impressions) > 0) now.add(pageKey(row?.keys?.[0]));
  }
  /** @type {Map<string, { url: string, previousImpressions: number, previousClicks: number }>} */
  const lost = new Map();
  for (const row of previousPages || []) {
    const url = String(row?.keys?.[0] || "");
    const key = pageKey(url);
    if (!key || now.has(key) || hostKey(hostOf(url)) !== wanted) continue;
    const page = lost.get(key) || { url, previousImpressions: 0, previousClicks: 0 };
    page.previousImpressions += metric(row.impressions);
    page.previousClicks += metric(row.clicks);
    lost.set(key, page);
  }
  return topBy(
    [...lost.values()].filter((page) => page.previousImpressions >= minImpressions),
    (page) => page.previousImpressions
  );
}

/** @param {unknown} siteUrl @param {unknown} url */
export function inPropertyScope(siteUrl, url) {
  const site = String(siteUrl || "");
  if (!pageKey(url)) return false;
  if (site.startsWith("sc-domain:")) {
    const domain = hostKey(site.slice("sc-domain:".length));
    const host = hostKey(hostOf(url));
    return Boolean(domain) && (host === domain || host.endsWith(`.${domain}`));
  }
  return Boolean(site) && String(url).startsWith(site);
}

/** @param {unknown} siteUrl @param {unknown} host */
export function propertyIsSubsection(siteUrl, host) {
  const site = String(siteUrl || "");
  const wanted = hostKey(host);
  if (!site || !wanted) return false;
  if (site.startsWith("sc-domain:")) {
    const domain = hostKey(site.slice("sc-domain:".length));
    return !(wanted === domain || wanted.endsWith(`.${domain}`));
  }
  try {
    const url = new URL(site);
    return hostKey(url.hostname) !== wanted || url.pathname !== "/";
  } catch {
    return true;
  }
}

/** @param {{ limit?: number, host?: string, siteUrl?: string, targetUrl?: string, vanished?: { url: string }[], ga4Pages?: { path?: string, keyEvents?: unknown }[], gscPages?: SearchConsoleRow[] }} input */
export function inspectionCandidates(input) {
  const limit = input.limit ?? INSPECTION_LIMIT;
  const host = hostKey(input.host);
  /** @type {Set<string>} */
  const seen = new Set();
  /** @type {string[]} */
  const picked = [];
  /** @param {unknown} url */
  const add = (url) => {
    const key = pageKey(url);
    if (picked.length >= limit || !key || seen.has(key) || !inPropertyScope(input.siteUrl, url)) return;
    seen.add(key);
    picked.push(String(url));
  };
  add(input.targetUrl);
  for (const page of input.vanished || []) add(page.url);
  const scheme = String(input.siteUrl || "").startsWith("http://") ? "http" : "https";
  const prefixHost = String(input.siteUrl || "").startsWith("http") ? hostOf(input.siteUrl) : host;
  for (const page of [...(input.ga4Pages || [])]
    .filter((page) => metric(page.keyEvents) > 0 && String(page.path || "").startsWith("/"))
    .sort((a, b) => metric(b.keyEvents) - metric(a.keyEvents))) {
    add(`${scheme}://${prefixHost}${page.path}`);
  }
  for (const row of [...(input.gscPages || [])].sort((a, b) => metric(b.impressions) - metric(a.impressions))) {
    add(String(row?.keys?.[0] || ""));
  }
  return picked;
}

/** @type {Record<string, string>} */
const FETCH_PROBLEMS = {
  SOFT_404: "Google sees a soft 404",
  BLOCKED_ROBOTS_TXT: "robots.txt blocks Googlebot",
  NOT_FOUND: "returns 404",
  ACCESS_DENIED: "returns 401",
  ACCESS_FORBIDDEN: "returns 403",
  BLOCKED_4XX: "returns a 4xx error",
  SERVER_ERROR: "returns a 5xx error",
  REDIRECT_ERROR: "has a redirect error",
  INTERNAL_CRAWL_ERROR: "Google hit an internal crawl error",
  INVALID_URL: "has an invalid URL"
};

/** @param {string} url @param {InspectionResult | undefined} result */
export function classifyInspection(url, result) {
  const status = result?.indexStatusResult || {};
  const verdict = String(status.verdict || "VERDICT_UNSPECIFIED");
  /** @type {string[]} */
  const problems = [];
  if (status.robotsTxtState === "DISALLOWED") problems.push("robots.txt blocks Googlebot");
  if (status.indexingState === "BLOCKED_BY_META_TAG") problems.push("a noindex meta tag blocks indexing");
  if (status.indexingState === "BLOCKED_BY_HTTP_HEADER")
    problems.push("an X-Robots-Tag noindex header blocks indexing");
  const fetchProblem = FETCH_PROBLEMS[String(status.pageFetchState || "")];
  if (fetchProblem && !problems.includes(fetchProblem)) problems.push(fetchProblem);
  const userCanonical = String(status.userCanonical || "");
  const googleCanonical = String(status.googleCanonical || "");
  const canonicalMismatch = Boolean(
    userCanonical && googleCanonical && pageKey(userCanonical) !== pageKey(googleCanonical)
  );
  if (canonicalMismatch) problems.push("Google picked a different canonical than the page declares");
  const indexed = verdict === "PASS";
  if (!indexed && !problems.length && status.coverageState) problems.push(String(status.coverageState));
  return {
    url,
    indexed,
    verdict,
    coverageState: String(status.coverageState || ""),
    lastCrawlTime: String(status.lastCrawlTime || ""),
    googleCanonical,
    userCanonical,
    problems
  };
}

/** @param {SearchConsoleSitemap[] | null} [sitemaps] @param {number} [now] */
export function sitemapProblems(sitemaps = [], now = Date.now()) {
  const list = Array.isArray(sitemaps) ? sitemaps : [];
  if (!list.length) return [{ path: "", problem: "No sitemap is submitted in Search Console" }];
  /** @type {{ path: string, problem: string }[]} */
  const problems = [];
  for (const sitemap of list) {
    const path = String(sitemap?.path || "");
    const errors = metric(sitemap?.errors);
    const warnings = metric(sitemap?.warnings);
    const downloaded = Date.parse(String(sitemap?.lastDownloaded || ""));
    if (errors) problems.push({ path, problem: `${errors} ${errors === 1 ? "error" : "errors"}` });
    if (warnings) problems.push({ path, problem: `${warnings} ${warnings === 1 ? "warning" : "warnings"}` });
    if (sitemap?.isPending) problems.push({ path, problem: "Google has not processed it yet" });
    else if (Number.isFinite(downloaded) && now - downloaded > STALE_SITEMAP_DAYS * DAY_MS) {
      problems.push({
        path,
        problem: forCount(
          Math.floor((now - downloaded) / DAY_MS),
          "last read by Google 1 day ago",
          `last read by Google ${Math.floor((now - downloaded) / DAY_MS)} days ago`
        )
      });
    }
  }
  return problems;
}

/** @param {SearchOpportunityInput} input */
export function buildSearchOpportunities(input) {
  const host = input.host;
  const brand = brandToken(host);
  const current = queryPageRows(input.queries || [], host);
  const previous = queryPageRows(input.previousQueries || [], host);
  const long = queryPageRows(input.longQueries || [], host);
  const totalImpressions = current.reduce((sum, row) => sum + row.impressions, 0);
  const small = totalImpressions < SMALL_SITE_IMPRESSIONS;
  const compared = input.previousQueries != null;
  const { breakouts, fanOut } = compared
    ? breakoutQueries(current, previous, {
        previousComplete:
          /** @type {SearchConsoleRow[]} compared means it is not null */ (input.previousQueries).length <
          SEARCH_CONSOLE_ROW_LIMIT
      })
    : { breakouts: [], fanOut: [] };
  const inspected = (input.inspections || []).map((entry) => classifyInspection(entry.url, entry.result));
  const report = {
    status: "ready",
    range: input.range || null,
    brand,
    thresholds: { strikingMinImpressions: small ? 30 : 100, ctrMinImpressions: 200 },
    truncated: (input.queries || []).length >= SEARCH_CONSOLE_ROW_LIMIT,
    strikingDistance: strikingDistancePages(current, { brand, minImpressions: small ? 30 : 100 }),
    ctrLeaks: ctrLeaks(current, { brand }),
    goldenPages: goldenPages(current, {
      brandMatch: (query) => isBrandQuery(query, brand),
      inspections: inspected,
      minImpressions: small ? 50 : 100
    }),
    breakouts,
    fanOut,
    cannibalization: withAiCitations(
      cannibalization(long.length ? long : current),
      aiCitationIndex({ aiPages: input.aiPages, citedUrls: input.aiCitedUrls, bingPages: input.bingAiPages }, host)
    ),
    comparisons: comparisonQueries(current, { brand }),
    questions: questionQueries(current, { brand }),
    vanishedPages: input.gscPagesPrevious === null ? [] : vanishedPages(input.gscPages, input.gscPagesPrevious, host),
    index: {
      inspected: inspected.length,
      notIndexed: inspected.filter((entry) => !entry.indexed || entry.problems.length),
      checked: input.inspections != null
    },
    sitemaps: input.sitemaps == null ? null : sitemapProblems(input.sitemaps, input.now ?? Date.now()),
    unseenCrawledPages: []
  };
  const empty = !current.length && !report.vanishedPages.length && !inspected.length && !(report.sitemaps || []).length;
  return { ...report, status: empty ? "empty" : "ready" };
}

/** @param {(AuditPage | null | undefined)[] | null} [pages] @param {Set<string> | null} [seenKeys] */
export function unseenCrawledPages(pages = [], seenKeys = null) {
  if (!seenKeys?.size) return [];
  /** @type {Map<string, string>} */
  const unseen = new Map();
  for (const page of pages || []) {
    const url = String(page?.finalUrl || page?.url || "");
    const code = Number(page?.status ?? 200);
    const key = pageKey(url);
    if (
      !key ||
      page?.isHtml === false ||
      code < 200 ||
      code >= 300 ||
      [page?.rendered?.robots, page?.static?.robots, page?.headers?.["x-robots-tag"]].some((value) => hasNoindex(value))
    )
      continue;
    if (seenKeys.has(key) || unseen.has(key)) continue;
    unseen.set(key, url);
  }
  return [...unseen.values()].slice(0, LIST_LIMIT);
}

/** @param {number} value */
const pct = (value) => `${Math.round(value * 1000) / 10}%`;
/** @param {number | undefined} value */
const count = (value) => new Intl.NumberFormat("en-US").format(Math.round(value || 0));
const PLAIN_CANNIBALIZATION_FIX =
  "Pick one page per search. Merge overlapping pages with a single 301, fix canonicals and URL variants, or retitle the pages so each targets a clearly different search.";

/** @param {Array<{ query: string, keep?: string, aiAdvice?: string }>} groups */
function cannibalizationFix(groups) {
  const advised = groups.filter((group) => group.keep);
  if (!advised.length) return PLAIN_CANNIBALIZATION_FIX;
  const lines = advised
    .slice(0, 3)
    .map((group) =>
      group.aiAdvice === "retitle"
        ? `For "${group.query}", AI answers cite more than one of the pages, so retitle each to a different search instead of merging; if you must merge, keep ${path(group.keep)} and carry the quoted passages over.`
        : `For "${group.query}", keep ${path(group.keep)}: AI answers already cite it, so merge the others into it with a 301 and move their unique facts across, never the other way round.`
    );
  return `${PLAIN_CANNIBALIZATION_FIX} ${lines.join(" ")}`;
}

/** @param {SearchOpportunities | null | undefined} report */
export function searchOpportunityRepairs(report) {
  if (report?.status !== "ready") return [];
  /** @type {RepairPlanItem[]} */
  const items = [];
  /** @param {{ affectedPages: { url: string }[], [field: string]: unknown }} item */
  const add = (item) =>
    items.push({
      priority: items.length + 1,
      confidence: "needs-review",
      estimatedEffort: "30-90 min",
      workType: "content",
      source: "search-console-opportunities",
      acceptance: "Rerun the audit in two to four weeks and check Search Console shows the change.",
      ...item,
      pageUrl: item.affectedPages?.[0]?.url || "",
      pageLabel: item.affectedPages?.[0] ? path(item.affectedPages[0].url) : ""
    });
  const blocked = report.index.notIndexed.filter((entry) => entry.problems.length);
  if (blocked.length) {
    const lead = blocked[0];
    add({
      issueId: "search-console-index-blockers",
      severity: blocked.some((entry) => /robots|noindex|404|5xx/.test(entry.problems.join(" ")))
        ? "critical"
        : "warning",
      title: "Google reports indexing problems on pages that matter",
      affectedPages: blocked.map((entry) => ({ url: entry.url })),
      proof: `Search Console URL Inspection found ${blocked.length} of ${report.index.inspected} checked ${blocked.length === 1 ? "page" : "pages"} with a problem, led by ${path(lead.url)}: ${lead.problems.join("; ")}.`,
      fix: "Remove stray noindex tags or headers and robots.txt blocks, fix 4xx/5xx and redirect errors, and make the declared canonical the URL you want indexed. Then request indexing in Search Console.",
      acceptance: "URL Inspection shows each page as indexed with the canonical you declared.",
      workType: "technical"
    });
  }
  if (report.vanishedPages.length) {
    const lead = report.vanishedPages[0];
    add({
      issueId: "search-console-vanished-pages",
      severity: "warning",
      title: "Pages stopped appearing in Google search",
      affectedPages: report.vanishedPages.map((page) => ({ url: page.url })),
      proof: `${report.vanishedPages.length} ${report.vanishedPages.length === 1 ? "page" : "pages"} had impressions in the previous 28 days and none now, led by ${path(lead.url)} with ${count(lead.previousImpressions)} ${forCount(lead.previousImpressions, "impression", "impressions")} before.`,
      fix: "Check each page still loads with a 200, is not noindexed or redirected by mistake, is in the sitemap and is linked from your site. Restore or 301 redirect pages you removed.",
      acceptance: "Fresh Search Console data shows impressions for these pages again, or they redirect on purpose.",
      workType: "technical"
    });
  }
  if ((report.sitemaps || []).length) {
    const sitemaps = /** @type {{ path: string, problem: string }[]} the length check above makes it a list */ (
      report.sitemaps
    );
    const lead = sitemaps[0];
    add({
      issueId: "search-console-sitemaps",
      severity: "warning",
      title: "Search Console reports sitemap problems",
      affectedPages: [],
      proof: `${sitemaps.length} sitemap ${sitemaps.length === 1 ? "problem" : "problems"}, led by ${lead.path || "your site"}: ${lead.problem}.`,
      fix: "Submit a sitemap that lists only live, indexable, canonical URLs, fix the errors Search Console lists, and resubmit it.",
      acceptance: "Search Console lists the sitemap with no errors and a recent read date.",
      workType: "technical"
    });
  }
  if (report.ctrLeaks.length) {
    const lead = report.ctrLeaks[0];
    const missed = report.ctrLeaks.reduce((sum, leak) => sum + leak.missedClicks, 0);
    add({
      issueId: "search-console-ctr-leaks",
      severity: "warning",
      title: "Top-8 results get fewer clicks than their position should",
      affectedPages: report.ctrLeaks.map((leak) => ({ url: leak.url })),
      proof: `${report.ctrLeaks.length} non-brand ${forCount(report.ctrLeaks.length, "search ranks", "searches rank")} in the top 8 below the expected click rate, about ${count(missed)} ${forCount(missed, "click", "clicks")} a month short. Biggest: "${lead.query}" on ${path(lead.url)} at position ${lead.position} gets ${pct(lead.ctr)} against ${pct(lead.expectedCtr)} expected.`,
      fix: "Rewrite the title (40 to 55 characters, main search phrase near the front) and the meta description (135 to 155 characters) so the snippet answers the search. Check whether ads or an AI Overview push the result down first.",
      acceptance:
        "Fresh Search Console data shows these searches at or above the expected click rate for their position.",
      estimatedEffort: "15-45 min"
    });
  }
  if (report.cannibalization.length) {
    const lead = report.cannibalization[0];
    add({
      issueId: "search-console-cannibalization",
      severity: "warning",
      title: "Several of your pages split the same search",
      affectedPages: report.cannibalization.flatMap((group) => group.pages.map((page) => ({ url: page.url }))),
      proof: `${report.cannibalization.length} ${forCount(report.cannibalization.length, "search has", "searches have")} two or more of your pages each taking at least 15% of impressions at an average position of 4 or worse, led by "${lead.query}" across ${lead.pages.map((page) => path(page.url)).join(", ")}.`,
      fix: cannibalizationFix(report.cannibalization),
      acceptance: "Fresh Search Console data shows one main page for each of these searches.",
      estimatedEffort: "45-120 min"
    });
  }
  if (report.strikingDistance.length) {
    const lead = report.strikingDistance[0];
    add({
      issueId: "search-console-striking-distance",
      severity: "notice",
      title: "Pages ranking 5 to 20 are close to page-one clicks",
      affectedPages: report.strikingDistance.map((page) => ({ url: page.url })),
      proof: `${report.strikingDistance.length} ${forCount(report.strikingDistance.length, "page holds", "pages hold")} non-brand searches at positions 5 to 20, led by ${path(lead.url)} with ${count(lead.impressions)} ${forCount(lead.impressions, "impression", "impressions")} (top search: "${lead.queries[0]?.query}" at position ${lead.queries[0]?.position}).`,
      fix: "Compare each page with the current top 3 results: match the title, H1 and opening to the search, add the sections or tables it misses, and link to it from related pages.",
      acceptance: "Fresh Search Console data shows these searches in the top 5 or getting clearly more clicks."
    });
  }
  if (report.breakouts.length || report.fanOut.length) {
    const lead = report.breakouts[0] || report.fanOut[0];
    add({
      issueId: "search-console-breakouts",
      severity: "notice",
      title: "New and long questions are finding pages not written for them",
      affectedPages: [...report.breakouts, ...report.fanOut].map((item) => ({ url: item.url })),
      proof: `${report.breakouts.length} ${forCount(report.breakouts.length, "search is", "searches are")} new or tripled versus the previous 28 days and ${report.fanOut.length} ${forCount(report.fanOut.length, "is a long natural-language question", "are long natural-language questions")}, led by "${lead.query}" (${count(lead.impressions)} ${forCount(lead.impressions, "impression", "impressions")} on ${path(lead.url)}).`,
      fix: "If the page already covers the question, tighten its headings around it. If the answer is buried, add a question heading and a direct answer or comparison table. If the wrong page ranks, give the question its own page.",
      acceptance:
        "Fresh Search Console data shows these searches landing on a page that answers them, with more clicks."
    });
  }
  const comparisons = report.comparisons || [];
  if (comparisons.length) {
    const lead = comparisons[0];
    const create = comparisons.filter((item) => item.action === "create");
    add({
      issueId: "search-console-comparison-queries",
      severity: "notice",
      title: "Buyers comparing options already see your site",
      affectedPages: comparisons.map((item) => ({ url: item.url })),
      proof: `${comparisons.length} comparison and alternatives ${forCount(comparisons.length, "search", "searches")} (vs, alternatives, compare, switch from) ${forCount(comparisons.length, "shows", "show")} your site at positions 4 to 20 or with few clicks, led by "${lead.query}" with ${count(lead.impressions)} ${forCount(lead.impressions, "impression", "impressions")} at position ${lead.position} on ${path(lead.url)}.${create.length ? ` ${create.length} ${forCount(create.length, "lands", "land")} on a general page rather than a comparison page.` : ""}`,
      fix: `Where a comparison page ranks, add a side-by-side table, pricing, honest pros and cons, who each option suits and how to switch. Where a general page ranks, publish a dedicated page instead${create[0] ? `, starting with ${create[0].suggestedPath} for "${create[0].query}"` : ""}: your product vs the competitor, the competitor's alternatives, or competitor A vs competitor B with you included. The growth brief has an outline for each.`,
      acceptance:
        "Fresh Search Console data shows these searches higher or with more clicks, on a page built for the comparison.",
      estimatedEffort: "60-180 min"
    });
  }
  const questions = report.questions || [];
  if (questions.length) {
    const lead = questions[0];
    const pages = new Set(questions.map((item) => pageKey(item.url))).size;
    add({
      issueId: "search-console-question-queries",
      severity: "notice",
      title: "Questions you appear for go unanswered on the page",
      affectedPages: questions.map((item) => ({ url: item.url })),
      proof: `${questions.length} question ${forCount(questions.length, "search", "searches")} (who, what, how, can, does...) ${forCount(questions.length, "shows", "show")} your pages with few clicks across ${pages} ${pages === 1 ? "page" : "pages"}, led by "${lead.query}" with ${count(lead.impressions)} ${forCount(lead.impressions, "impression", "impressions")} and ${count(lead.clicks)} ${forCount(lead.clicks, "click", "clicks")} on ${path(lead.url)}.`,
      fix: "On each ranking page, add the question as an H2 or FAQ entry and answer it directly in the first 40 to 60 words underneath, then add FAQPage markup for the entries. The growth brief lists the questions per page.",
      acceptance:
        "Fresh Search Console data shows more clicks for these questions, and the page shows each question as a heading.",
      estimatedEffort: "20-60 min"
    });
  }
  if (report.unseenCrawledPages.length) {
    add({
      issueId: "search-console-unseen-pages",
      severity: "notice",
      title: "Crawled pages get no Google impressions at all",
      affectedPages: report.unseenCrawledPages.map((url) => ({ url })),
      proof: `${report.unseenCrawledPages.length} ${forCount(report.unseenCrawledPages.length, "page", "pages")} this audit loaded had zero Search Console impressions in 28 days, including ${path(report.unseenCrawledPages[0])}.`,
      fix: "Inspect each URL in Search Console. If it is not indexed, link to it from indexed pages, add it to the sitemap and make it substantial enough to be worth indexing. If it should not rank, noindex it.",
      acceptance: "The pages show impressions in Search Console, or are deliberately noindexed.",
      workType: "technical"
    });
  }
  return items;
}

/** @param {SearchOpportunities | null | undefined} report */
export function searchOpportunityBriefLines(report) {
  if (report?.status !== "ready") return [];
  const lines = ["## Search Console opportunities", ""];
  /** @param {string} title @param {string[]} rows */
  const section = (title, rows) => {
    if (!rows.length) return;
    lines.push(`### ${title}`, "", ...rows, "");
  };
  section(
    "Striking distance (positions 5 to 20)",
    report.strikingDistance.map(
      (page) =>
        `- ${page.url}: ${count(page.impressions)} ${forCount(page.impressions, "impression", "impressions")}; ${page.queries.map((query) => `"${query.query}" #${query.position}`).join(", ")}`
    )
  );
  section(
    "CTR leaks (below the expected click rate for the position)",
    report.ctrLeaks.map(
      (leak) =>
        `- "${leak.query}" on ${leak.url}: position ${leak.position}, CTR ${pct(leak.ctr)} vs ${pct(leak.expectedCtr)}, about ${count(leak.missedClicks)} ${forCount(leak.missedClicks, "click", "clicks")} missed`
    )
  );
  section(
    "Cannibalization (90 days)",
    report.cannibalization.map(
      (group) =>
        `- "${group.query}": ${group.pages.map((page) => `${page.url} (${pct(page.share)}${page.ai ? `; ${aiCitationLabel(page.ai)}` : ""})`).join(", ")}${group.keep ? `. Keep ${group.keep}${group.aiAdvice === "retitle" ? "; AI cites several, so retitle rather than merge" : "; AI answers cite it"}` : ""}`
    )
  );
  section(
    "Breakout searches",
    report.breakouts.map(
      (item) =>
        `- "${item.query}" (${item.kind}): ${count(item.previousImpressions)} -> ${count(item.impressions)} ${forCount(item.impressions, "impression", "impressions")} on ${item.url}`
    )
  );
  section(
    "Long fan-out questions",
    report.fanOut.map((item) =>
      forCount(
        item.impressions,
        `- "${item.query}": 1 impression on ${item.url}`,
        `- "${item.query}": ${count(item.impressions)} impressions on ${item.url}`
      )
    )
  );
  const comparisons = report.comparisons || [];
  section(
    "Comparison and alternatives searches",
    comparisons.map(
      (item) =>
        `- "${item.query}": ${count(item.impressions)} ${forCount(item.impressions, "impression", "impressions")}, position ${item.position}, CTR ${pct(item.ctr)} on ${item.url}. ${item.action === "create" ? `Create a dedicated page at ${item.suggestedPath}` : "Update this comparison page"}: title "${titleCase(item.query)}", then a one-line verdict, a side-by-side table (features, pricing, limits), honest pros and cons of each, who each suits, and how to switch.`
    )
  );
  /** @type {Map<string, ReturnType<typeof questionQueries>>} */
  const byPage = new Map();
  for (const item of report.questions || []) {
    const list = byPage.get(item.url) || [];
    list.push(item);
    byPage.set(item.url, list);
  }
  section(
    "Questions to answer on the page (add as H2 or FAQ, answer directly underneath)",
    [...byPage].flatMap(([url, items]) => [
      `- ${url}:`,
      ...items.map(
        (item) =>
          `  - ${item.heading} (${count(item.impressions)} ${forCount(item.impressions, "impression", "impressions")}, ${count(item.clicks)} ${forCount(item.clicks, "click", "clicks")})`
      )
    ])
  );
  section(
    "Pages that vanished from search",
    report.vanishedPages.map((page) =>
      forCount(
        page.previousImpressions,
        `- ${page.url}: 1 impression before, none now`,
        `- ${page.url}: ${count(page.previousImpressions)} impressions before, none now`
      )
    )
  );
  section(
    "URL Inspection",
    report.index.notIndexed.map((entry) => `- ${entry.url}: ${entry.problems.join("; ") || entry.verdict}`)
  );
  section(
    "Sitemaps",
    (report.sitemaps || []).map((item) => `- ${item.path || "Search Console"}: ${item.problem}`)
  );
  section(
    "Crawled pages with no impressions",
    report.unseenCrawledPages.map((url) => `- ${url}`)
  );
  lines.push("Analyses adapted from the google-search-console skill in github.com/Illyism/seo-skills (MIT).", "");
  return lines;
}
