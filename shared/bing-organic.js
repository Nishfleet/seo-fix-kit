export const BING_WINDOW_DAYS = 28;
export const BING_TOP_ROWS = 10;
export const BING_ISSUE_ROWS = 20;

/** @type {[number, string, string][]} */
export const BING_CRAWL_ISSUES = [
  [1, "Code301", "Permanent redirect (301)"],
  [2, "Code302", "Temporary redirect (302)"],
  [4, "Code4xx", "Page not found or blocked (4xx)"],
  [8, "Code5xx", "Server error (5xx)"],
  [16, "BlockedByRobotsTxt", "Blocked by robots.txt"],
  [32, "ContainsMalware", "Contains malware"],
  [64, "ImportantUrlBlockedByRobotsTxt", "Important page blocked by robots.txt"],
  [128, "DnsErrors", "DNS error"],
  [256, "TimeOutErrors", "Timed out"]
];

/** @description A Bing Webmaster API row; which fields arrive depends on the report.
 * @typedef {{
 *   Date?: unknown, Clicks?: unknown, Impressions?: unknown, Query?: unknown, AvgImpressionPosition?: unknown,
 *   AvgClickPosition?: unknown, Url?: unknown, Issues?: unknown, HttpCode?: unknown, InLinks?: unknown,
 *   InIndex?: unknown, CrawledPages?: unknown, CrawlErrors?: unknown, BlockedByRobotsTxt?: unknown,
 *   Code4xx?: unknown, Code5xx?: unknown
 * }} BingRow
 */
/** @typedef {{ day: string, clicks: number, impressions: number }} DailyRow */
/** @typedef {{ day?: unknown, clicks?: unknown, impressions?: unknown }} HistoryRow */

const DAY_MS = 86_400_000;
/** @param {unknown} value */
const number = (value) => {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
};
/** @param {number} value @param {number} places */
const round = (value, places) => Math.round(value * 10 ** places) / 10 ** places;
/** @param {unknown} value @returns {unknown[]} */
const list = (value) => (Array.isArray(value) ? value : []);
/** @param {unknown} value */
const bingRows = (value) =>
  /** @type {(BingRow | null)[]} @description provider rows, every field optional */ (list(value));

/** @param {unknown} value */
export function parseBingDate(value) {
  const text = String(value ?? "");
  const wrapped = /\/Date\((-?\d+)(?:[+-]\d{4})?\)\//.exec(text);
  const time = wrapped ? Number(wrapped[1]) : Date.parse(text);
  if (!Number.isFinite(time)) return "";
  return new Date(time).toISOString().slice(0, 10);
}

/** @param {string} day */
const dayNumber = (day) => Math.round(Date.parse(`${day}T00:00:00Z`) / DAY_MS);
/** @param {number} value */
const dayString = (value) => new Date(value * DAY_MS).toISOString().slice(0, 10);

/** @param {unknown} rows */
export function bingDailyRows(rows) {
  /** @type {Map<string, DailyRow>} */
  const byDay = new Map();
  for (const row of bingRows(rows)) {
    const day = parseBingDate(row?.Date);
    if (!day) continue;
    const entry = byDay.get(day) || { day, clicks: 0, impressions: 0 };
    entry.clicks += number(row?.Clicks);
    entry.impressions += number(row?.Impressions);
    byDay.set(day, entry);
  }
  return [...byDay.values()].sort((a, b) => a.day.localeCompare(b.day));
}

/** @param {DailyRow[]} daily @param {string} startDay @param {string} endDay */
function windowTotals(daily, startDay, endDay) {
  let clicks = 0;
  let impressions = 0;
  let days = 0;
  for (const row of daily) {
    if (row.day < startDay || row.day > endDay) continue;
    clicks += row.clicks;
    impressions += row.impressions;
    days += 1;
  }
  return { clicks, impressions, days };
}

/** @param {BingRow | null} row */
const rowPosition = (row) => {
  const impression = number(row?.AvgImpressionPosition);
  if (impression > 0) return impression;
  const click = number(row?.AvgClickPosition);
  return click > 0 ? click : 0;
};

