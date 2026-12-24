import { detectLanguage } from "./technical-rules.js";

/** @typedef {import("./audit/types").SnippetFacts} SnippetFacts */

export const PLACEHOLDER_VALUE = /^\[[^\]]+\]$/;
export const DESCRIPTION_PLACEHOLDER =
  "[Describe this page in 120 to 155 characters: what it offers and who it is for]";
export const TITLE_PLACEHOLDER = "[Name what this page offers in about 50 to 60 characters]";

const TITLE_MAX = 60;
const DESCRIPTION_MIN = 70;
const DESCRIPTION_MAX = 155;
const SEPARATOR = /\s+[|\-–—·•:]\s+/;
const TRACKING_PARAM =
  /^(utm_[a-z_]+|gclid|gbraid|wbraid|fbclid|msclkid|dclid|yclid|twclid|ttclid|li_fat_id|mc_cid|mc_eid|_ga|_gl|igshid|srsltid)$/i;

/** @param {unknown} value */
const clean = (value) =>
  String(value ?? "")
    .replace(/\s+/g, " ")
    .trim();

/** @param {unknown} value */
const escapeHtml = (value) =>
  String(value).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** @param {string} text
 * @param {number} max
 * @returns {string}
 */
function cutAtWord(text, max) {
  if (text.length <= max) return text;
  const cut = text.slice(0, max + 1);
  const space = cut.lastIndexOf(" ");
  return (space > max * 0.6 ? cut.slice(0, space) : text.slice(0, max)).replace(/[\s,;:|\-–—·•]+$/, "");
}

/** @param {unknown} title
 * @param {number} [max]
 * @returns {string}
 */
export function shortenTitle(title, max = TITLE_MAX) {
  const text = clean(title);
  if (text.length <= max) return text;
  const parts = text.split(SEPARATOR);
  const separators = text.match(new RegExp(SEPARATOR.source, "g")) || [];
  for (let count = parts.length - 1; count >= 1; count -= 1) {
    const joined = parts
      .slice(0, count)
      .reduce((out, part, index) => (index ? `${out}${separators[index - 1]}${part}` : part), "");
    if (joined.length <= max && joined.length >= 12) return joined;
  }
  return cutAtWord(text, max);
}

/** @param {SnippetFacts} [facts]
 * @returns {string}
 */
export function suggestTitle(facts = {}) {
  const brand = clean(facts.openGraph?.siteName);
  for (const source of [facts.h1s?.[0], facts.openGraph?.title]) {
    const text = clean(source);
    if (text.length < 12) continue;
    const branded = brand && !text.toLowerCase().includes(brand.toLowerCase()) ? `${text} | ${brand}` : text;
    return shortenTitle(branded.length <= TITLE_MAX ? branded : text);
  }
  return "";
}

/** @param {unknown} value */
const squash = (value) =>
  clean(value)
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, "");

/** @param {unknown} title */
const titleParts = (title) => clean(title).split(SEPARATOR).map(clean).filter(Boolean);

/** @param {string} url
 * @returns {string}
 */
function pathOf(url) {
  try {
    return new URL(url).pathname;
  } catch {
    return "";
  }
}

const LOCALE_SEGMENT = /^[a-z]{2}(?:[-_](?:[a-z]{2}|\d{3}|hans|hant|latn|cyrl))?$/i;
const ACRONYMS = /** @type {Record<string, string>} */ ({
  seo: "SEO",
  ai: "AI",
  api: "API",
  apis: "APIs",
  faq: "FAQ",
  faqs: "FAQs",
  uk: "UK",
  usa: "USA",
  eu: "EU"
});

/** @param {string} text @returns {string} the words with known acronyms in capitals; "us" only where it names the country (first word, or after "the"), so /about-us stays "About us" */
function withAcronyms(text) {
  const words = text.split(" ");
  return words
    .map((word, index) => {
      const lower = word.toLowerCase();
      if (lower === "us") return index === 0 || words[index - 1].toLowerCase() === "the" ? "US" : word;
      return ACRONYMS[lower] || word;
    })
    .join(" ");
}

