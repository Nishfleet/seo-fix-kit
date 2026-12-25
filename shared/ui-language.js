import { REPORT_LANGUAGES } from "./report-language.js";

export const UI_LANGUAGES = Object.freeze({ en: "English", ...REPORT_LANGUAGES });
export const UI_LANGUAGE_NAMES_EN = Object.freeze({
  es: "Spanish",
  de: "German",
  fr: "French",
  pt: "Portuguese",
  it: "Italian",
  nl: "Dutch",
  ja: "Japanese",
  hi: "Hindi",
  pl: "Polish",
  sv: "Swedish",
  tr: "Turkish",
  id: "Indonesian",
  ko: "Korean",
  zh: "Simplified Chinese",
  ar: "Arabic",
  he: "Hebrew",
  fa: "Persian",
  ur: "Urdu"
});

/** @typedef {{ regex: RegExp, slots: number[], target: string, longest: string, weight: number }} CompiledPattern */

const LETTER = /\p{L}/u;
const TOKEN = /^[\w./:#?=&%@+-]+$/;

/** @param {unknown} value */
export function collapse(value) {
  return String(value ?? "")
    .replace(/\s+/g, " ")
    .trim();
}

/** @param {unknown} value */
export function uiStringOf(value) {
  const text = collapse(value);
  if (text.length < 2 || text.length > 600 || !LETTER.test(text)) return "";
  if (/^(https?:|mailto:|\/|#|\.|data:)/.test(text)) return "";
  if (/^[MmLlHhVvCcSsQqTtAaZz0-9.,\s-]+$/.test(text)) return "";
  if (!text.includes(" ")) {
    if (!/^\p{Lu}[\p{Ll}'’]+[.!?:]?$/u.test(text)) return "";
  } else if (TOKEN.test(text.replace(/ /g, "")) && !/\p{Lu}|[.!?]/u.test(text) && /[-_]/.test(text)) {
    return "";
  }
  if (/[{}<>;]|=>|\$\{/.test(text)) return "";
  if (/^(\(?(min|max|prefers)-|curl |-H |-store )/.test(text) || /^[A-Z]{3}( [A-Z]{3})+$/.test(text)) return "";
  return text;
}

/** @param {unknown} code */
export function isUiLanguage(code) {
  return Object.hasOwn(UI_LANGUAGES, String(code || ""));
}

/** @param {string | null | undefined} stored @param {unknown[] | null} [browserLanguages] */
export function pickUiLanguage(stored, browserLanguages = []) {
  if (stored && isUiLanguage(stored)) return stored;
  for (const tag of browserLanguages || []) {
    const code = String(tag || "")
      .toLowerCase()
      .split("-")[0];
    if (isUiLanguage(code)) return code;
  }
  return "en";
}

const SLOT = /\{(\d)\}/g;
/** @type {WeakMap<object, CompiledPattern[]>} */
const patternCache = new WeakMap();

/** @param {readonly string[]} quasis a template literal's fixed parts */
export function uiPatternOf(quasis) {
  if (quasis.length < 2) return "";
  const pattern = collapse(quasis.map((part, index) => (index ? `{${index - 1}}${part}` : part)).join(""));
  const literal = collapse(quasis.join(" "));
  if (!/\p{L}{3,}/u.test(literal)) return "";
  if (!uiStringOf(pattern.replace(SLOT, "Name"))) return "";
  return pattern;
}

/** @param {Record<string, unknown>} dictionary */
function compiledPatterns(dictionary) {
  let list = patternCache.get(dictionary);
  if (list) return list;
  list = [];
  for (const [source, target] of Object.entries(dictionary)) {
    if (!source.includes("{0}") || typeof target !== "string") continue;
    const pieces = source.split(SLOT);
    const literals = pieces.filter((_, index) => index % 2 === 0);
    const slots = pieces.filter((_, index) => index % 2 === 1).map(Number);
    const body = literals.map((part) => part.replace(/[.*+?^$()|[\]\\{}]/g, "\\$&")).join("([\\s\\S]+?)");
    const longest = literals.reduce((best, part) => (part.length > best.length ? part : best), "");
    list.push({ regex: new RegExp(`^${body}$`), slots, target, longest, weight: literals.join("").length });
  }
  list.sort((a, b) => b.weight - a.weight);
  patternCache.set(dictionary, list);
  return list;
}

/** @param {string} key @param {Record<string, string>} dictionary */
function translatePattern(key, dictionary) {
  for (const { regex, slots, target, longest } of compiledPatterns(dictionary)) {
    if (!key.includes(longest)) continue;
    const found = key.match(regex);
    if (!found) continue;
    /** @type {string[]} */
    const values = [];
    slots.forEach((slot, index) => {
      const value = found[index + 1];
      values[slot] = dictionary[collapse(value)] || value;
    });
    return target.replace(SLOT, (whole, slot) => values[Number(slot)] ?? whole);
  }
  return "";
}

/** @param {string} key
 * @param {Record<string, string> | null | undefined} dictionary
 */
export function lookupText(key, dictionary) {
  if (!key || !dictionary) return "";
  const exact = Object.hasOwn(dictionary, key) ? dictionary[key] : "";
  if (exact && typeof exact === "string") return exact;
  return (/\p{L}/u.test(key) && translatePattern(key, dictionary)) || "";
}

/** @param {unknown} value
 * @param {Record<string, string> | null | undefined} dictionary
 * @returns {string} the text translated; its edge-whitespace pattern matches every string, so the match is never null
 */
export function translateText(value, dictionary) {
  const raw = String(value ?? "");
  if (!dictionary) return raw;
  const match = /** @type {RegExpMatchArray} */ (raw.match(/^(\s*)([\s\S]*?)(\s*)$/));
  const hit = lookupText(collapse(match[2]), dictionary);
  return hit ? `${match[1]}${hit}${match[3]}` : raw;
}

/** @param {string} text */
const slotsOf = (text) => (text.match(SLOT) || []).sort().join();

/** @param {unknown} text @param {Record<string, string> | null | undefined} dictionary */
export function sentenceParts(text, dictionary) {
  const source = collapse(text);
  const target = dictionary && Object.hasOwn(dictionary, source) ? dictionary[source] : "";
  const usable =
    typeof target === "string" &&
    collapse(target) &&
    !/[{}]/.test(target.replace(SLOT, "")) &&
    slotsOf(target) === slotsOf(source);
  return (usable ? target : source).split(SLOT);
}

/** @param {Iterable<string>} strings @param {Record<string, string> | null | undefined} dictionary @param {number} [limit] */
export function missingStrings(strings, dictionary, limit = Infinity) {
  /** @type {string[]} */
  const out = [];
  for (const text of strings) {
    if (out.length >= limit) break;
    if (!dictionary || !Object.hasOwn(dictionary, text)) out.push(text);
  }
  return out;
}
