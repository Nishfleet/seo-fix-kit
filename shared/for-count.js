/** @param {unknown} count @param {string} one @param {string} many @returns {string} the wording for a count of exactly one, otherwise the other */
export function forCount(count, one, many) {
  return Number(count) === 1 ? one : many;
}
