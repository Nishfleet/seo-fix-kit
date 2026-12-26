export const ALT_MAX_CHARS = 100;

const FILE_LIKE =
  /^(?:[\w.-]+\.(?:jpe?g|png|gif|webp|avif|svg|heic|bmp|tiff?)|(?:img|image|dsc|dscn|pxl|photo|screenshot|screen shot)[\s_-]*\d[\w\s-]*)$/i;

/** @param {string} value */
const decode = (value) =>
  String(value)
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&");

/** @param {unknown} value */
const fold = (value) =>
  String(value || "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();

/** @param {string} tag @returns {string | null} */
function altOf(tag) {
  const found = /\salt\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/i.exec(tag);
  if (!found) return null;
  return decode(found[1] ?? found[2] ?? found[3] ?? "")
    .replace(/\s+/g, " ")
    .trim();
}

/** @param {string} text @param {string} phrase */
function occurrences(text, phrase) {
  if (!phrase) return 0;
  let count = 0;
  for (let at = text.indexOf(phrase); at !== -1; at = text.indexOf(phrase, at + phrase.length)) count += 1;
  return count;
}

/** @param {string | null} alt @returns {alt is string} */
const hasAlt = (alt) => Boolean(alt);

/** @param {string} alt @param {string} keyword */
const looksStuffed = (alt, keyword) =>
  occurrences(fold(alt), fold(keyword)) >= 2 || alt.split(/\s*[,|;]\s*/).filter(Boolean).length >= 4;

/** @param {unknown} html @param {string} [keyword] */
export function draftAltChecks(html, keyword = "") {
  const tags = String(html || "").match(/<img\b[^>]*>/gi) || [];
  const alts = tags.map(altOf);
  const described = alts.filter(hasAlt);
  /** @type {Map<string, number>} */
  const seen = new Map();
  for (const alt of described) seen.set(fold(alt), (seen.get(fold(alt)) || 0) + 1);
  const missing = alts.filter((alt) => alt === null).length;
  const tooLong = described.filter((alt) => alt.length > ALT_MAX_CHARS);
  const fileNames = described.filter((alt) => FILE_LIKE.test(alt));
  const stuffed = described.filter((alt) => looksStuffed(alt, keyword));
  const duplicates = [...seen].filter(([, count]) => count > 1).map(([alt]) => alt);
  const term = fold(keyword);
  return {
    images: tags.length,
    decorative: alts.filter((alt) => alt === "").length,
    missing,
    tooLong: tooLong.slice(0, 5),
    fileNames: fileNames.slice(0, 5),
    stuffed: stuffed.slice(0, 5),
    duplicates: duplicates.slice(0, 5),
    keywordInAlt: term && described.length ? described.some((alt) => fold(alt).includes(term)) : null,
    ok: !missing && !tooLong.length && !fileNames.length && !stuffed.length && !duplicates.length
  };
}
