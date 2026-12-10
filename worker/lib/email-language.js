import { collapse, translateText } from "../../shared/ui-language.js";
import { readOverlay, readStatic } from "../routes/ui-translation.js";
import { workspaceSettings } from "./workspace-settings.js";

export const same = (text) => text;

export async function localizeEmail(build, dictionary, language = "en", locale = "") {
  const english = Object.assign((text) => text, { locale: language === "en" && locale ? locale : "en-US" });
  if (language === "en" || !dictionary || !Object.keys(dictionary).length) return build(english);
  let missing = false;
  const t = (text) => {
    const key = collapse(text);
    if (!key) return text;
    const translated = translateText(text, dictionary);
    if (translated === text && !Object.hasOwn(dictionary, key) && /\p{L}/u.test(key)) missing = true;
    return translated;
  };
  t.locale = locale || language;
  const message = await build(t);
  return missing ? build(english) : { ...message, language };
}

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

export async function recipientLanguage(env, recipientEmail, ownerEmail) {
  const [own, workspace] = await Promise.all([
    workspaceSettings(env, recipientEmail),
    ownerEmail && ownerEmail !== recipientEmail ? workspaceSettings(env, ownerEmail) : null
  ]);
  return own.language || workspace?.language || "en";
}
