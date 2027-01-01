import { forCount } from "./for-count.js";

export const SEARCH_DATA_WINDOW_DAYS = 28;
export const SEARCH_CONSOLE_LAG_DAYS = 3;
export const SEARCH_DATA_KEYWORD_LIMIT = 250;
export const SEARCH_DATA_PAGE_LIMIT = 200;

/** @typedef {{ keys?: string[]; clicks?: number; impressions?: number; ctr?: number; position?: number }} SearchConsoleRow */
/** @typedef {{ url: string; clicks: number; impressions: number; position: number; previousClicks: number | null; sessions: number; keyEvents: number; revenue: number }} SearchPage */
/** @typedef {{ clicks: number; impressions: number; previousClicks: number | null; sessions: number; keyEvents: number; revenue: number }} SearchTotals */
/** @typedef {{ scope: string; clicks: number; impressions: number; keyEvents: number; revenue: number }} SearchValue */
/** @typedef {{ property?: string; displayName?: string; provider?: string; label?: string; hosts?: string[] }} AnalyticsProperty */
/** @typedef {{ startDate: string; endDate: string }} DateRange */
/** @typedef {{ status: string; windowDays?: number; range?: DateRange | null; sources?: { analytics?: { label?: string; keyEvents?: boolean } | null }; totals: SearchTotals; pages: SearchPage[] }} SearchPerformance */
/** @typedef {{ pageUrl?: string; severity?: string; affectedPages?: (string | { url?: string; pageUrl?: string })[]; [field: string]: unknown }} RepairItem */

const DAY_MS = 86_400_000;
const SEVERITY_ORDER = ["critical", "warning", "notice"];

export const DOMAIN_PATTERN = /^[a-z0-9.-]+\.(?:[a-z]{2,}|xn--[a-z0-9-]{2,})$/;

/** @param {string} value */
function asciiHost(value) {
  if (!/[^\x00-\x7f]/.test(value)) return value;
  try {
    return new URL(`https://${value}`).hostname;
  } catch {
    return value;
  }
}

export const GENERATIVE_AI_FIRST_DAY = "2026-05-18";
export const GENERATIVE_AI_SEARCH_TYPES = ["web", "webMultimodal", "discover"];
export const PLATFORM_PROPERTY_PREFIX = "sc-creator-profile:";

const PLATFORMS = [
  { name: "YouTube", pattern: /youtube\.com|youtu\.be|^youtube\b/i },
  { name: "Instagram", pattern: /instagram\.com|^instagram\b/i },
  { name: "TikTok", pattern: /tiktok\.com|^tiktok\b/i },
  { name: "X", pattern: /(^|[^a-z0-9])(x|twitter)\.com|^(x|twitter)\b/i }
];

/** @param {string} siteUrl a Search Console property
 * @returns {{ platform: string, handle: string } | null} for a platform property (a verified Instagram, TikTok, X or
 *   YouTube account, listed with the sc-creator-profile: prefix), which platform it is and the account as written
 *   after the prefix; null for a website property. platform is empty when the name doesn't say which.
 */
