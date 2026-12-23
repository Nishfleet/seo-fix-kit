/** @param {number[]} values
 * @param {[number, number] | undefined} domain
 * @returns {[number, number]}
 */
export function chartDomain(values, domain) {
  if (domain) return domain;
  const clean = values.filter((value) => Number.isFinite(value));
  if (!clean.length) return [0, 100];
  const min = Math.min(...clean);
  const max = Math.max(...clean);
  const pad = Math.max(2, (max - min) * 0.15);
  return [Math.floor(min - pad), Math.ceil(max + pad)];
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
