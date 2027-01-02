/** @description The fewest pages a report needs for "Pages by section" to be drawn. The drawn map and its loading
 * shape both read it. */
export const BAND_MIN_PAGES = 10;

const UNCOUNTED_SQUARES = [60, 36, 28, 20, 10, 6];

/** @param {{ mapSquares?: number[], areas?: number, pages?: number }} known what is known of a report before it
 *   arrives: the squares in each section row and the problem areas, counted when it was saved or drawn, and how many
 *   pages it checked
 * @returns {{ squares: number[], areas: number }} the map rows and "Where the problems are" lines its loading shape
 *   draws; a report nothing is known of draws no map, as a free check of a few pages does */
export function foreseenReport({ mapSquares, areas, pages = 0 }) {
  const mapped = pages >= BAND_MIN_PAGES;
  return {
    squares: mapSquares ?? (mapped ? UNCOUNTED_SQUARES : []),
    areas: areas ?? (mapped ? 5 : 3)
  };
}