export function platformProperty(siteUrl) {
  const value = String(siteUrl || "");
  if (!value.toLowerCase().startsWith(PLATFORM_PROPERTY_PREFIX)) return null;
  const handle = value
    .slice(PLATFORM_PROPERTY_PREFIX.length)
    .replace(/^https?:\/\//i, "")
    .replace(/^www\./i, "")
    .replace(/\/$/, "");
  return { platform: PLATFORMS.find(({ pattern }) => pattern.test(handle))?.name || "", handle };
}

/** @description A host name lowercased, without www. or a trailing dot, with any Unicode spelled as Punycode. @param {unknown} value */
export function hostKey(value) {
  return asciiHost(
    String(value || "")
      .trim()
      .toLowerCase()
  )
    .replace(/\.$/, "")
    .replace(/^www\./, "");
}

/** @param {unknown} value */
function hostOf(value) {
  try {
    return new URL(String(value || "")).hostname;
  } catch {
    return "";
  }
}

/** @description The host key and path of a web address, for matching the same page across data sources; empty for anything but http or https. @param {unknown} url */
export function pageKey(url) {
  try {
    const parsed = new URL(String(url || ""));
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return "";
    const path = parsed.pathname.length > 1 ? parsed.pathname.replace(/\/+$/, "") : "/";
    return `${hostKey(parsed.hostname)}${path || "/"}`;
  } catch {
    return "";
  }
}

/** @param {number | string | Date} now
 * @param {number} offsetDays
 */
function dayString(now, offsetDays) {
  const date = new Date(new Date(now).getTime() - offsetDays * DAY_MS);
  return date.toISOString().slice(0, 10);
}

export function searchDataDateRanges(
  now = Date.now(),
  days = SEARCH_DATA_WINDOW_DAYS,
  lagDays = SEARCH_CONSOLE_LAG_DAYS
) {
  return {
    current: { startDate: dayString(now, lagDays + days - 1), endDate: dayString(now, lagDays) },
    previous: { startDate: dayString(now, lagDays + 2 * days - 1), endDate: dayString(now, lagDays + days) }
  };
}

/** @description The Search Console property that best covers a host: a domain property first, then the root URL property, preferring https. @param {{ siteUrl?: string; permissionLevel?: string }[]} [sites] @param {string} [host] */
export function pickSearchConsoleSite(sites = [], host = "") {
  const wanted = hostKey(host);
  const exact = String(host || "")
    .trim()
    .toLowerCase()
    .replace(/\.$/, "");
  if (!wanted) return "";
  let best = { siteUrl: "", score: 0 };
  for (const site of Array.isArray(sites) ? sites : []) {
    const siteUrl = String(site?.siteUrl || "");
    if (!siteUrl || site?.permissionLevel === "siteUnverifiedUser") continue;
    let score = 0;
    if (siteUrl.startsWith("sc-domain:")) {
      const domain = hostKey(siteUrl.slice("sc-domain:".length));
      if (domain && (wanted === domain || wanted.endsWith(`.${domain}`))) score = 1000 + domain.length;
    } else {
      try {
        const parsed = new URL(siteUrl);
        if (hostKey(parsed.hostname) === wanted) {
          const base = parsed.pathname === "/" ? (parsed.hostname === exact ? 20 : 10) : 2;
          score = base + (parsed.protocol === "https:" ? 1 : 0);
        }
      } catch {
        score = 0;
      }
    }
    if (score > best.score) best = { siteUrl, score };
  }
  return best.siteUrl;
}

/** @description The first analytics property that lists the host as one of its own, or null. @param {AnalyticsProperty[]} [properties] @param {string} [host] */
export function pickAnalyticsProperty(properties = [], host = "") {
  const wanted = hostKey(host);
  if (!wanted) return null;
  for (const property of Array.isArray(properties) ? properties : []) {
    if (!/^properties\/\d+$/.test(String(property?.property || ""))) continue;
    if ((property.hosts || []).some((candidate) => hostKey(candidate) === wanted)) return property;
  }
  return null;
}

/** @param {unknown} value */
function metric(value) {
  const number = Number(value);
  return Number.isFinite(number) && number > 0 ? number : 0;
}

/** @description Search Console query and page rows for one host, with the previous period alongside, most clicked first. @param {SearchConsoleRow[] | null} [current] @param {SearchConsoleRow[] | null} [previous] @param {string} [host] @param {number} [limit] */
export function keywordRowsFromSearchConsole(
  current = [],
  previous = [],
  host = "",
  limit = SEARCH_DATA_KEYWORD_LIMIT
) {
  const wanted = hostKey(host);
  /** @param {SearchConsoleRow} row */
  const keyOf = (row) => `${String(row?.keys?.[0] || "").toLowerCase()}|${pageKey(row?.keys?.[1])}`;
  const known = previous != null;
  const before = new Map();
  for (const row of previous || []) before.set(keyOf(row), row);
  const rows = [];
  for (const row of current || []) {
    const query = String(row?.keys?.[0] || "").trim();
    const pageUrl = String(row?.keys?.[1] || "");
    if (!query || !pageUrl || hostKey(hostOf(pageUrl)) !== wanted) continue;
    const old = before.get(keyOf(row));
    rows.push({
      query,
      pageUrl,
      clicks: metric(row.clicks),
      impressions: metric(row.impressions),
      ctr: metric(row.ctr),
      position: metric(row.position),
      previousClicks: known ? metric(old?.clicks) : null,
      previousImpressions: known ? metric(old?.impressions) : null,
      previousPosition: known ? metric(old?.position) : null,
      source: "search-console-api"
    });
  }
  return rows.sort((a, b) => b.clicks - a.clicks || b.impressions - a.impressions).slice(0, Math.max(0, limit));
}

/** @param {AnalyticsProperty} property */
function analyticsSourceOf(property) {
  const provider = property.provider || "ga4";
  return {
    property: property.property,
    name: property.displayName || "",
    provider,
    label: property.label || "GA4",
    keyEvents: provider === "ga4"
  };
}

/** @description Joins Search Console pages and analytics pages for one host into per-page and total search performance. @param {{ host?: string; gscPages?: SearchConsoleRow[]; gscPagesPrevious?: SearchConsoleRow[]; ga4Pages?: { path?: string; sessions?: number; keyEvents?: number; revenue?: number }[]; comparison?: boolean; limit?: number; ranges?: { current?: DateRange; previous?: DateRange }; searchConsoleSite?: string; analyticsProperty?: AnalyticsProperty; analyticsDaily?: unknown[]; currencyCode?: string }} input */
export function buildSearchPerformance(input) {
  const wanted = hostKey(input.host);
  /** @type {Map<string, SearchPage & { previousClicks: number }>} */
  const pages = new Map();
  /** @param {string} key @param {string} url */
  const entry = (key, url) => {
    let page = pages.get(key);
    if (!page) {
      page = { url, clicks: 0, impressions: 0, position: 0, previousClicks: 0, sessions: 0, keyEvents: 0, revenue: 0 };
      pages.set(key, page);
    }
    return page;
  };
  const totals = { clicks: 0, impressions: 0, previousClicks: 0, sessions: 0, keyEvents: 0, revenue: 0 };
  for (const row of input.gscPages || []) {
    const url = String(row?.keys?.[0] || "");
    const key = pageKey(url);
    if (!key || hostKey(hostOf(url)) !== wanted) continue;
    const page = entry(key, url);
    const clicks = metric(row.clicks);
    const impressions = metric(row.impressions);
    page.position =
      page.impressions + impressions > 0
        ? (page.position * page.impressions + metric(row.position) * impressions) / (page.impressions + impressions)
        : 0;
    page.clicks += clicks;
    page.impressions += impressions;
    totals.clicks += clicks;
    totals.impressions += impressions;
  }
  for (const row of input.gscPagesPrevious || []) {
    const url = String(row?.keys?.[0] || "");
    const key = pageKey(url);
    if (!key || hostKey(hostOf(url)) !== wanted) continue;
    const clicks = metric(row.clicks);
    totals.previousClicks += clicks;
    if (pages.has(key)) entry(key, url).previousClicks += clicks;
  }
  for (const row of input.ga4Pages || []) {
    const path = String(row?.path || "");
    if (!path.startsWith("/")) continue;
    const url = `https://${wanted}${path}`;
    const key = pageKey(url);
    if (!key) continue;
    const page = entry(key, url);
    const sessions = metric(row.sessions);
    const keyEvents = metric(row.keyEvents);
    const revenue = metric(row.revenue);
    page.sessions += sessions;
    page.keyEvents += keyEvents;
    page.revenue += revenue;
    totals.sessions += sessions;
    totals.keyEvents += keyEvents;
    totals.revenue += revenue;
  }
  const compared = input.comparison !== false;
  const ranked = [...pages.values()]
    .map((page) => ({
      ...page,
      position: Math.round(page.position * 10) / 10,
      ...(compared ? {} : { previousClicks: null })
    }))
    .sort(compareValue)
    .slice(0, Math.max(0, input.limit ?? SEARCH_DATA_PAGE_LIMIT));
  const hasData = totals.clicks + totals.impressions + totals.sessions > 0;
  return {
    status: hasData ? "ready" : "empty",
    windowDays: SEARCH_DATA_WINDOW_DAYS,
    range: input.ranges?.current || null,
    previousRange: compared ? input.ranges?.previous || null : null,
    sources: {
      searchConsole: input.searchConsoleSite || null,
      analytics: input.analyticsProperty?.property ? analyticsSourceOf(input.analyticsProperty) : null
    },
    ...(Array.isArray(input.analyticsDaily) && input.analyticsDaily.length
      ? { analyticsDaily: input.analyticsDaily.slice(-62) }
      : {}),
    currencyCode: input.currencyCode || "",
    totals: {
      ...totals,
      previousClicks: compared ? totals.previousClicks : null,
      revenue: Math.round(totals.revenue * 100) / 100
    },
    pages: ranked
  };
}

/** @param {Partial<SearchValue & SearchPage>} a @param {Partial<SearchValue & SearchPage>} b */
const compareValue = (a, b) =>
  (b.keyEvents || 0) - (a.keyEvents || 0) ||
  (b.revenue || 0) - (a.revenue || 0) ||
  (b.clicks || 0) - (a.clicks || 0) ||
  (b.impressions || 0) - (a.impressions || 0) ||
  (b.sessions || 0) - (a.sessions || 0);

/** @param {unknown} severity */
function severityRank(severity) {
  const index = SEVERITY_ORDER.indexOf(String(severity || ""));
  return index === -1 ? SEVERITY_ORDER.length : index;
}

/** @description The clicks, impressions, key events and revenue on the pages a repair touches, or the site totals for a site-wide repair. @param {RepairItem | null | undefined} item @param {Map<string, SearchPage>} index @param {SearchTotals} totals @returns {SearchValue} */
export function repairItemSearchValue(item, index, totals) {
  const urls = [
    item?.pageUrl,
    ...(Array.isArray(item?.affectedPages) ? item.affectedPages : []).map((page) =>
      typeof page === "string" ? page : page?.url || page?.pageUrl
    )
  ].filter(Boolean);
  if (!urls.length) {
    return {
      scope: "site",
      clicks: totals.clicks,
      impressions: totals.impressions,
      keyEvents: totals.keyEvents,
      revenue: totals.revenue
    };
  }
  const seen = new Set();
  const value = { scope: urls.length > 1 ? "pages" : "page", clicks: 0, impressions: 0, keyEvents: 0, revenue: 0 };
  for (const url of urls) {
    const key = pageKey(url);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    const page = index.get(key);
    if (!page) continue;
    value.clicks += page.clicks;
    value.impressions += page.impressions;
    value.keyEvents += page.keyEvents;
    value.revenue += page.revenue;
  }
  return value;
}

/** @description Orders the repair plan by severity, then by the search value of the pages each step touches. @template {RepairItem} T @param {T[]} [plan] @param {SearchPerformance | null | undefined} [performance] */
export function rankRepairPlanBySearchValue(plan = [], performance) {
  if (!Array.isArray(plan) || performance?.status !== "ready") return plan;
  const index = new Map((performance.pages || []).map((page) => [pageKey(page.url), page]));
  return plan
    .map((item, position) => ({ item, position, value: repairItemSearchValue(item, index, performance.totals) }))
    .sort(
      (a, b) =>
        severityRank(a.item.severity) - severityRank(b.item.severity) ||
        compareValue(a.value, b.value) ||
        a.position - b.position
    )
    .map(({ item, value }, position) => ({ ...item, priority: position + 1, searchValue: value }));
}

/** @description The Search Console and analytics lines of the repair brief. @param {SearchPerformance | null | undefined} performance @returns {string[]} */
export function searchPerformanceBriefLines(performance) {
  if (performance?.status !== "ready") return [];
  const totals = performance.totals;
  const analytics = performance.sources?.analytics;
  const label = analytics?.label || "GA4";
  const traffic =
    analytics && analytics.keyEvents === false
      ? forCount(
          totals.sessions,
          `1 visit from search engines (traffic from ${label})`,
          `${totals.sessions} visits from search engines (traffic from ${label})`
        )
      : `${totals.sessions} organic ${forCount(totals.sessions, "session", "sessions")}, ${totals.keyEvents} key ${forCount(totals.keyEvents, "event", "events")}`;
  const lines = [
    `## Search Console and ${label}`,
    "",
    `Last ${performance.windowDays} ${forCount(performance.windowDays, "day", "days")}${performance.range ? ` (${performance.range.startDate} to ${performance.range.endDate})` : ""}: ${totals.clicks} ${forCount(totals.clicks, "click", "clicks")}, ${totals.impressions} ${forCount(totals.impressions, "impression", "impressions")}, ${traffic}.`,
    "The repair plan is ordered by severity, then by the conversions and clicks on the pages each fix touches.",
    ""
  ];
  for (const page of performance.pages.slice(0, 5)) {
    lines.push(
      analytics?.keyEvents === false
        ? `- ${page.url}: ${page.clicks} ${forCount(page.clicks, "click", "clicks")}, ${page.sessions} ${forCount(page.sessions, "visit", "visits")} from search`
        : `- ${page.url}: ${page.clicks} ${forCount(page.clicks, "click", "clicks")}, ${page.keyEvents} key ${forCount(page.keyEvents, "event", "events")}`
    );
  }
  lines.push("");
  return lines;
}

const BUYING_PATH =
  /(^|[/_-])(pricing|plans?|prices?|checkout|cart|basket|buy|order|subscribe|sign-?up|register|trial|get-started|demo|book|booking|quote|contact|products?|shop)([/_.-]|$)/i;

/** @description True when a repair touches a page where people decide to buy: pricing, checkout, sign-up, demo,
 * contact or product pages. @param {any} item */
export function touchesBuyingPage(item) {
  const urls = [
    item?.pageUrl,
    ...(Array.isArray(item?.affectedPages) ? item.affectedPages : []).map((/** @type {any} */ page) =>
      typeof page === "string" ? page : page?.url || page?.pageUrl
    )
  ].filter(Boolean);
  return urls.some((url) => {
    try {
      return BUYING_PATH.test(new URL(url).pathname);
    } catch {
      return false;
    }
  });
}

/** @description Without Search Console data to rank by, keeps severity first and then puts fixes on the pages
 * closest to a sale ahead of the rest, in their old order otherwise. With search data the plan is already ranked by
 * the conversions and clicks behind each fix, so it is left alone.
 * @param {any[]} plan @param {any} performance */
export function rankRepairPlanByBuyingPages(plan = [], performance) {
  if (!Array.isArray(plan) || performance?.status === "ready") return plan;
  return plan
    .map((item, position) => ({ item, position, buying: touchesBuyingPage(item) ? 0 : 1 }))
    .sort(
      (a, b) =>
        severityRank(a.item.severity) - severityRank(b.item.severity) || a.buying - b.buying || a.position - b.position
    )
    .map(({ item }) => item);
}
