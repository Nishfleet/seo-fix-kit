import { collapse, isUiLanguage, lookupText } from "../../shared/ui-language.js";
import { cleanLocale } from "../../shared/client-locale.js";
import { readOverlay, readStatic } from "./ui-overlays.js";
import { workspaceSettings } from "./workspace-settings.js";
import { emailHelpLine } from "../../shared/email-layout-text.js";

/** @typedef {((text: string) => string) & { locale?: string }} Translator An email's translator; it carries the recipient's locale */

/** @typedef {Map<string, Promise<Record<string, string>>>} DictionaryCache Each language's dictionary, read once per batch */

/** @type {Translator} */
export const same = (text) => text;

/** @param {string} locale @returns {Translator} */
export function englishFor(locale = "") {
  const tag = cleanLocale(locale);
  /** @type {Translator} */
  const t = (text) => text;
  if (/^en\b/i.test(tag)) t.locale = tag;
  return t;
}

/** @param {{ locale?: string } | undefined} t */
export const emailLocale = (t) => t?.locale || "en-US";

/** @param {{ locale?: string } | undefined} t */
export const emailDateLocale = (t) => t?.locale || "en-GB";

/** @param {(t: ((text: string) => string) & { locale?: string }) => any} build
 * @param {Record<string, string> | null | undefined} dictionary
 * @param {string} [language]
 * @param {string} [locale] the workspace locale, used for dates and amounts when it matches the language
 */
export async function localizeEmail(build, dictionary, language = "en", locale = "") {
  const english = () => build(englishFor(locale));
  if (language === "en" || !dictionary || !Object.keys(dictionary).length) return english();
  let missing = false;
  /** @type {Translator} */
  const t = (text) => {
    const raw = String(text ?? "");
    const match = raw.match(/^(\s*)([\s\S]*?)(\s*)$/);
    const key = collapse(match?.[2] || "");
    if (!key) return text;
    const hit = lookupText(key, dictionary);
    if (!hit) {
      missing = true;
      return text;
    }
    return `${match?.[1] || ""}${hit}${match?.[3] || ""}`;
  };
  const tag = cleanLocale(locale);
  t.locale =
    tag && tag.split("-")[0].toLowerCase() === language.split("-")[0].toLowerCase()
      ? tag
      : cleanLocale(language) || language;
  const message = await build(t);
  const layoutText = { help: emailHelpLine(t) };
  return missing ? english() : { ...message, language, layoutText };
}

/** @param {Partial<Env>} env
 * @param {string} language
 * @param {DictionaryCache} [cache] one dictionary per language, shared across a batch
 * @returns {Promise<Record<string, string> | null | undefined>}
 */
export async function dictionaryFor(env, language, cache = new Map()) {
  if (!language || language === "en") return null;
  if (!cache.has(language)) {
    cache.set(
      language,
      Promise.all([readStatic(env, language), readOverlay(env, language)])
        .then(([base, overlay]) => ({ ...base, ...overlay }))
        .catch(() => ({}))
    );
  }
  return cache.get(language);
}

/** @param {any} env
 * @param {string} recipientEmail
 * @param {string} [ownerEmail]
 * @param {unknown} [fallback] used only when neither account has a saved language; never saved here
 */
export async function recipientLanguage(env, recipientEmail, ownerEmail = "", fallback = "") {
  const [own, workspace] = await Promise.all([
    workspaceSettings(env, recipientEmail),
    ownerEmail && ownerEmail !== recipientEmail ? workspaceSettings(env, ownerEmail) : null
  ]);
  return (
    own.language || workspace?.language || (typeof fallback === "string" && isUiLanguage(fallback) ? fallback : "en")
  );
}