/** @param {unknown} rows @param {{ startDay?: string, endDay?: string, limit?: number }} [options] */
export function bingKeyRows(rows, { startDay = "", endDay = "", limit = BING_TOP_ROWS } = {}) {
  /** @type {Map<string, { key: string, clicks: number, impressions: number, weighted: number, weight: number }>} */
  const byKey = new Map();
  for (const row of bingRows(rows)) {
    const key = String(row?.Query ?? "").trim();
    if (!key) continue;
    const day = parseBingDate(row?.Date);
    if (day && ((startDay && day < startDay) || (endDay && day > endDay))) continue;
    const entry = byKey.get(key) || { key, clicks: 0, impressions: 0, weighted: 0, weight: 0 };
    const impressions = number(row?.Impressions);
    const position = rowPosition(row);
    entry.clicks += number(row?.Clicks);
    entry.impressions += impressions;
    if (position > 0) {
      entry.weighted += position * Math.max(impressions, 1);
      entry.weight += Math.max(impressions, 1);
    }
    byKey.set(key, entry);
  }
  return [...byKey.values()]
    .map((entry) => ({
      key: entry.key,
      clicks: entry.clicks,
      impressions: entry.impressions,
      ctr: entry.impressions ? round(entry.clicks / entry.impressions, 4) : 0,
      position: entry.weight ? round(entry.weighted / entry.weight, 1) : 0
    }))
    .sort((a, b) => b.clicks - a.clicks || b.impressions - a.impressions || a.key.localeCompare(b.key))
    .slice(0, limit);
}

/** @param {{ position: number, impressions: number }[]} rows */
function weightedPosition(rows) {
  let weighted = 0;
  let weight = 0;
  for (const row of rows) {
    if (!row.position) continue;
    weighted += row.position * Math.max(row.impressions, 1);
    weight += Math.max(row.impressions, 1);
  }
  return weight ? round(weighted / weight, 1) : 0;
}

/** @param {unknown} value */
export function bingIssueLabels(value) {
  if (typeof value === "string" && !/^\d+$/.test(value.trim())) {
    const names = value.split(/[,\s|]+/).filter(Boolean);
    return BING_CRAWL_ISSUES.filter(([, name]) => names.includes(name)).map(([, , label]) => label);
  }
  const flags = number(value);
  return BING_CRAWL_ISSUES.filter(([bit]) => (flags & bit) === bit).map(([, , label]) => label);
}

/** @param {unknown} rows @param {number} [limit] */
export function bingCrawlIssues(rows, limit = BING_ISSUE_ROWS) {
  /** @type {Map<string, number>} */
  const counts = new Map();
  /** @type {{ url: string, httpCode: number, inLinks: number, issues: string[] }[]} */
  const urls = [];
  for (const row of bingRows(rows)) {
    const url = String(row?.Url ?? "").trim();
    if (!/^https?:\/\//i.test(url)) continue;
    const issues = bingIssueLabels(row?.Issues);
    if (!issues.length) continue;
    for (const label of issues) counts.set(label, (counts.get(label) || 0) + 1);
    urls.push({
      url,
      httpCode: number(row?.HttpCode),
      inLinks: number(row?.InLinks),
      issues
    });
  }
  /** @param {{ issues: string[] }} entry */
  const rank = (entry) => Math.min(...entry.issues.map((label) => ISSUE_RANK.get(label) ?? 99));
  urls.sort((a, b) => rank(a) - rank(b) || b.inLinks - a.inLinks || a.url.localeCompare(b.url));
  return {
    total: urls.length,
    byType: [...counts.entries()]
      .map(([label, count]) => ({ label, count }))
      .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label)),
    urls: urls.slice(0, limit)
  };
}

const ISSUE_RANK = new Map(
  ["ContainsMalware", "Code5xx", "ImportantUrlBlockedByRobotsTxt", "DnsErrors", "TimeOutErrors", "Code4xx"]
    .map((name) => BING_CRAWL_ISSUES.find(([, key]) => key === name)?.[2])
    .map((label, index) => [label, index])
);

