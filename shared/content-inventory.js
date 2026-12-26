export const INVENTORY_PAGES = Object.freeze({ proof_monitoring: 25, agency_workspace: 100 });
export const GRADE_DROP_POINTS = 10;
export const INVENTORY_LOOKBACK_DAYS = 28;

export const inventoryMonth = (now = Date.now()) => new Date(now).toISOString().slice(0, 7);

/** @param {string} month YYYY-MM */
export function previousMonth(month) {
  const [year, index] = String(month).split("-").map(Number);
  const date = new Date(Date.UTC(year, index - 2, 1));
  return date.toISOString().slice(0, 7);
}

/** @param {number | null | undefined} score */
export const gradeLabel = (score) =>
  score === null || score === undefined ? "unknown" : score >= 80 ? "strong" : score >= 60 ? "close" : "behind";

/** @param {unknown} value */
const cleanQuery = (value) =>
  String(value || "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 120);

/** @typedef {{ keys?: string[], clicks?: number, impressions?: number, position?: number }} SearchRow
 * @typedef {{ url: string, clicks: number, impressions: number, query: string, queryClicks: number,
 *   queryImpressions: number, position?: number | null }} PageTotals
 * @typedef {{ url: string, score?: number | null, clicks?: number, status?: string,
 *   query?: string }} GradedRow
 * @typedef {GradedRow & { score: number, clicks: number }} ScoredRow */

/** @param {SearchRow[]} [rows]
 * @param {number} [limit] */
export function inventoryPages(rows = [], limit = 25) {
  /** @type {Map<string, PageTotals>} */
  const pages = new Map();
  for (const row of rows) {
    const [page, query] = row?.keys || [];
    const url = String(page || "");
    const keyword = cleanQuery(query);
    if (!/^https?:\/\//i.test(url) || !keyword) continue;
    const clicks = Number(row.clicks) || 0;
    const impressions = Number(row.impressions) || 0;
    const entry = pages.get(url) || {
      url,
      clicks: 0,
      impressions: 0,
      query: "",
      queryClicks: -1,
      queryImpressions: -1
    };
    entry.clicks += clicks;
    entry.impressions += impressions;
    if (clicks > entry.queryClicks || (clicks === entry.queryClicks && impressions > entry.queryImpressions)) {
      entry.query = keyword;
      entry.queryClicks = clicks;
      entry.queryImpressions = impressions;
      entry.position = Number(row.position) || null;
    }
    pages.set(url, entry);
  }
  return [...pages.values()]
    .sort((a, b) => b.clicks - a.clicks || b.impressions - a.impressions || a.url.localeCompare(b.url))
    .slice(0, Math.max(0, limit))
    .map(({ url, clicks, impressions, query, position }) => ({
      url,
      clicks,
      impressions,
      query,
      position: position ? Math.round(position * 10) / 10 : null
    }));
}

/** @template {GradedRow} T
 * @param {GradedRow[]} [previous]
 * @param {T[]} [current]
 * @param {number} [points] */
export function gradeDrops(previous = [], current = [], points = GRADE_DROP_POINTS) {
  const scored = /** @type {ScoredRow[]} @description filtered to finite scores */ (
    previous.filter((row) => Number.isFinite(row.score))
  );
  const before = new Map(scored.map((row) => [row.url, row]));
  const graded = /** @type {(T & ScoredRow)[]} @description filtered to finite scores below */ (current);
  return graded
    .filter((row) => Number.isFinite(row.score) && before.has(row.url))
    .map((row) => {
      const last = /** @type {ScoredRow} @description has() was just checked */ (before.get(row.url));
      return { ...row, previousScore: last.score, change: row.score - last.score };
    })
    .filter((row) => row.change <= -points)
    .sort((a, b) => a.change - b.change || b.clicks - a.clicks);
}

/** @param {GradedRow[]} [rows]
 * @param {GradedRow[]} [previous] */
export function inventorySummary(rows = [], previous = []) {
  const graded = /** @type {ScoredRow[]} @description filtered to finite scores */ (
    rows.filter((row) => Number.isFinite(row.score))
  );
  const average = graded.length ? Math.round(graded.reduce((sum, row) => sum + row.score, 0) / graded.length) : null;
  const before = /** @type {ScoredRow[]} @description filtered to finite scores */ (
    previous.filter((row) => Number.isFinite(row.score))
  );
  const previousAverage = before.length
    ? Math.round(before.reduce((sum, row) => sum + row.score, 0) / before.length)
    : null;
  return {
    pages: rows.length,
    graded: graded.length,
    pending: rows.filter((row) => row.status === "pending").length,
    strong: graded.filter((row) => row.score >= 80).length,
    close: graded.filter((row) => row.score >= 60 && row.score < 80).length,
    behind: graded.filter((row) => row.score < 60).length,
    average,
    previousAverage,
    dropped: gradeDrops(previous, rows).length
  };
}
