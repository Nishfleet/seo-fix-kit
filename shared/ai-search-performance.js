import { parseCsv } from "./bing-ai-performance.js";
import { isZip, readZipEntries, xlsxSheets } from "./zip-read.js";

export const MAX_AI_EXPORT_BYTES = 5_000_000;
export const AI_SEARCH_SOURCES = ["google", "bing"];

const DIMENSIONS = [
  ["date", [/^date$/, /^day$/, /^dates?\b/, /^(hour|week|month)s?\b/]],
  ["page", [/page/, /^url$/, /^urls?\b/]],
  ["country", [/countr/]],
  ["device", [/device/]],
  ["query", [/quer/]],
  ["appearance", [/appearance/, /surface/, /feature/]]
];

const metric = (value) => {
  const text = String(value ?? "").trim();
  if (!text || text === "~" || text === "-" || text === "—") return 0;
  return Number(text.replace(/[,\s%]/g, "")) || 0;
};

export const isoDay = (value) => {
  const text = String(value ?? "").trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(text)) return text.slice(0, 10);
  if (/^\d{5}(\.\d+)?$/.test(text)) {
    const serial = Number(text);
    if (serial > 30000 && serial < 80000)
      return new Date(Date.UTC(1899, 11, 30) + serial * 86_400_000).toISOString().slice(0, 10);
  }
  const parsed = Date.parse(`${text} UTC`);
  return Number.isFinite(parsed) ? new Date(parsed).toISOString().slice(0, 10) : "";
};

const COMPARED = /\b(previous|prior|compared?|comparison|difference|change|delta|vs\.?|same period)\b/;
const PERIOD = /\b(last|past|current|this)\s+(\d+\s+)?(days?|weeks?|months?|years?)\b/;
const NOT_A_COUNT = /\bctr\b|click-?through|\brate\b|\bposition\b/;
const MONTHS =
  "jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?";
const NUMERIC_DATE = /\b\d{1,4}[-/.]\d{1,2}[-/.]\d{1,4}\b/g;
const NAMED_DATE = new RegExp(
  `\\b(?:(?:${MONTHS})\\.?\\s+\\d{1,2}(?:st|nd|rd|th)?|\\d{1,2}(?:st|nd|rd|th)?\\s+(?:${MONTHS})\\b\\.?)(?:\\s*[-–]\\s*(?:(?:${MONTHS})\\.?\\s+)?\\d{1,2}(?:st|nd|rd|th)?(?:\\s+(?:${MONTHS})\\b\\.?)?)?(?:,?\\s+\\d{4})?`,
  "g"
);

/** @param {string} name a lower-cased column name
 * @returns {{ rest: string, end: number }} the name without its date range, and the range's last day as a time (-Infinity when there is none)
 */
function withoutDates(name) {
  const found = [];
  const rest = name
    .replace(NUMERIC_DATE, (text) => (found.push(text), " "))
    .replace(NAMED_DATE, (text) => (found.push(text), " "));
  const ends = found.map((text) => {
    const year = text.match(/\b\d{4}\b/)?.[0] || "";
    const month = text.match(new RegExp(`\\b(${MONTHS})\\b`))?.[0] || "";
    let last = text
      .split(/\s*[-–]\s*(?=[a-z\d])/)
      .at(-1)
      .replace(/,/g, " ")
      .trim();
    if (/^\d{4}-\d{2}-\d{2}$|^\d{1,4}[-/.]\d{1,2}[-/.]\d{1,4}$/.test(text)) last = text;
    else {
      if (!new RegExp(`\\b(${MONTHS})\\b`).test(last)) last = `${month} ${last}`;
      if (!/\b\d{4}\b/.test(last)) last = `${last} ${year}`;
    }
    const day = isoDay(last);
    return day ? Date.parse(day) : NaN;
  });
  return { rest: rest.replace(/\s*[-–]\s*/g, " "), end: Math.max(...ends.filter(Number.isFinite)) };
}

/** @param {string[]} header lower-cased column names
 * @param {RegExp} metric the metric word, such as clicks or impressions
 * @returns {{ plain: number, parts: number[], skipped: boolean }} plain is a total column (no surface word), parts are
 *   the current-period columns to add up when there is none, skipped says a compared period was left out
 */
