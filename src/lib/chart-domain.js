/** @param {number[]} values
 * @param {[number, number] | undefined} domain
 * @param {number} [minSpan] the smallest range the chart shows, centred on the data (never below 0 for data that
 * isn't), so a 4-point move doesn't fill the whole plot.
 * @returns {[number, number]}
 */
export function chartDomain(values, domain, minSpan = 0) {
  if (domain) return domain;
  const clean = values.filter((value) => Number.isFinite(value));
  if (!clean.length) return [0, 100];
  const min = Math.min(...clean);
  const max = Math.max(...clean);
  const pad = Math.max(2, (max - min) * 0.15);
  const low = Math.floor(min - pad);
  const high = Math.ceil(max + pad);
  if (high - low >= minSpan) return [low, high];
  const floor = min >= 0 ? 0 : -Infinity;
  const start = Math.max(floor, Math.floor((min + max) / 2 - minSpan / 2));
  return [start, start + minSpan];
}

/** @param {number} low
 * @param {number} high
 * @returns {{ domain: [number, number], ticks: number[] }}
 */
export function scaleDomain(low, high) {
  const span = Math.max(1, high - low);
  const step = [1, 2, 5, 10, 20, 25, 50].find((size) => span / size <= 4) || 50;
  const bottom = Math.floor(low / step) * step;
  const top = Math.max(bottom + step, Math.ceil(high / step) * step);
  const ticks = [];
  for (let tick = bottom; tick <= top; tick += step) ticks.push(tick);
  return { domain: [bottom, top], ticks };
}
