export const POOL_MIN_SITES = 3;
export const POOL_MIN_IMPRESSIONS = 20;

/** @template {{ monthly?: number | null, cpc?: number | null }} T
 * @param {T} row */
export function withClickValue(row) {
  return {
    ...row,
    clickValue:
      row.monthly !== null && row.cpc !== null
        ? Math.round(
            /** @type {number} @description checked against null above */ (row.monthly) *
              /** @type {number} @description checked against null above */ (row.cpc)
          )
        : null
  };
}

/** @param {string} keyword
 * @param {{ impressions?: unknown }} [row] */
export function poolableTerm(keyword, row = {}) {
  const words = keyword.split(" ");
  return (
    keyword.length >= 3 &&
    keyword.length <= 80 &&
    words.length <= 8 &&
    !/[@/\\]|https?:|www\.|\d{4,}/.test(keyword) &&
    Number(row.impressions) >= POOL_MIN_IMPRESSIONS
  );
}
