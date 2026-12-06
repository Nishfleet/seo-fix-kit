import { collapse } from "../../shared/ui-language.js";
import { readOverlay, readStatic } from "../routes/ui-translation.js";
import { workspaceSettings } from "./workspace-settings.js";

export const same = (text) => text;

export async function localizeEmail(build, dictionary, language = "en") {
  if (language === "en" || !dictionary || !Object.keys(dictionary).length) return build(same);
  let missing = false;
  const t = (text) => {
    const key = collapse(text);
    if (!key) return text;
    if (!Object.hasOwn(dictionary, key)) missing = true;
    return dictionary[key] || text;
  };
  const message = await build(t);
  return missing ? build(same) : { ...message, language };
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
