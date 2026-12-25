const Z = 1.96;

/** @param {unknown} part answers that count
 * @param {unknown} whole answers asked
 * @returns {{ low: number, high: number, rawLow: number, rawHigh: number } | null} the 95% Wilson score interval for
 *   part out of whole, in percent: low and high rounded for display, rawLow and rawHigh unrounded for comparing. Null
 *   when nothing was asked. AI answers vary from run to run, so a rate from a few answers is a range, not a point.
 */
export function wilsonRange(part, whole) {
  const n = Math.floor(Number(whole) || 0);
  if (n <= 0) return null;
  const k = Math.min(n, Math.max(0, Math.round(Number(part) || 0)));
  const p = k / n;
  const z2 = Z * Z;
  const centre = (p + z2 / (2 * n)) / (1 + z2 / n);
  const spread = (Z * Math.sqrt((p * (1 - p)) / n + z2 / (4 * n * n))) / (1 + z2 / n);
  const rawLow = k === 0 ? 0 : Math.max(0, (centre - spread) * 100);
  const rawHigh = k === n ? 100 : Math.min(100, (centre + spread) * 100);
  return { low: Math.round(rawLow), high: Math.round(rawHigh), rawLow, rawHigh };
}

/** @param {unknown} rate a stored percentage
 * @param {unknown} whole how many answers it was taken over
 * @returns {{ low: number, high: number } | null} its range for display (see wilsonRange)
 */
export function rateRange(rate, whole) {
  const range = wilsonRange(((Number(rate) || 0) * (Number(whole) || 0)) / 100, whole);
  return range ? { low: range.low, high: range.high } : null;
}

/** @param {number} before the earlier rate in percent
 * @param {unknown} beforeWhole answers behind it
 * @param {number} now the newer rate in percent
 * @param {unknown} nowWhole answers behind it
 * @returns {{ change: number, before: { low: number, high: number } | null, now: { low: number, high: number } | null,
 *   withinNoise: boolean }} the change in points, both ranges, and withinNoise when the two ranges overlap: the move
 *   is within normal run-to-run variation and should not be read as a real gain or loss
 */
export function rateChange(before, beforeWhole, now, nowWhole) {
  const a = wilsonRange(((Number(before) || 0) * (Number(beforeWhole) || 0)) / 100, beforeWhole);
  const b = wilsonRange(((Number(now) || 0) * (Number(nowWhole) || 0)) / 100, nowWhole);
  const withinNoise = !a || !b || (a.rawLow <= b.rawHigh && b.rawLow <= a.rawHigh);
  return {
    change: Math.round(((Number(now) || 0) - (Number(before) || 0)) * 10) / 10,
    before: a ? { low: a.low, high: a.high } : null,
    now: b ? { low: b.low, high: b.high } : null,
    withinNoise
  };
}

/** @param {{ low: number, high: number } | null | undefined} range a rate's range
 * @returns {string} like "38–55%", or "" without one
 */
export function rangeText(range) {
  return range ? `${range.low}–${range.high}%` : "";
}

/** @param {any} summary a stored AI visibility run summary, old or new
 * @returns {any} the same summary with a range beside every rate: mentionRange and citationRange overall and per
 *   engine (byProvider), shareRange on each share of voice row (out of all names counted), and recommendedRange and
 *   topPickRange on each recommendation row
 */
export function withRateRanges(summary) {
  if (!summary || typeof summary !== "object") return summary;
  const answers = Number(summary.answers) || 0;
  const voices = Array.isArray(summary.shareOfVoice) ? summary.shareOfVoice : [];
  const named = voices.reduce(
    (/** @type {number} */ sum, /** @type {Record<string, unknown> | null} */ row) =>
      sum + (Number(row?.mentions) || 0),
    0
  );
  return {
    ...summary,
    mentionRange: rateRange(summary.mentionRate, answers),
    citationRange: rateRange(summary.citationRate, answers),
    ...(summary.byProvider && typeof summary.byProvider === "object"
      ? {
          byProvider: Object.fromEntries(
            Object.entries(summary.byProvider).map(([engine, row]) => [
              engine,
              row && typeof row === "object"
                ? {
                    ...row,
                    mentionRange: rateRange(row.mentionRate, row.answers),
                    citationRange: rateRange(row.citationRate, row.answers)
                  }
                : row
            ])
          )
        }
      : {}),
    ...(Array.isArray(summary.shareOfVoice)
      ? {
          shareOfVoice: voices.map((/** @type {Record<string, unknown> | null} */ row) => ({
            ...row,
            shareRange: rateRange(row?.share, named)
          }))
        }
      : {}),
    ...(Array.isArray(summary.recommendation)
      ? {
          recommendation: summary.recommendation.map((/** @type {Record<string, unknown> | null} */ row) => ({
            ...row,
            recommendedRange: rateRange(row?.recommended, row?.answers),
            topPickRange: rateRange(row?.topPick, row?.answers)
          }))
        }
      : {})
  };
}
