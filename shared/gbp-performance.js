/** @typedef {{ year?: number, month?: number, day?: number }} ApiDate */
/** @typedef {{ dailyMetric?: string, timeSeries?: { datedValues?: { date?: ApiDate, value?: string | number }[] } }} MetricSeries */
/** @typedef {{ multiDailyMetricTimeSeries?: { dailyMetricTimeSeries?: MetricSeries[] }[] }} MetricsReply */
/** @typedef {{ searchKeywordsCounts?: { searchKeyword?: string, insightsValue?: { value?: string | number, threshold?: string | number } }[] }} KeywordsReply */
/** @typedef {ReturnType<typeof performanceRanges>} PerformanceRanges */
/** @typedef {NonNullable<ReturnType<typeof summarizePerformance>>} PerformanceSummary */

import { forCount } from "./for-count.js";

/** @type {Readonly<Record<string, string>>} */
export const PERFORMANCE_METRICS = Object.freeze({
  BUSINESS_IMPRESSIONS_DESKTOP_MAPS: "views",
  BUSINESS_IMPRESSIONS_DESKTOP_SEARCH: "views",
  BUSINESS_IMPRESSIONS_MOBILE_MAPS: "views",
  BUSINESS_IMPRESSIONS_MOBILE_SEARCH: "views",
  CALL_CLICKS: "calls",
  WEBSITE_CLICKS: "websiteClicks",
  BUSINESS_DIRECTION_REQUESTS: "directions",
  BUSINESS_CONVERSATIONS: "messages",
  BUSINESS_BOOKINGS: "bookings"
});
export const PERFORMANCE_WINDOW_DAYS = 28;
const DAY_MS = 86_400_000;
const MAX_KEYWORDS = 25;
const DROP_SHARE = 0.3;
const DROP_MIN_ACTIONS = 20;
const ACTIONS = ["calls", "websiteClicks", "directions", "messages", "bookings"];
const FIELDS = ["views", ...ACTIONS];

const blank = () => Object.fromEntries(FIELDS.map((field) => [field, 0]));
/** @param {Date} date */
const ymd = (date) => ({
  year: date.getUTCFullYear(),
  month: date.getUTCMonth() + 1,
  day: date.getUTCDate()
});

/** @param {number} [now] */
export function performanceRanges(now = Date.now()) {
  const end = new Date(now - 3 * DAY_MS);
  const start = new Date(end.getTime() - (2 * PERFORMANCE_WINDOW_DAYS - 1) * DAY_MS);
  const monthEnd = new Date(Date.UTC(end.getUTCFullYear(), end.getUTCMonth(), 0));
  const monthStart = new Date(Date.UTC(monthEnd.getUTCFullYear(), monthEnd.getUTCMonth() - 2, 1));
  const yearStart = new Date(Date.UTC(monthStart.getUTCFullYear() - 1, monthStart.getUTCMonth(), 1));
  return {
    start: ymd(start),
    end: ymd(end),
    monthStart: ymd(monthStart),
    monthEnd: ymd(monthEnd),
    yearStart: ymd(yearStart)
  };
}

/** @param {{ start: ApiDate, end: ApiDate, yearStart?: ApiDate }} ranges */
export function performanceQuery({ start, end, yearStart }) {
  const params = new URLSearchParams();
  for (const metric of Object.keys(PERFORMANCE_METRICS)) params.append("dailyMetrics", metric);
  for (const [prefix, date] of /** @type {[string, ApiDate][]} */ ([
    ["dailyRange.startDate", yearStart || start],
    ["dailyRange.endDate", end]
  ])) {
    params.set(`${prefix}.year`, String(date.year));
    params.set(`${prefix}.month`, String(date.month));
    params.set(`${prefix}.day`, String(date.day));
  }
  return params.toString();
}

/** @param {{ monthStart: ApiDate, monthEnd: ApiDate }} ranges */
export function keywordQuery({ monthStart, monthEnd }) {
  const params = new URLSearchParams({ pageSize: "100" });
  params.set("monthlyRange.startMonth.year", String(monthStart.year));
  params.set("monthlyRange.startMonth.month", String(monthStart.month));
  params.set("monthlyRange.endMonth.year", String(monthEnd.year));
  params.set("monthlyRange.endMonth.month", String(monthEnd.month));
  return params.toString();
}