/** @param {string} url @returns {string} a heading from the last path segment that is not a locale (such as en-gb), with known acronyms in capitals: "Pricing" for /en-gb/pricing, "SEO audit" for /services/seo-audit, or "" when the segment is an id or there is none */
export function pathHeading(url) {
  const segments = pathOf(url).split("/").filter(Boolean);
  const segment = [...segments].reverse().find((part) => !LOCALE_SEGMENT.test(part)) || "";
  let text;
  try {
    text = decodeURIComponent(segment);
  } catch {
    text = segment;
  }
  text = clean(text.replace(/\.[a-z0-9]{2,5}$/i, "").replace(/[-_+]+/g, " "));
  if (text.length < 3 || /^[\d\s]+$/.test(text) || /^[0-9a-f]{8,}$/i.test(text.replace(/\s/g, ""))) return "";
  const cased = withAcronyms(text);
  return cased[0].toUpperCase() + cased.slice(1);
}

/** @param {string} url @param {SnippetFacts} facts @param {{ brand?: string, homeTitle?: string, sharedTitle?: boolean }} context @returns {(part: string) => boolean} whether a title segment names the site rather than the page */
function brandTest(url, facts, context) {
  const names = new Set(
    [facts.openGraph?.siteName, facts.siteName, context.brand].map(squash).filter((name) => name.length >= 2)
  );
  const title = clean(facts.title);
  const home = clean(context.homeTitle);
  if (home && home !== title) {
    const shared = new Set(titleParts(home).map(squash));
    for (const part of titleParts(title)) if (shared.has(squash(part))) names.add(squash(part));
  }
  let host;
  try {
    host = hostLabels(url).replace(/[^a-z0-9]/g, "");
  } catch {
    host = "";
  }
  return (part) => {
    const key = squash(part);
    if (!key) return true;
    if (names.has(key)) return true;
    if (host.length < 3) return false;
    return key === host || key.startsWith(host) || (key.length >= 4 && host.startsWith(key));
  };
}

/** @param {SnippetFacts} [facts] the page's facts: its title and, when known, its og:site_name @param {{ url?: string, brand?: string, homeTitle?: string, sharedTitle?: boolean }} [context] the page address, the site name, the home page title and whether another page has the same title @returns {string} the part of the title that names this page's topic, the path as a fallback, or "" when neither says what the page is for */
export function suggestHeading(facts = {}, context = {}) {
  const url = context.url || facts.url || "";
  const isHome = pathOf(url) === "/";
  if (context.sharedTitle && !isHome) return pathHeading(url);
  const isBrand = brandTest(url, facts, context);
  const topic = titleParts(facts.title).find((part) => part.length >= 3 && !isBrand(part));
  if (topic) return topic;
  return isHome ? "" : pathHeading(url);
}

/** @param {string} heading @param {SnippetFacts} [facts] @param {{ url?: string, brand?: string, homeTitle?: string }} [context] @returns {boolean} whether an H1 text only repeats the site name */
export function isBrandHeading(heading, facts = {}, context = {}) {
  return brandTest(context.url || facts.url || "", facts, context)(heading);
}

/** @param {SnippetFacts} [facts] @param {{ url?: string, brand?: string, homeTitle?: string, sharedTitle?: boolean }} [context] */
export function headingSnippet(facts = {}, context = {}) {
  return `<h1>${escapeHtml(suggestHeading(facts, context) || "[Name the topic of this page]")}</h1>`;
}

/** @param {unknown} text
 * @returns {string}
 */
function fitDescription(text) {
  const cleaned = clean(text);
  if (cleaned.length <= DESCRIPTION_MAX) return cleaned;
  const sentences = cleaned.match(/[^.!?]+[.!?]+(?=\s|$)/g) || [];
  let fitted = "";
  for (const sentence of sentences) {
    const next = `${fitted} ${sentence.trim()}`.trim();
    if (next.length > DESCRIPTION_MAX) break;
    fitted = next;
  }
  if (fitted.length >= DESCRIPTION_MIN) return fitted;
  return `${cutAtWord(cleaned, DESCRIPTION_MAX - 1)}…`;
}

