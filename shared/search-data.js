export const SEARCH_DATA_WINDOW_DAYS = 28;
export const SEARCH_CONSOLE_LAG_DAYS = 3;
export const SEARCH_DATA_KEYWORD_LIMIT = 250;
export const SEARCH_DATA_PAGE_LIMIT = 200;

const DAY_MS = 86_400_000;
const SEVERITY_ORDER = ["critical", "warning", "notice"];

/** @param {unknown} value */
export function hostKey(value) {
  return String(value || "")
    .trim()
    .toLowerCase()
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

/** @param {unknown} url
 * @returns {string}
 */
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

/** @param {Date|number|string} now */
function dayString(now, offsetDays) {
  const date = new Date(new Date(now).getTime() - offsetDays * DAY_MS);
  return date.toISOString().slice(0, 10);
}

/** @param {Date|number|string} [now]
 * @param {number} [days]
 * @param {number} [lagDays]
 */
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

/** @param {{ siteUrl?: string, permissionLevel?: string }[]} sites
 * @param {string} host
 * @returns {string}
 */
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
        if (parsed.pathname === "/" && hostKey(parsed.hostname) === wanted) {
          score = (parsed.hostname === exact ? 20 : 10) + (parsed.protocol === "https:" ? 1 : 0);
        }
      } catch {
        score = 0;
      }
    }
    if (score > best.score) best = { siteUrl, score };
  }
  return best.siteUrl;
}

/** @param {{ property?: string, displayName?: string, hosts?: string[] }[]} properties
 * @param {string} host
 */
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

/** @param {{ keys?: unknown[], clicks?: unknown, impressions?: unknown, ctr?: unknown, position?: unknown }[]} current
 * @param {typeof current} previous
 * @param {string} host
 * @param {number} [limit]
 */
export function keywordRowsFromSearchConsole(
  current = [],
  previous = [],
  host = "",
  limit = SEARCH_DATA_KEYWORD_LIMIT
) {
  const wanted = hostKey(host);
  const keyOf = (row) => `${String(row?.keys?.[0] || "").toLowerCase()}|${pageKey(row?.keys?.[1])}`;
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
      previousClicks: metric(old?.clicks),
      previousImpressions: metric(old?.impressions),
      previousPosition: metric(old?.position),
      source: "search-console-api"
    });
  }
  return rows.sort((a, b) => b.clicks - a.clicks || b.impressions - a.impressions).slice(0, Math.max(0, limit));
}

/** @param {{
 *   host: string,
 *   ranges?: ReturnType<typeof searchDataDateRanges>,
 *   searchConsoleSite?: string,
 *   analyticsProperty?: { property?: string, displayName?: string } | null,
 *   gscPages?: { keys?: unknown[], clicks?: unknown, impressions?: unknown, position?: unknown }[],
 *   gscPagesPrevious?: { keys?: unknown[], clicks?: unknown, impressions?: unknown }[],
 *   ga4Pages?: { path?: string, sessions?: unknown, keyEvents?: unknown, revenue?: unknown }[],
 *   currencyCode?: string,
 *   limit?: number
 * }} input
 */
export function buildSearchPerformance(input) {
  const wanted = hostKey(input.host);
  /** @type {Map<string, { url: string, clicks: number, impressions: number, position: number, previousClicks: number, sessions: number, keyEvents: number, revenue: number }>} */
  const pages = new Map();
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
  const ranked = [...pages.values()]
    .map((page) => ({ ...page, position: Math.round(page.position * 10) / 10 }))
    .sort(compareValue)
    .slice(0, Math.max(0, input.limit ?? SEARCH_DATA_PAGE_LIMIT));
  const hasData = totals.clicks + totals.impressions + totals.sessions > 0;
  return {
    status: hasData ? "ready" : "empty",
    windowDays: SEARCH_DATA_WINDOW_DAYS,
    range: input.ranges?.current || null,
    previousRange: input.ranges?.previous || null,
    sources: {
      searchConsole: input.searchConsoleSite || null,
      analytics: input.analyticsProperty?.property
        ? { property: input.analyticsProperty.property, name: input.analyticsProperty.displayName || "" }
        : null
    },
    currencyCode: input.currencyCode || "",
    totals: { ...totals, revenue: Math.round(totals.revenue * 100) / 100 },
    pages: ranked
  };
}

/** @param {{ clicks?: number, impressions?: number, keyEvents?: number, revenue?: number }} a
 * @param {typeof a} b
 */
function compareValue(a, b) {
  return (
    (b.keyEvents || 0) - (a.keyEvents || 0) ||
    (b.revenue || 0) - (a.revenue || 0) ||
    (b.clicks || 0) - (a.clicks || 0) ||
    (b.impressions || 0) - (a.impressions || 0)
  );
}

/** @param {unknown} severity */
function severityRank(severity) {
  const index = SEVERITY_ORDER.indexOf(String(severity || ""));
  return index === -1 ? SEVERITY_ORDER.length : index;
}

/** @param {{ pageUrl?: string|null, affectedPages?: ({ url?: string, pageUrl?: string } | string)[] }} item
 * @param {Map<string, { clicks: number, impressions: number, keyEvents: number, revenue: number }>} index
 * @param {{ clicks: number, impressions: number, keyEvents: number, revenue: number }} totals
 */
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

/** @template {{ severity?: string, priority?: number, pageUrl?: string|null }} T
 * @param {T[]} plan
 * @param {ReturnType<typeof buildSearchPerformance> | null | undefined} performance
 * @returns {(T & { searchValue?: ReturnType<typeof repairItemSearchValue> })[]}
 */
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

/** @param {ReturnType<typeof buildSearchPerformance> | null | undefined} performance */
export function searchPerformanceBriefLines(performance) {
  if (performance?.status !== "ready") return [];
  const totals = performance.totals;
  const lines = [
    "## Search Console and GA4",
    "",
    `Last ${performance.windowDays} days${performance.range ? ` (${performance.range.startDate} to ${performance.range.endDate})` : ""}: ${totals.clicks} clicks, ${totals.impressions} impressions, ${totals.sessions} organic sessions, ${totals.keyEvents} key events.`,
    "The repair plan is ordered by severity, then by the conversions and clicks on the pages each fix touches.",
    ""
  ];
  for (const page of performance.pages.slice(0, 5)) {
    lines.push(`- ${page.url}: ${page.clicks} clicks, ${page.keyEvents} key events`);
  }
  lines.push("");
  return lines;
}
