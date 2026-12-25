/** @typedef {{ clicks: number, impressions: number }} ClickTotals */
/** @typedef {ReturnType<typeof dailyRows>[number]} DailyClicks */
/** @typedef {ReturnType<typeof pageChanges>} PageChanges */
/** @typedef {NonNullable<ReturnType<typeof buildSearchPulse>>} SearchPulse */

const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;
const WEEK_MS = 7 * DAY_MS;
const MIN_PAGE_CHANGE = 3;

/** @param {number} now @param {number} [daysBack] */
export function pacificDate(now, daysBack = 0) {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Los_Angeles",
    year: "numeric",
    month: "2-digit",
    day: "2-digit"
  }).format(new Date(now - daysBack * DAY_MS));
}

export function searchPulseRanges(now = Date.now()) {
  return {
    hours: { startDate: pacificDate(now, 9), endDate: pacificDate(now) },
    day: { startDate: pacificDate(now, 1), endDate: pacificDate(now, 1) },
    weekBefore: { startDate: pacificDate(now, 8), endDate: pacificDate(now, 8) }
  };
}

/** @param {ClickTotals[]} rows @returns {ClickTotals} */
const total = (rows) =>
  rows.reduce((sum, row) => ({ clicks: sum.clicks + row.clicks, impressions: sum.impressions + row.impressions }), {
    clicks: 0,
    impressions: 0
  });

/** @param {unknown} rows Search Console rows by hour */
function hourRows(rows) {
  return (Array.isArray(rows) ? rows : [])
    .map((row) => ({
      at: Date.parse(String(row?.keys?.[0] || "")),
      hour: String(row?.keys?.[0] || ""),
      clicks: Number(row?.clicks) || 0,
      impressions: Number(row?.impressions) || 0
    }))
    .filter((row) => Number.isFinite(row.at))
    .sort((a, b) => a.at - b.at);
}

/** @param {unknown} day Search Console rows by page for the day @param {unknown} weekBefore the same day a week before */
export function pageChanges(day, weekBefore) {
  /** @param {unknown} rows */
  const clicks = (rows) => {
    /** @type {Map<string, number>} */
    const map = new Map();
    for (const row of Array.isArray(rows) ? rows : []) {
      const page = String(row?.keys?.[0] || "");
      if (page) map.set(page, (map.get(page) || 0) + (Number(row?.clicks) || 0));
    }
    return map;
  };
  const now = clicks(day);
  const before = clicks(weekBefore);
  const changes = [...new Set([...now.keys(), ...before.keys()])]
    .map((page) => ({ page, clicks: now.get(page) || 0, previousClicks: before.get(page) || 0 }))
    .map((row) => ({ ...row, change: row.clicks - row.previousClicks }))
    .filter((row) => Math.abs(row.change) >= MIN_PAGE_CHANGE);
  return {
    rising: changes
      .filter((row) => row.change > 0)
      .sort((a, b) => b.change - a.change || a.page.localeCompare(b.page))
      .slice(0, 5),
    falling: changes
      .filter((row) => row.change < 0)
      .sort((a, b) => a.change - b.change || a.page.localeCompare(b.page))
      .slice(0, 5)
  };
}

/** @param {{ hours: unknown, day: unknown, weekBefore: unknown, ranges?: ReturnType<typeof searchPulseRanges> | null }} input */
export function buildSearchPulse({ hours, day, weekBefore, ranges }) {
  const rows = hourRows(hours);
  if (!rows.length) return null;
  const latest = rows[rows.length - 1].at;
  const last24 = total(rows.filter((row) => row.at > latest - DAY_MS));
  const weekAgo24 = total(rows.filter((row) => row.at > latest - DAY_MS - WEEK_MS && row.at <= latest - WEEK_MS));
  const hasWeekAgo = rows[0].at <= latest - WEEK_MS - DAY_MS + HOUR_MS;
  const hasDayBefore = rows[0].at <= latest - 2 * DAY_MS + HOUR_MS;
  return {
    updatedThrough: rows[rows.length - 1].hour,
    last24,
    previous24: hasDayBefore
      ? total(rows.filter((row) => row.at > latest - 2 * DAY_MS && row.at <= latest - DAY_MS))
      : null,
    weekAgo24: hasWeekAgo ? weekAgo24 : null,
    hours: rows
      .filter((row) => row.at > latest - 2 * DAY_MS)
      .map(({ hour, clicks, impressions }) => ({ hour, clicks, impressions })),
    day: ranges?.day?.startDate || "",
    weekBeforeDay: ranges?.weekBefore?.startDate || "",
    pages: pageChanges(day, weekBefore)
  };
}

export const SEARCH_HISTORY_DAYS = 486;
const PAGE_RANGE_DAYS = { week: 7, month: 30 };

/** @param {string} day */
const dayNumber = (day) => Math.round(Date.parse(`${day}T00:00:00Z`) / DAY_MS);
/** @param {number} number */
const dayString = (number) => new Date(number * DAY_MS).toISOString().slice(0, 10);

