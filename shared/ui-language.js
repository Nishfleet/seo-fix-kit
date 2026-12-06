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

const LETTER = /\p{L}/u;
const TOKEN = /^[\w./:#?=&%@+-]+$/;

export function collapse(value) {
  return String(value ?? "")
    .replace(/\s+/g, " ")
    .trim();
}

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

export function isUiLanguage(code) {
  return Object.hasOwn(UI_LANGUAGES, String(code || ""));
}

export function pickUiLanguage(stored, browserLanguages = []) {
  if (isUiLanguage(stored)) return stored;
  for (const tag of browserLanguages || []) {
    const code = String(tag || "")
      .toLowerCase()
      .split("-")[0];
    if (isUiLanguage(code)) return code;
  }
  return "en";
}

export function translateText(value, dictionary) {
  const raw = String(value ?? "");
  if (!dictionary) return raw;
  const match = raw.match(/^(\s*)([\s\S]*?)(\s*)$/);
  const key = collapse(match[2]);
  const hit = key && dictionary[key];
  return hit ? `${match[1]}${hit}${match[3]}` : raw;
}

export function missingStrings(strings, dictionary, limit = Infinity) {
  const out = [];
  for (const text of strings) {
    if (out.length >= limit) break;
    if (!dictionary || !Object.hasOwn(dictionary, text)) out.push(text);
  }
  return out;
}
