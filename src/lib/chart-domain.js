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