/** @param {SnippetFacts} [facts]
 * @returns {string}
 */
export function suggestDescription(facts = {}) {
  for (const source of [facts.leadText, facts.bodySample, facts.openGraph?.description]) {
    const fitted = fitDescription(source);
    if (fitted.length >= DESCRIPTION_MIN && clean(fitted) !== clean(facts.description)) return fitted;
  }
  return "";
}

/** @param {SnippetFacts} [facts] */
export function descriptionSnippet(facts = {}) {
  return `<meta name="description" content="${escapeHtml(suggestDescription(facts) || DESCRIPTION_PLACEHOLDER)}" />`;
}

/** @param {SnippetFacts} [facts] */
export function titleSnippet(facts = {}) {
  return `<title>${escapeHtml(suggestTitle(facts) || TITLE_PLACEHOLDER)}</title>`;
}

/** @param {SnippetFacts} [facts] */
export function langSnippet(facts = {}) {
  const lang = detectLanguage(
    [facts.title, facts.h1s?.join(" "), facts.leadText, facts.bodySample].filter(Boolean).join(" ")
  );
  return lang ? `<html lang="${lang}">` : '<html lang="[language code, such as en or de]">';
}

/** @param {unknown} value
 * @returns {string}
 */
export function canonicalUrl(value) {
  try {
    const url = new URL(String(value));
    url.hash = "";
    for (const name of [...url.searchParams.keys()]) if (TRACKING_PARAM.test(name)) url.searchParams.delete(name);
    return url.href;
  } catch {
    return String(value || "");
  }
}

/** @param {unknown} value */
export function canonicalSnippet(value) {
  return `<link rel="canonical" href="${escapeHtml(canonicalUrl(value))}" />`;
}

/** @param {string} url
 * @returns {string}
 */
function hostLabels(url) {
  return new URL(url).hostname
    .replace(/^www\./, "")
    .split(".")
    .slice(0, -1)
    .join(" ")
    .toLowerCase();
}

/** @param {string} url
 * @param {SnippetFacts} [facts]
 * @returns {string}
 */
export function siteName(url, facts = {}) {
  const declared = clean(facts.openGraph?.siteName || facts.siteName);
  if (declared) return declared;
  const parts = clean(facts.title).split(SEPARATOR).filter(Boolean);
  if (parts.length > 1) {
    const host = hostLabels(url).replace(/[^a-z0-9]/g, "");
    const byHost = parts.find(
      (part) =>
        host &&
        part
          .toLowerCase()
          .replace(/[^a-z0-9]/g, "")
          .includes(host)
    );
    if (byHost) return byHost;
    const byHostWord = parts.find((part) =>
      part
        .toLowerCase()
        .split(/[^a-z0-9]+/)
        .some((word) => word.length > 3 && host.includes(word))
    );
    if (byHostWord) return byHostWord;
    return [...parts].sort((a, b) => a.length - b.length)[0];
  }
  if (parts.length === 1) return parts[0];
  return new URL(url).hostname.replace(/^www\./, "");
}

/** @param {string} url
 * @param {SnippetFacts} [facts]
 */
export function buildSchemaSnippet(url, facts = {}) {
  const page = new URL(url);
  const home = `${page.origin}/`;
  const description = clean(facts.description) || suggestDescription(facts);
  const isHome = page.pathname === "/" || page.pathname === "";
  /** @type {Record<string, unknown>} */
  const data = isHome
    ? { "@context": "https://schema.org", "@type": "WebSite", name: siteName(url, facts), url: home }
    : {
        "@context": "https://schema.org",
        "@type": "WebPage",
        name: clean(facts.title) || suggestHeading(facts) || page.pathname,
        url: canonicalUrl(url),
        isPartOf: { "@type": "WebSite", url: home }
      };
  if (description) data.description = description;
  const json = JSON.stringify(data, null, 2).replace(/</g, "\\u003c");
  return `<script type="application/ld+json">\n${json}\n</script>`;
}