/** @param {unknown} rows */
export function bingCrawlSummary(rows) {
  const days = bingRows(rows)
    .map((row) => ({ day: parseBingDate(row?.Date), row }))
    .filter((entry) => entry.day)
    .sort((a, b) => a.day.localeCompare(b.day));
  const latest = days.at(-1);
  if (!latest) return null;
  const recent = days.slice(-7);
  /** @param {keyof BingRow} field */
  const sum = (field) => recent.reduce((total, entry) => total + number(entry.row?.[field]), 0);
  return {
    day: latest.day,
    inIndex: number(latest.row?.InIndex),
    inLinks: number(latest.row?.InLinks),
    lastWeek: {
      crawledPages: sum("CrawledPages"),
      crawlErrors: sum("CrawlErrors"),
      blockedByRobotsTxt: sum("BlockedByRobotsTxt"),
      code4xx: sum("Code4xx"),
      code5xx: sum("Code5xx")
    }
  };
}

/** @param {unknown} history */
export function historySummary(history) {
  const rows = /** @type {HistoryRow[]} @description only rows with a dated day are kept */ (
    list(history).filter((row) =>
      /^\d{4}-\d{2}-\d{2}$/.test(String(/** @type {HistoryRow | null} @description stored row */ (row)?.day || ""))
    )
  );
  if (!rows.length) return null;
  return {
    firstDay: rows[0].day,
    lastDay: /** @type {HistoryRow} @description rows is not empty */ (rows.at(-1)).day,
    days: rows.length,
    clicks: rows.reduce((total, row) => total + number(row.clicks), 0),
    impressions: rows.reduce((total, row) => total + number(row.impressions), 0)
  };
}

/** @param {{
 *   siteUrl?: string, traffic?: unknown, queries?: unknown, pages?: unknown, crawlStats?: unknown,
 *   crawlIssues?: unknown, history?: unknown, windowDays?: number, checkedAt?: string
 * }} [input]
 */
export function buildBingOrganic({
  siteUrl = "",
  traffic = null,
  queries = null,
  pages = null,
  crawlStats = null,
  crawlIssues = null,
  history = null,
  windowDays = BING_WINDOW_DAYS,
  checkedAt = ""
} = {}) {
  const daily = bingDailyRows(traffic);
  const crawl = bingCrawlSummary(crawlStats);
  const issues = crawlIssues ? bingCrawlIssues(crawlIssues) : null;
  if (!daily.length && !list(queries).length && !list(pages).length && !crawl && !issues?.total) {
    return { status: "empty", siteUrl };
  }
  const lastDay = daily.at(-1)?.day || "";
  const end = lastDay ? dayNumber(lastDay) : 0;
  const range = lastDay ? { startDate: dayString(end - windowDays + 1), endDate: lastDay } : null;
  const previousRange = lastDay
    ? { startDate: dayString(end - 2 * windowDays + 1), endDate: dayString(end - windowDays) }
    : null;
  const current = range ? windowTotals(daily, range.startDate, range.endDate) : { clicks: 0, impressions: 0 };
  const previous = previousRange ? windowTotals(daily, previousRange.startDate, previousRange.endDate) : null;
  const filter = range ? { startDay: range.startDate, endDay: range.endDate } : {};
  /** @param {unknown} rows */
  const keyRows = (rows) => {
    const inWindow = bingKeyRows(rows, { ...filter, limit: Infinity });
    return inWindow.length ? inWindow : bingKeyRows(rows, { limit: Infinity });
  };
  const allQueries = keyRows(queries);
  const allPages = keyRows(pages);
  const topQueries = allQueries.slice(0, BING_TOP_ROWS).map(({ key, ...row }) => ({ query: key, ...row }));
  const topPages = allPages.slice(0, BING_TOP_ROWS).map(({ key, ...row }) => ({ url: key, ...row }));
  return {
    status: "ready",
    source: "bing-webmaster",
    siteUrl,
    checkedAt,
    windowDays,
    range,
    totals: {
      clicks: current.clicks,
      impressions: current.impressions,
      ctr: current.impressions ? round(current.clicks / current.impressions, 4) : 0,
      position: weightedPosition(allQueries),
      previousClicks: previous?.days ? previous.clicks : null,
      previousImpressions: previous?.days ? previous.impressions : null
    },
    daily: range ? daily.filter((row) => row.day >= range.startDate) : [],
    queries: topQueries,
    pages: topPages,
    crawl,
    issues,
    history: historySummary(history)
  };
}