/** @param {{ count: number | null, below: number | null }} row */
const termWeight = (row) => row.count ?? (row.below ? row.below - 1 : 0);
/** @param {number} now @param {number} before */
const pct = (now, before) => (before ? Math.round(((now - before) / before) * 100) : null);

/** @param {MetricsReply | null | undefined} series @param {KeywordsReply | null | undefined} keywords @param {PerformanceRanges} ranges */
export function summarizePerformance(series, keywords, ranges) {
  const rows = (series?.multiDailyMetricTimeSeries || []).flatMap((item) => item.dailyMetricTimeSeries || []);
  if (!rows.length && !keywords?.searchKeywordsCounts?.length) return null;
  const endTime = Date.UTC(ranges.end.year, ranges.end.month - 1, ranges.end.day);
  const current = blank();
  const previous = blank();
  for (const row of rows) {
    const field = PERFORMANCE_METRICS[String(row.dailyMetric)];
    if (!field) continue;
    for (const point of row.timeSeries?.datedValues || []) {
      /** @type {ApiDate} */
      const date = point.date || {};
      const time = Date.UTC(Number(date.year), (date.month || 1) - 1, date.day || 1);
      const age = Math.round((endTime - time) / DAY_MS);
      const value = Number(point.value || 0);
      if (!Number.isFinite(value) || age < 0) continue;
      if (age < PERFORMANCE_WINDOW_DAYS) current[field] += value;
      else if (age < 2 * PERFORMANCE_WINDOW_DAYS) previous[field] += value;
    }
  }
  const yearOverYear = yearOverYearOf(rows, ranges);
  /** @param {Record<string, number>} totals */
  const actions = (totals) => ACTIONS.reduce((sum, field) => sum + totals[field], 0);
  current.actions = actions(current);
  previous.actions = actions(previous);
  const searchTerms = (keywords?.searchKeywordsCounts || [])
    .map((row) => ({
      term: String(row.searchKeyword || "").slice(0, 120),
      count: row.insightsValue?.value ? Number(row.insightsValue.value) : null,
      below: row.insightsValue?.threshold ? Number(row.insightsValue.threshold) : null
    }))
    .filter((row) => row.term)
    .sort((a, b) => termWeight(b) - termWeight(a))
    .slice(0, MAX_KEYWORDS);
  return {
    days: PERFORMANCE_WINDOW_DAYS,
    through: `${ranges.end.year}-${String(ranges.end.month).padStart(2, "0")}-${String(ranges.end.day).padStart(2, "0")}`,
    current,
    previous,
    change: Object.fromEntries([...FIELDS, "actions"].map((field) => [field, pct(current[field], previous[field])])),
    searchTerms,
    ...(yearOverYear ? { yearOverYear } : {}),
    ...(rows.length ? {} : { metricsMissing: true })
  };
}

const YEAR_FIELDS = ["calls", "websiteClicks", "directions"];
/** @param {number} year @param {number} month */
const monthKey = (year, month) => year * 12 + (month - 1);
const MONTH_NAMES = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** @param {number} from @param {number} to */
const monthSpan = (from, to) =>
  `${MONTH_NAMES[from % 12]}${Math.floor(from / 12) === Math.floor(to / 12) ? "" : ` ${Math.floor(from / 12)}`}–${MONTH_NAMES[to % 12]} ${Math.floor(to / 12)}`;

/** @param {MetricSeries[]} rows the daily metric series
 * @param {PerformanceRanges | null | undefined} ranges performanceRanges output
 * @description Calls, website clicks and directions for the last three full months against the same months a year before. */
