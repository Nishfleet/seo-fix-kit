/** @type {Record<string, string>} */
const HTML_ESCAPES = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;"
};

/** @param {unknown} value
 * @returns {string}
 */
export function escapeHtml(value) {
  if (value === null || value === undefined || value === false) return "";
  return String(value).replace(/[&<>"']/g, (character) => HTML_ESCAPES[character]);
}

/** @param {unknown} html
 * @param {string[]} [tags]
 * @param {string} [replacement]
 * @returns {string}
 */
export function stripRawTextBlocks(html, tags = ["script", "style", "noscript"], replacement = "") {
  const names = tags.join("|");
  const block = new RegExp(`<(${names})(?=[\\s/>])[\\s\\S]*?(?:<\\/\\1\\b[^>]*>|$)`, "gi");
  return String(html ?? "").replace(block, replacement);
}