function metricColumns(header, metric) {
  const columns = header
    .map((name, index) => ({ name, index }))
    .filter(({ name }) => metric.test(name) && !NOT_A_COUNT.test(name));
  const bare = (name) =>
    name
      .replace(metric, "")
      .replace(PERIOD, "")
      .replace(/\b(total|all|ai|sum)\b/g, "")
      .replace(/[^a-z0-9]+/g, "");
  const groups = new Map();
  for (const column of columns.filter(({ name }) => !COMPARED.test(name))) {
    const { rest, end } = withoutDates(column.name);
    const key = bare(rest);
    groups.set(key, [...(groups.get(key) || []), { ...column, key, end }]);
  }
  const current = [...groups.values()].map((group) => {
    if (group.length < 2) return group[0];
    if (group.every(({ end }) => end > 0)) return group.reduce((a, b) => (b.end > a.end ? b : a));
    return (
      group.find(({ name }) => /\b(this|current)\s+(day|week|month|year)\b/.test(name)) ||
      group.find(({ name }) => !/\blast\s+(day|week|month|year)\b/.test(name)) ||
      group[0]
    );
  });
  current.sort((a, b) => a.index - b.index);
  const plain = current.find(({ key }) => !key);
  return {
    plain: plain ? plain.index : -1,
    parts: current.map(({ index }) => index),
    skipped: current.length < columns.length
  };
}

/** @param {string} raw a date cell, which may be a range such as "Nov 30 – Dec 6, 2026"
 * @returns {string} the first day it covers, as YYYY-MM-DD, or "" when it is not a date
 */
function periodStart(raw) {
  const [first, ...rest] = raw.split(/\s+[-–]\s+|\s*–\s*/);
  if (!rest.length) return isoDay(/^\d{4}-\d{2}$/.test(raw) ? `${raw}-01` : raw);
  const year = /\b\d{4}\b/.test(first) ? "" : rest.join(" ").match(/\b\d{4}\b/)?.[0] || "";
  return isoDay(`${first} ${year}`.trim());
}

const DAY_MS = 86_400_000;
const addDays = (day, count) => new Date(Date.parse(day) + count * DAY_MS).toISOString().slice(0, 10);

/** @param {{ period: string, rows: { key: string }[] }} table the date table
 * @returns {string} hour, day, week or month: what one row of the export covers
 */
function granularity(table) {
  if (table.period) return table.period;
  const days = [...new Set(table.rows.map((row) => row.key))].sort();
  if (days.length < 2) return "day";
  const gaps = days.slice(1).map((day, index) => (Date.parse(day) - Date.parse(days[index])) / DAY_MS);
  if (gaps.every((gap) => gap === 7)) return "week";
  if (days.every((day) => day.endsWith("-01")) && gaps.every((gap) => gap >= 28 && gap <= 31)) return "month";
  return "day";
}

/** @param {number} value a period's count
 * @param {number} parts how many days share it
 * @returns {number[]} whole numbers that add up to value, as evenly as possible
 */
const spread = (value, parts) => {
  const whole = Math.round(value);
  const base = Math.floor(whole / parts);
  return Array.from({ length: parts }, (_, index) => base + (index < whole - base * parts ? 1 : 0));
};

/** @param {{ period: string, rows: { key: string, impressions: number, clicks: number, surfaces?: Record<string, number> }[] }} table
 * @param {string} today the last day a weekly or monthly total may be spread to
 * @returns {{ granularity: string, days: { key: string, impressions: number, clicks: number, surfaces?: Record<string, number> }[] }}
 *   one row per day: hours are added up, and each week or month is spread evenly over the days it covers
 */
