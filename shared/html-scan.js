export const lowerAscii = (text) => text.replace(/[A-Z]+/g, (run) => run.toLowerCase());

export const openTagPattern = (...names) => new RegExp(`<(${names.join("|")})\\b`, "g");

export function nextOpenTag(pattern, lower, from = 0) {
  pattern.lastIndex = from;
  const match = pattern.exec(lower);
  return match ? { at: match.index, name: match[1] } : null;
}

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
