/** @type {Record<string, string>} */
const HTML_ESCAPES = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };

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

const curlyQuotes = (text = "") =>
  text
    .replace(/(\w)'(\w)/g, "$1\u2019$2")
    .replace(/(^|[\s(])'(?=\w)/g, "$1\u2018")
    .replace(/(\w[.,!?]?)'(?=\s|$|[.,;:!?)])/g, "$1\u2019")
    .replace(/(^|[\s(])"(?=\S)/g, "$1\u201c")
    .replace(/(\S)"/g, "$1\u201d");

export function curlyQuotesHtml(html = "") {
  let code = 0;
  return String(html ?? "")
    .split(/(<[^>]*>)/)
    .map((part) => {
      if (!part.startsWith("<")) return code ? part : curlyQuotes(part);
      if (/^<(code|pre)\b/i.test(part)) code += 1;
      else if (/^<\/(code|pre)>/i.test(part)) code = Math.max(0, code - 1);
      return part;
    })
    .join("");
}