function dailyRows(table, today) {
  const unit = granularity(table);
  const byDay = new Map();
  const add = (key, values) => {
    const entry = byDay.get(key) || { key, impressions: 0, clicks: 0 };
    entry.impressions += values.impressions;
    entry.clicks += values.clicks;
    if (values.surfaces) {
      entry.surfaces ||= {};
      for (const [name, count] of Object.entries(values.surfaces))
        entry.surfaces[name] = (entry.surfaces[name] || 0) + count;
    }
    byDay.set(key, entry);
  };
  for (const row of table.rows) {
    if (unit !== "week" && unit !== "month") {
      add(row.key, row);
      continue;
    }
    const start = unit === "month" ? `${row.key.slice(0, 8)}01` : row.key;
    const end =
      unit === "month"
        ? addDays(new Date(Date.UTC(+start.slice(0, 4), +start.slice(5, 7), 1)).toISOString(), -1)
        : addDays(start, 6);
    const last = end > today && start <= today ? today : end;
    const days = Array.from({ length: Math.round((Date.parse(last) - Date.parse(start)) / DAY_MS) + 1 }, (_, index) =>
      addDays(start, index)
    );
    const impressions = spread(row.impressions, days.length);
    const clicks = spread(row.clicks, days.length);
    const surfaces = row.surfaces
      ? Object.entries(row.surfaces).map(([name, count]) => [name, spread(count, days.length)])
      : null;
    days.forEach((day, index) =>
      add(day, {
        impressions: impressions[index],
        clicks: clicks[index],
        ...(surfaces ? { surfaces: Object.fromEntries(surfaces.map(([name, counts]) => [name, counts[index]])) } : {})
      })
    );
  }
  return { granularity: unit, days: [...byDay.values()].sort((a, b) => a.key.localeCompare(b.key)) };
}

function readTable(rows) {
  const headerAt = rows.findIndex((cells) => cells.some((cell) => /impression|click/i.test(String(cell))));
  if (headerAt < 0) return null;
  const header = rows[headerAt].map((name) => String(name).trim().toLowerCase());
  const impressions = metricColumns(header, /impressions?/);
  const clicks = metricColumns(header, /clicks?/);
  const clicksAt = clicks.plain >= 0 ? clicks.plain : (clicks.parts[0] ?? -1);
  const dimension = DIMENSIONS.map(([key, patterns]) => [
    key,
    header.findIndex(
      (name) => !/impression|click|ctr|position/.test(name) && patterns.some((pattern) => pattern.test(name))
    )
  ]).find(([, index]) => index >= 0);
  if (!dimension || (!impressions.parts.length && clicksAt < 0)) return null;
  const surfaceColumns = [impressions, clicks].flatMap(({ plain, parts }) => {
    const split = parts.filter((index) => index !== plain);
    return split.length > 1 ? split : [];
  });
  const surfaces = surfaceColumns.map((index) => [index, String(rows[headerAt][index]).trim()]);
  const out = [];
  for (const cells of rows.slice(headerAt + 1)) {
    const raw = String(cells[dimension[1]] ?? "").trim();
    const key = dimension[0] === "date" ? periodStart(raw) : raw;
    if (!key) continue;
    const total = ({ plain, parts }) =>
      plain >= 0 ? metric(cells[plain]) : parts.reduce((sum, index) => sum + metric(cells[index]), 0);
    const row = { key, impressions: total(impressions), clicks: total(clicks) };
    if (surfaces.length > 1)
      row.surfaces = Object.fromEntries(surfaces.map(([index, name]) => [name, metric(cells[index])]));
    out.push(row);
  }
  return {
    dimension: dimension[0],
    period: dimension[0] === "date" ? header[dimension[1]].match(/^(hour|week|month)/)?.[1] || "" : "",
    hasClicks: clicksAt >= 0,
    previousPeriodSkipped: impressions.skipped || clicks.skipped,
    rows: out
  };
}

async function tablesFrom(input) {
  const bytes = typeof input === "string" ? null : input;
  if (bytes && isZip(bytes)) {
    const entries = await readZipEntries(bytes);
    if (entries.has("xl/workbook.xml")) return (await xlsxSheets(bytes)).map((sheet) => sheet.rows);
    const decoder = new TextDecoder();
    return [...entries.entries()]
      .filter(([name]) => /\.(csv|tsv|txt)$/i.test(name))
      .map(([, data]) => parseCsv(decoder.decode(data)));
  }
  return [parseCsv(typeof input === "string" ? input : new TextDecoder().decode(input))];
}

const top = (rows, limit = 25) =>
  [...rows].sort((a, b) => b.impressions - a.impressions || b.clicks - a.clicks).slice(0, limit);

/** @param {string | Uint8Array} input the export file
 * @param {{ today?: string }} [options] today caps how far a weekly or monthly total is spread
 */
