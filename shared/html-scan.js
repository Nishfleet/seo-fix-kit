/** @description Lowercases only A to Z, so offsets into the result match the original string.
 * @param {string} text
 */
export const lowerAscii = (text) => text.replace(/[A-Z]+/g, (run) => run.toLowerCase());

/** @description A global pattern for the opening tag of any of these elements, capturing the name.
 * @param {...string} names
 */
export const openTagPattern = (...names) => new RegExp(`<(${names.join("|")})\\b`, "g");

/** @description The next opening tag the pattern finds in lowercased HTML from an offset, or null.
 * @param {RegExp} pattern
 * @param {string} lower
 * @param {number} [from]
 * @returns {{ at: number; name: string } | null}
 */
export function nextOpenTag(pattern, lower, from = 0) {
  pattern.lastIndex = from;
  const match = pattern.exec(lower);
  return match ? { at: match.index, name: match[1] } : null;
}

/** @description Replaces every tag with a space, leaving the text between them.
 * @param {string} html
 */
export function stripTags(html) {
  let out = "";
  let from = 0;
  let at = html.indexOf("<");
  while (at !== -1) {
    const end = html.indexOf(">", at + 1);
    if (end === -1) break;
    if (end > at + 1) {
      out += `${html.slice(from, at)} `;
      from = end + 1;
    }
    at = html.indexOf("<", end > at + 1 ? from : at + 1);
  }
  return out + html.slice(from);
}
