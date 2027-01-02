/** @type {Map<string, number>} */
const offsets = new Map();

/** @param {string} pathname the page being left
 * @description Notes how far it is scrolled. The router calls this as it leaves, while that page is still on screen: a
 *   scroll event arrives a frame behind, by when the address can already be the next page's. */
export function rememberOffset(pathname) {
  offsets.set(pathname, window.scrollY);
}

/** @param {string} pathname @returns {number} where the page was last left, or its top */
export const leftOffset = (pathname) => offsets.get(pathname) ?? 0;
