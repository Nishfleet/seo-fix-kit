export const BAND_STATES = /** @type {const} */ (["critical", "warning", "notice", "fixed", "fine"]);
const RANK = { critical: 0, warning: 1, notice: 2, fixed: 3, fine: 4 };

/** @param {number} largest
 * @param {number} [maxSquares]
 */
export function pagesPerSquare(largest, maxSquares = 240) {
  return Math.max(1, Math.ceil(Math.max(0, largest) / maxSquares));
}

export const SITE_SQUARES = 160;

/** @param {number} pages the site's page count; one site is drawn at the same scale on every screen */
export function sitePagesPerSquare(pages) {
  return pagesPerSquare(pages, SITE_SQUARES);
}

/** @type {number} the full page map (the site page's and the report's Pages tab) draws every page as its own square */
export const PAGE_MAP_PER_SQUARE = 1;

/** @type {number} a page map square's side plus the gap after it, in px (9 px squares, 3 px apart) */
export const PAGE_MAP_PITCH = 12;
const PAGE_MAP_GAP = 3;

/** @param {number} width the px width a section's squares wrap in @returns {number} squares in each row */
export function pageMapColumns(width) {
  return Math.max(1, Math.floor((Math.max(0, width) + PAGE_MAP_GAP) / PAGE_MAP_PITCH));
}

/** @param {number} pages one section's page count @param {number} width the px width its squares wrap in
 * @returns {number} the px height those squares take, so a stand-in for the map can take the map's size before it
 * draws */
export function pageMapHeight(pages, width) {
  const rows = Math.ceil(Math.max(0, pages) / pageMapColumns(width));
  return rows ? rows * PAGE_MAP_PITCH - PAGE_MAP_GAP : 0;
}

/** @param {number} per pages in each square @returns {string} the key's scale line, the same words on every screen */
export function perSquareLabel(per) {
  return per === 1 ? "1 page a square" : `${per} pages a square`;
}

/** @param {Array<"critical" | "warning" | "notice" | "fixed" | "fine">} pageStates
 * @param {number} per
 * @returns {Array<{ state: "critical" | "warning" | "notice" | "fixed" | "fine", pages: number }>}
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

/** @param {{ pages: number, critical?: number, warning?: number, notice?: number, fixed?: number }} counts
 * @param {number} per
 */
export function bandFromCounts(counts, per) {
  const total = Math.max(0, Math.floor(counts.pages || 0));
  const critical = Math.min(total, Math.max(0, counts.critical || 0));
  const warning = Math.min(total - critical, Math.max(0, counts.warning || 0));
  const notice = Math.min(total - critical - warning, Math.max(0, counts.notice || 0));
  const fixed = Math.min(total - critical - warning - notice, Math.max(0, counts.fixed || 0));
  /** @type {Array<"critical" | "warning" | "notice" | "fixed" | "fine">} */
  const states = [
    ...Array(critical).fill("critical"),
    ...Array(warning).fill("warning"),
    ...Array(notice).fill("notice"),
    ...Array(fixed).fill("fixed"),
    ...Array(total - critical - warning - notice - fixed).fill("fine")
  ];
  return bandFromPages(states, per);
}

/** @param {Array<{ state: string, pages: number }>} cells */
export function bandSummary(cells) {
  const pages = { critical: 0, warning: 0, notice: 0, fixed: 0, fine: 0 };
  for (const cell of cells) pages[/** @type {keyof typeof pages} */ (cell.state)] += cell.pages;
  return pages;
}