function yearOverYearOf(rows, ranges) {
  if (!ranges?.monthStart || !ranges?.monthEnd) return null;
  const from = monthKey(ranges.monthStart.year, ranges.monthStart.month);
  const to = monthKey(ranges.monthEnd.year, ranges.monthEnd.month);
  const recent = Object.fromEntries(YEAR_FIELDS.map((field) => [field, 0]));
  const prior = Object.fromEntries(YEAR_FIELDS.map((field) => [field, 0]));
  let priorDays = 0;
  for (const row of rows) {
    const field = PERFORMANCE_METRICS[String(row.dailyMetric)];
    if (!YEAR_FIELDS.includes(field)) continue;
    for (const point of row.timeSeries?.datedValues || []) {
      const key = monthKey(Number(point.date?.year), Number(point.date?.month));
      const value = Number(point.value || 0);
      if (!Number.isFinite(value)) continue;
      if (key >= from && key <= to) recent[field] += value;
      else if (key >= from - 12 && key <= to - 12) {
        prior[field] += value;
        if (point.value !== undefined) priorDays += 1;
      }
    }
  }
  const priorTotal = YEAR_FIELDS.reduce((sum, field) => sum + prior[field], 0);
  if (!priorDays || !priorTotal) return null;
  return {
    months: monthSpan(from, to),
    priorMonths: monthSpan(from - 12, to - 12),
    current: recent,
    previous: prior,
    change: Object.fromEntries(
      YEAR_FIELDS.map((field) => [
        field,
        prior[field] ? Math.round(((recent[field] - prior[field]) / prior[field]) * 1000) / 10 : null
      ])
    )
  };
}

/** @param {PerformanceSummary | null | undefined} performance @param {string} [name] */
export function performanceFindings(performance, name = "Your listing") {
  if (!performance || performance.metricsMissing) return [];
  const { current, previous } = performance;
  if (previous.actions < DROP_MIN_ACTIONS || current.actions > previous.actions * (1 - DROP_SHARE)) return [];
  const drops = ACTIONS.filter((field) => previous[field] >= 5 && current[field] < previous[field] * (1 - DROP_SHARE));
  /** @type {Record<string, string>} */
  const label = {
    calls: "calls",
    websiteClicks: "website clicks",
    directions: "direction requests",
    messages: "messages",
    bookings: "bookings"
  };
  return [
    {
      type: "issue",
      severity: "warning",
      title: `Calls, clicks and directions from your Google profile fell ${Math.abs(Number(pct(current.actions, previous.actions)))}%`,
      why: "These are the customers your Business Profile sends you. A fall this size usually follows a ranking drop in Maps, a profile edit, a suspension warning, or a competitor taking your spot.",
      evidence: `${name}, last ${performance.days} ${forCount(performance.days, "day", "days")} to ${performance.through}: ${current.actions} ${forCount(current.actions, "action", "actions")} against ${previous.actions} in the ${performance.days} ${forCount(performance.days, "day", "days")} before. ${drops
        .map((field) => `${label[field]} ${previous[field]} → ${current[field]}`)
        .join(", ")}. Profile views ${previous.views} → ${current.views}.`,
      fix: "Check the profile for edits Google or anyone else made, compare your Maps grid with the last run, and look at which search terms dropped. Post an update, answer new reviews and refresh photos to show the profile is active.",
      acceptance: "Profile actions return to the level of the previous period.",
      source: "https://support.google.com/business/answer/9918379",
      workType: "listing",
      effort: "1 hour"
    }
  ];
}

/** @param {Partial<PerformanceSummary> | null | undefined} performance */
export function performanceSnapshot(performance) {
  if (!performance || performance.metricsMissing || !performance.current) return null;
  const totals = Object.fromEntries(FIELDS.map((field) => [field, Number(performance.current?.[field]) || 0]));
  return {
    through: String(performance.through || ""),
    days: Number(performance.days) || PERFORMANCE_WINDOW_DAYS,
    ...totals
  };
}

/** @param {{ site?: string, checkedAt?: string, profile?: { performance?: { through?: string, days?: unknown, views?: unknown, calls?: unknown, websiteClicks?: unknown, directions?: unknown, messages?: unknown, bookings?: unknown } | null } | null }} [input] */
export function profilePerformanceRow({ site = "", checkedAt = "", profile = null } = {}) {
  const stored = profile?.performance;
  if (!stored || typeof stored !== "object") return null;
  /** @param {unknown} value */
  const count = (value) => (Number.isFinite(Number(value)) ? Math.round(Number(value)) : 0);
  return {
    checked_at: String(checkedAt),
    site: String(site || "").replace(/^www\./, ""),
    through: /^\d{4}-\d{2}-\d{2}$/.test(stored.through || "") ? stored.through : null,
    days: count(stored.days) || PERFORMANCE_WINDOW_DAYS,
    views: count(stored.views),
    calls: count(stored.calls),
    website_clicks: count(stored.websiteClicks),
    directions: count(stored.directions),
    messages: count(stored.messages),
    bookings: count(stored.bookings)
  };
}