export function searchHistoryRanges(now = Date.now()) {
  const end = dayNumber(pacificDate(now, 1));
  /** @param {number} days @param {number} [back] */
  const window = (days, back = 0) => ({
    startDate: dayString(end - back - days + 1),
    endDate: dayString(end - back)
  });
  return {
    daily: { startDate: pacificDate(now, SEARCH_HISTORY_DAYS), endDate: dayString(end) },
    week: { current: window(7), previous: window(7, 7) },
    month: { current: window(30), previous: window(30, 30) }
  };
}

/** @param {unknown} rows Search Console rows by date, or stored daily rows */
export function dailyRows(rows) {
  return (Array.isArray(rows) ? rows : [])
    .map((row) => ({
      day: String(row?.keys?.[0] ?? row?.day ?? ""),
      clicks: Number(row?.clicks) || 0,
      impressions: Number(row?.impressions) || 0
    }))
    .filter((row) => /^\d{4}-\d{2}-\d{2}$/.test(row.day));
}

/** @param {unknown} stored @param {unknown} fresh @param {string} [freshStart] */
export function mergeSearchHistory(stored, fresh, freshStart) {
  /** @type {Map<string, DailyClicks>} */
  const byDay = new Map();
  for (const row of dailyRows(stored)) byDay.set(row.day, row);
  if (freshStart) for (const day of byDay.keys()) if (day >= freshStart) byDay.delete(day);
  for (const row of dailyRows(fresh)) byDay.set(row.day, row);
  return [...byDay.values()].sort((a, b) => a.day.localeCompare(b.day));
}

/** @param {unknown} stored @param {unknown} fresh @param {string} lastDay */
export function changedHistoryDays(stored, fresh, lastDay) {
  const before = new Map(dailyRows(stored).map((row) => [row.day, row]));
  return dailyRows(fresh).filter((row) => {
    if (row.day > lastDay) return false;
    const old = before.get(row.day);
    return !old || old.clicks !== row.clicks || old.impressions !== row.impressions;
  });
}

/** @param {Map<number, DailyClicks>} byDay @param {number} first @param {number} last @param {number} earliest */
function windowTotal(byDay, first, last, earliest) {
  if (last < earliest) return null;
  let clicks = 0;
  let impressions = 0;
  for (let day = Math.max(first, earliest); day <= last; day += 1) {
    const row = byDay.get(day);
    if (row) {
      clicks += row.clicks;
      impressions += row.impressions;
    }
  }
  const days = last - Math.max(first, earliest) + 1;
  return { clicks, impressions, days, partial: first < earliest };
}

/** @param {{ history: unknown, earliestDay?: string, endDay: string, pulse?: SearchPulse | null, pages?: Record<string, PageChanges> | null }} input */
export function buildSearchRanges({ history, earliestDay, endDay, pulse, pages }) {
  const rows = dailyRows(history)
    .filter((row) => row.day <= endDay)
    .sort((a, b) => a.day.localeCompare(b.day));
  if (!rows.length && !pulse) return null;
  const byDay = new Map(rows.map((row) => [dayNumber(row.day), row]));
  const end = dayNumber(endDay);
  const earliest = dayNumber([earliestDay, rows[0]?.day].filter(Boolean).sort()[0] || endDay);
  /** @param {number} days */
  const span = (days) => ({
    current: windowTotal(byDay, end - days + 1, end, earliest),
    previous: windowTotal(byDay, end - 2 * days + 1, end - days, earliest)
  });
  const ranges = [];
  if (pulse) {
    ranges.push({
      key: "day",
      days: 1,
      current: { ...pulse.last24, days: 1, partial: false },
      previous: pulse.previous24 ? { ...pulse.previous24, days: 1, partial: false } : null,
      pages: pulse.pages
    });
  }
  if (rows.length) {
    for (const [key, days] of /** @type {[string, number][]} */ ([
      ["week", 7],
      ["month", 30],
      ["year", 365]
    ])) {
      ranges.push({ key, days, ...span(days), pages: pages?.[key] || null });
    }
    const allDays = end - earliest + 1;
    ranges.push({
      key: "all",
      days: allDays,
      current: windowTotal(byDay, earliest, end, earliest),
      previous: null,
      pages: null
    });
  }
  const months = new Map();
  for (const row of rows) {
    const month = row.day.slice(0, 7);
    const entry = months.get(month) || { month, clicks: 0, impressions: 0 };
    entry.clicks += row.clicks;
    entry.impressions += row.impressions;
    months.set(month, entry);
  }
  return {
    endDay,
    firstDay: rows.length ? dayString(earliest) : "",
    ranges,
    months: [...months.values()]
  };
}

/** @param {Record<string, { current?: unknown, previous?: unknown } | undefined> | null | undefined} results */
export function rangePageChanges(results) {
  return Object.fromEntries(
    Object.keys(PAGE_RANGE_DAYS)
      .filter((key) => results?.[key]?.current && results?.[key]?.previous)
      .map((key) => [key, pageChanges(results?.[key]?.current, results?.[key]?.previous)])
  );
}