export async function analyzeGscAiPerformance(input, { today = new Date().toISOString().slice(0, 10) } = {}) {
  let tables;
  try {
    tables = await tablesFrom(input);
  } catch {
    return { status: "unreadable" };
  }
  const found = {};
  for (const rows of tables) {
    const table = readTable(rows);
    if (table && !found[table.dimension]) found[table.dimension] = table;
  }
  if (!Object.keys(found).length) return { status: "unrecognized" };
  const { granularity: unit, days: daily } = found.date
    ? dailyRows(found.date, today)
    : { granularity: "day", days: [] };
  const totalFrom = (table) => table.rows.reduce((sum, row) => sum + row.impressions, 0);
  const anchor = found.date || found.country || found.device || found.page || Object.values(found)[0];
  const impressions = totalFrom(anchor);
  const clicks = anchor.rows.reduce((sum, row) => sum + row.clicks, 0);
  if (!impressions && !clicks) return { status: "empty" };
  return {
    status: "ready",
    source: "google",
    impressions,
    clicks,
    hasClicks: Object.values(found).some((table) => table.hasClicks),
    ...(Object.values(found).some((table) => table.previousPeriodSkipped) ? { previousPeriodSkipped: true } : {}),
    ...(unit === "week" || unit === "month" ? { spreadFrom: unit } : {}),
    range: daily.length ? { start: daily[0].key, end: daily.at(-1).key } : null,
    daily: daily.map((row) => ({
      day: row.key,
      impressions: row.impressions,
      clicks: row.clicks,
      ...(row.surfaces ? { surfaces: row.surfaces } : {})
    })),
    pages: top(found.page?.rows || []),
    countries: top(found.country?.rows || [], 15),
    devices: top(found.device?.rows || [], 5),
    queries: top(found.query?.rows || []),
    appearances: top(found.appearance?.rows || [], 10)
  };
}

export function monthlyTotals(days = []) {
  const months = new Map();
  for (const row of days) {
    const month = String(row.day).slice(0, 7);
    const entry = months.get(month) || { month, impressions: 0, clicks: 0, citations: 0 };
    entry.impressions += Number(row.impressions) || 0;
    entry.clicks += Number(row.clicks) || 0;
    entry.citations += Number(row.citations) || 0;
    months.set(month, entry);
  }
  return [...months.values()].sort((a, b) => a.month.localeCompare(b.month));
}

const pct = (part, whole) => (whole > 0 ? Math.round((part / whole) * 1000) / 10 : null);

export function aiSearchShare(aiDays = [], searchDays = []) {
  const totals = new Map(searchDays.map((row) => [row.day, row]));
  const months = new Map();
  let ai = { impressions: 0, clicks: 0 };
  let all = { impressions: 0, clicks: 0 };
  let days = 0;
  for (const row of aiDays) {
    const total = totals.get(row.day);
    if (!total) continue;
    days += 1;
    const aiImpressions = Number(row.impressions) || 0;
    const aiClicks = Number(row.clicks) || 0;
    const allImpressions = Number(total.impressions) || 0;
    const allClicks = Number(total.clicks) || 0;
    ai = { impressions: ai.impressions + aiImpressions, clicks: ai.clicks + aiClicks };
    all = { impressions: all.impressions + allImpressions, clicks: all.clicks + allClicks };
    const month = String(row.day).slice(0, 7);
    const entry = months.get(month) || { month, aiImpressions: 0, aiClicks: 0, impressions: 0, clicks: 0 };
    entry.aiImpressions += aiImpressions;
    entry.aiClicks += aiClicks;
    entry.impressions += allImpressions;
    entry.clicks += allClicks;
    months.set(month, entry);
  }
  if (!days) return null;
  return {
    days,
    impressionShare: pct(ai.impressions, all.impressions),
    clickShare: pct(ai.clicks, all.clicks),
    aiCtr: pct(ai.clicks, ai.impressions),
    searchCtr: pct(all.clicks, all.impressions),
    monthly: [...months.values()]
      .sort((a, b) => a.month.localeCompare(b.month))
      .map((entry) => ({
        month: entry.month,
        impressionShare: pct(entry.aiImpressions, entry.impressions),
        clickShare: pct(entry.aiClicks, entry.clicks),
        aiCtr: pct(entry.aiClicks, entry.aiImpressions),
        searchCtr: pct(entry.clicks, entry.impressions)
      }))
  };
}
