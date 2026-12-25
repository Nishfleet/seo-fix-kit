export const SLO_PERIOD_DAYS = 28;

export const SLOS = Object.freeze([
  Object.freeze({
    key: "check",
    name: "Free page check succeeds",
    target: 0.995,
    source: "the synthetic public-check probe every 15 minutes"
  }),
  Object.freeze({
    key: "audits",
    name: "Audits finish within 30 minutes",
    target: 0.99,
    source: "audit_jobs reaching completed or failed within 30 minutes of being queued"
  }),
  Object.freeze({
    key: "unlock",
    name: "Dodo webhook unlocks within 5 minutes",
    target: 0.999,
    source: "dodo_webhook_events processed or ignored within 5 minutes of first receipt"
  })
]);

const HOUR_MS = 3_600_000;

export const BURN_WINDOWS = Object.freeze([
  Object.freeze({ key: "fast", longMs: HOUR_MS, shortMs: HOUR_MS / 4, threshold: 14.4 }),
  Object.freeze({ key: "slow", longMs: 6 * HOUR_MS, shortMs: HOUR_MS, threshold: 6 })
]);

export const MIN_BAD_EVENTS = 2;

/** @typedef {{ good?: unknown, total?: unknown }} SloCounts */
/** @typedef {{ name: string, target: number }} SloTarget */

/** @param {SloCounts | undefined} counts @param {number} target @returns {number} */
export function burnRate({ good = 0, total = 0 } = {}, target) {
  const all = Math.max(0, Number(total) || 0);
  if (!all) return 0;
  const bad = Math.min(all, Math.max(0, all - (Number(good) || 0)));
  return bad / all / (1 - target);
}

/** @param {SloCounts | undefined} counts @param {number} target @returns {number} */
export function budgetRemaining({ good = 0, total = 0 } = {}, target) {
  return 1 - burnRate({ good, total }, target);
}

/** @param {SloCounts} [counts] @returns {number | null} */
export function sliRatio({ good = 0, total = 0 } = {}) {
  const all = Number(total) || 0;
  return all ? Math.min(1, Math.max(0, (Number(good) || 0) / all)) : null;
}

/** @param {SloTarget} slo
 * @param {Record<string, { long?: SloCounts, short?: SloCounts } | undefined> | null | undefined} counts
 */
export function burningWindow(slo, counts) {
  for (const window of BURN_WINDOWS) {
    const long = counts?.[window.key]?.long;
    const short = counts?.[window.key]?.short;
    if (!long || !short) continue;
    const bad = Math.max(0, (Number(long.total) || 0) - (Number(long.good) || 0));
    if (bad < MIN_BAD_EVENTS) continue;
    const longRate = burnRate(long, slo.target);
    const shortRate = burnRate(short, slo.target);
    if (longRate >= window.threshold && shortRate >= window.threshold) {
      return { window: window.key, longRate, shortRate, bad, total: Number(long.total) || 0 };
    }
  }
  return null;
}

/** @param {number} value @param {number} [digits] @param {(value: number) => number} [round] */
const percent = (value, digits = 2, round = Math.floor) =>
  `${(round(value * 10 ** (digits + 2)) / 10 ** digits).toFixed(digits)}%`;
/** @param {SloTarget} slo */
const targetText = (slo) => percent(slo.target, 1, Math.round);

/** @param {SloTarget} slo @param {SloCounts | null | undefined} period @returns {string} */
export function sloSummaryLine(slo, period) {
  const ratio = sliRatio(period || {});
  if (ratio === null) return `${slo.name}: no data in ${SLO_PERIOD_DAYS} days (target ${targetText(slo)}).`;
  const remaining = budgetRemaining(/** @type {SloCounts} */ (period), slo.target);
  return `${slo.name}: ${percent(ratio)} over ${SLO_PERIOD_DAYS} days (target ${targetText(slo)}), ${
    remaining <= 0 ? "error budget spent" : `${percent(remaining, 0)} of error budget left`
  }.`;
}

/** @param {SloTarget} slo @param {{ window: string, bad: number, total: number, longRate: number }} burn @returns {string} */
export function burnAlertLine(slo, burn) {
  const hours = burn.window === "fast" ? "1 hour" : "6 hours";
  return `SLO burn: ${slo.name}. ${burn.bad} of ${burn.total} missed in the last ${hours} (burn rate ${Math.round(burn.longRate)}x, target ${targetText(slo)}).`;
}
