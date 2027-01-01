import { forCount } from "./for-count.js";

const DAY_MS = 86_400_000;
export const BASELINE_COMPARE_WEEKS = 12;
const MONTHS = 3;

/** @param {unknown} value */
const num = (value) => (Number.isFinite(Number(value)) ? Number(value) : null);
/** @param {number | null} before
 * @param {number | null} after */
const change = (before, after) =>
  before === null || after === null ? null : before > 0 ? Math.round(((after - before) / before) * 1000) / 10 : null;

/** @typedef {{ month: string, clicks?: unknown, impressions?: unknown }} MonthRow
 * @typedef {{ status?: string, keywords?: { keyword?: string,
 *   summary?: { top3?: unknown, points?: unknown, averageRank?: unknown } | null }[] }} Grid
 * @typedef {{ calls?: unknown, websiteClicks?: unknown, directions?: unknown }} ProfileTotals
 * @typedef {{ localDepth?: { performance?: { days?: unknown, through?: unknown, metricsMissing?: unknown,
 *       current: ProfileTotals, yearOverYear?: { months?: unknown, current: ProfileTotals } | null } | null,
 *     aiAnswers?: { prompts?: { prompt?: string, engine?: string, named?: unknown,
 *       rivalsNamed?: string[] }[] } | null } | null,
 *   searchPerformance?: { ranges?: { months?: MonthRow[] } | null } | null, localRankGrid?: Grid | null }} BaselineReport
 * @typedef {{ savedAt?: string, gbp?: ProfileTotals | null, gsc?: { clicks?: unknown } | null,
 *   grid?: { top3Share?: unknown } | null, ai?: { named?: boolean }[] }} Baseline */

/** @param {MonthRow[] | null | undefined} rows
 * @param {number} now */
function fullMonths(rows, now) {
  const current = new Date(now).toISOString().slice(0, 7);
  return (rows || [])
    .filter((row) => row?.month && row.month < current)
    .sort((a, b) => a.month.localeCompare(b.month))
    .slice(-MONTHS);
}

/** @param {Grid | null | undefined} grid */
function gridSummary(grid) {
  if (grid?.status !== "ready") return null;
  const keywords = (grid.keywords || []).map((row) => ({
    keyword: String(row.keyword || ""),
    top3: Number(row.summary?.top3) || 0,
    points: Number(row.summary?.points) || 0,
    averageRank: num(row.summary?.averageRank)
  }));
  const points = keywords.reduce((sum, row) => sum + row.points, 0);
  const top3 = keywords.reduce((sum, row) => sum + row.top3, 0);
  return { keywords, top3Share: points ? Math.round((top3 / points) * 100) : null };
}

/** @param {object} [input] an audit report
 * @param {number} [now] clock
 * @returns the numbers to freeze as a local baseline: profile calls, website clicks and directions over the last three full months, Search Console clicks for the same months, the map grid, and which businesses AI answers name for the top searches */
export function baselineFromReport(input = {}, now = Date.now()) {
  const report = /** @type {BaselineReport} @description stored report data */ (input);
  const performance = report.localDepth?.performance;
  const year = performance?.yearOverYear;
  const gbp = year
    ? {
        months: year.months,
        calls: year.current.calls,
        websiteClicks: year.current.websiteClicks,
        directions: year.current.directions
      }
    : performance && !performance.metricsMissing
      ? {
          months: `last ${performance.days} ${forCount(performance.days, "day", "days")} to ${performance.through}`,
          calls: performance.current.calls,
          websiteClicks: performance.current.websiteClicks,
          directions: performance.current.directions
        }
      : null;
  const months = fullMonths(report.searchPerformance?.ranges?.months, now);
  const gsc = months.length
    ? {
        months: months.map((row) => row.month),
        clicks: months.reduce((sum, row) => sum + (Number(row.clicks) || 0), 0),
        impressions: months.reduce((sum, row) => sum + (Number(row.impressions) || 0), 0)
      }
    : null;
  const ai = (report.localDepth?.aiAnswers?.prompts || []).slice(0, 5).map((row) => ({
    prompt: String(row.prompt || ""),
    engine: String(row.engine || ""),
    named: Boolean(row.named),
    rivals: (row.rivalsNamed || []).slice(0, 5)
  }));
  const grid = gridSummary(report.localRankGrid);
  if (!gbp && !gsc && !grid && !ai.length) return null;
  return { savedAt: new Date(now).toISOString(), gbp, gsc, grid, ai };
}

/** @param {unknown} saved a saved baseline
 * @param {object} [report] the latest audit report
 * @param {number} [now] clock
 * @returns the week since the baseline, when the week-12 check is due, and each number then and now */
export function compareBaseline(saved, report = {}, now = Date.now()) {
  const baseline = /** @type {Baseline | null | undefined} @description stored by baselineFromReport */ (saved);
  if (!baseline?.savedAt) return null;
  const current = /** @type {Baseline} @description nothing to compare reads as empty */ (
    baselineFromReport(report, now) || {}
  );
  const savedTime = Date.parse(baseline.savedAt);
  const week = Math.max(1, Math.floor((now - savedTime) / (7 * DAY_MS)) + 1);
  /** @type {{ key: string, label: string, before: number | null, after: number | null, change: number | null }[]} */
  const rows = [];
  const add = (
    /** @type {string} */ key,
    /** @type {string} */ label,
    /** @type {number | null | undefined} */ before,
    /** @type {number | null | undefined} */ after
  ) => {
    if (before === null || before === undefined) return;
    const now = after === undefined ? null : after;
    rows.push({ key, label, before, after: now, change: change(before, now) });
  };
  if (baseline.gbp) {
    add("calls", "Profile calls", num(baseline.gbp.calls), num(current.gbp?.calls));
    add("websiteClicks", "Profile website clicks", num(baseline.gbp.websiteClicks), num(current.gbp?.websiteClicks));
    add("directions", "Direction requests", num(baseline.gbp.directions), num(current.gbp?.directions));
  }
  if (baseline.gsc)
    add("gscClicks", "Search Console clicks (3 months)", num(baseline.gsc.clicks), num(current.gsc?.clicks));
  if (baseline.grid)
    add("gridTop3", "Map grid points in the top 3 (%)", num(baseline.grid.top3Share), num(current.grid?.top3Share));
  const namedBefore = (baseline.ai || []).filter((row) => row.named).length;
  const namedNow = (current.ai || []).filter((row) => row.named).length;
  if ((baseline.ai || []).length)
    add("aiNamed", "AI answers naming you", namedBefore, current.ai?.length ? namedNow : null);
  const dueOn = new Date(savedTime + (BASELINE_COMPARE_WEEKS - 1) * 7 * DAY_MS).toISOString().slice(0, 10);
  return {
    savedAt: baseline.savedAt,
    week,
    dueOn,
    due: week >= BASELINE_COMPARE_WEEKS,
    rows,
    ai: { before: baseline.ai || [], now: current.ai || [] }
  };
}
