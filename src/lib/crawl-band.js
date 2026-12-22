export const BAND_STATES = /** @type {const} */ (["critical", "warning", "fixed", "fine"]);
const RANK = { critical: 0, warning: 1, fixed: 2, fine: 3 };

/** @param {number} largest
 * @param {number} [maxSquares]
 */
export function pagesPerSquare(largest, maxSquares = 240) {
  return Math.max(1, Math.ceil(Math.max(0, largest) / maxSquares));
}

/** @param {Array<"critical" | "warning" | "fixed" | "fine">} pageStates
 * @param {number} per
 * @returns {Array<{ state: "critical" | "warning" | "fixed" | "fine", pages: number }>}
 */
export function bandFromPages(pageStates, per) {
  const step = Math.max(1, Math.floor(per));
  const cells = [];
  for (let start = 0; start < pageStates.length; start += step) {
    const group = pageStates.slice(start, start + step);
    const state = group.reduce((worst, next) => (RANK[next] < RANK[worst] ? next : worst), "fine");
    cells.push({ state, pages: group.length });
  }
  return cells;
}

/** @param {{ pages: number, critical?: number, warning?: number, fixed?: number }} counts
 * @param {number} per
 */
export function bandFromCounts(counts, per) {
  const total = Math.max(0, Math.floor(counts.pages || 0));
  const critical = Math.min(total, Math.max(0, counts.critical || 0));
  const warning = Math.min(total - critical, Math.max(0, counts.warning || 0));
  const fixed = Math.min(total - critical - warning, Math.max(0, counts.fixed || 0));
  /** @type {Array<"critical" | "warning" | "fixed" | "fine">} */
  const states = [
    ...Array(critical).fill("critical"),
    ...Array(warning).fill("warning"),
    ...Array(fixed).fill("fixed"),
    ...Array(total - critical - warning - fixed).fill("fine")
  ];
  return bandFromPages(states, per);
}

/** @param {Array<{ state: string, pages: number }>} cells */
export function bandSummary(cells) {
  const pages = { critical: 0, warning: 0, fixed: 0, fine: 0 };
  for (const cell of cells) pages[/** @type {keyof typeof pages} */ (cell.state)] += cell.pages;
  return pages;
}
