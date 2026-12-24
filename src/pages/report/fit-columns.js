/** @typedef {{ key: string, width: string, always?: boolean }} FitColumn */

export const DROP_ORDER = ["words", "schema", "load", "broken", "links", "inlinks", "linkScore", "h1", "indexable"];

/** @param {string} width a grid track such as "64px" or "minmax(160px, 1.4fr)"
 * @returns {number} the narrowest the track can be, in pixels
 */
export function trackMin(width) {
  const match = /(\d+(?:\.\d+)?)px/.exec(width);
  return match ? Number(match[1]) : 0;
}

/** @template {FitColumn} T
 * @param {T[]} columns the columns the reader picked, in order
 * @param {number} room the width the row's tracks may use, in pixels; 0 or less means unknown, so nothing is dropped
 * @param {number} gap the gap between tracks, in pixels
 * @returns {{ shown: T[], hidden: T[] }} the columns that fit, dropping the least useful first, and the ones left out
 */
export function fitColumns(columns, room, gap) {
  if (!(room > 0)) return { shown: columns, hidden: [] };
  const need = (list) => list.reduce((sum, column) => sum + trackMin(column.width), 0) + gap * (list.length - 1);
  let shown = columns;
  const hidden = [];
  for (const key of DROP_ORDER) {
    if (need(shown) <= room) break;
    const column = shown.find((item) => item.key === key && !item.always);
    if (!column) continue;
    shown = shown.filter((item) => item !== column);
    hidden.push(column);
  }
  return { shown, hidden: columns.filter((column) => hidden.includes(column)) };
}
