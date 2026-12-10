import { parseCsv } from "./bing-ai-performance.js";
import { isZip, readZipEntries, xlsxSheets } from "./zip-read.js";

export const MAX_AI_EXPORT_BYTES = 5_000_000;
export const AI_SEARCH_SOURCES = ["google", "bing"];

const DIMENSIONS = [
  ["date", [/^date$/, /^day$/, /^dates?\b/]],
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

const COMPARED = /\b(previous|prior|compared?|comparison|difference|change|delta|vs\.?)\b/;
const PERIOD = /\b(last|past|current|this)\s+(\d+\s+)?(days?|weeks?|months?|years?)\b/;
const NOT_A_COUNT = /ctr|click-?through|rate|position/;

/** @param {string[]} header lower-cased column names
 * @param {RegExp} metric the metric word, such as clicks or impressions
 * @returns {{ plain: number, parts: number[], skipped: boolean }} plain is a total column (no surface word), parts are
 *   the current-period columns to add up when there is none, skipped says a compared period was left out
 */
function metricColumns(header, metric) {
  const columns = header
    .map((name, index) => ({ name, index }))
    .filter(({ name }) => metric.test(name) && !NOT_A_COUNT.test(name));
  const current = columns.filter(({ name }) => !COMPARED.test(name));
  const bare = (name) =>
    name
      .replace(metric, "")
      .replace(PERIOD, "")
      .replace(/\b(total|all|ai|sum)\b/g, "")
      .replace(/[^a-z0-9]+/g, "");
  const plain = current.find(({ name }) => !bare(name));
  return {
    plain: plain ? plain.index : -1,
    parts: current.map(({ index }) => index),
    skipped: current.length < columns.length
  };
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
    const key = dimension[0] === "date" ? isoDay(raw) : raw;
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

export async function analyzeGscAiPerformance(input) {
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
  const daily = (found.date?.rows || []).sort((a, b) => a.key.localeCompare(b.key));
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
