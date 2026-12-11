import { UI_LANGUAGE_NAMES_EN, isUiLanguage, missingStrings } from "../../shared/ui-language.js";
import UI_STRINGS from "../../shared/ui-strings.json" with { type: "json" };
import { runBounded } from "../lib/bounded.js";
import { json } from "../lib/http.js";
import { parseJson } from "../lib/text.js";
import { UI_AUDIENCE, translateBatch, translatorConfigured } from "./report-translation.js";

const BATCH_SIZE = 60;
const PER_RUN = 360;
const overlayKey = (language) => `ui-translations/${language}.json`;
export const AVAILABLE_KEY = "ui-translations/available.json";
export const READY_SHARE = 0.9;

export async function readOverlay(env, language) {
  const object = await env.REPORTS?.get(overlayKey(language));
  return object ? parseJson(await object.text(), {}) : {};
}

export async function readStatic(env, language) {
  if (!env.ASSETS) return {};
  const response = await env.ASSETS.fetch(new Request(`https://seofixkit.com/i18n/${language}.json`)).catch(() => null);
  return response?.ok ? await response.json().catch(() => ({})) : {};
}

export async function getUiTranslation(request, env) {
  const language = new URL(request.url).pathname.split("/").pop() || "";
  if (!isUiLanguage(language) || language === "en") return json({ error: "Pick a supported language." }, 400);
  const dictionary = await readOverlay(env, language);
  const response = json({ language, dictionary });
  response.headers.set("cache-control", "public, max-age=3600");
  return response;
}

export async function listUiLanguages(_request, env) {
  const object = await env.REPORTS?.get(AVAILABLE_KEY).catch(() => null);
  const saved = object ? parseJson(await object.text(), {}) : {};
  const languages = Array.isArray(saved?.languages)
    ? saved.languages.filter((code) => isUiLanguage(code) && code !== "en")
    : [];
  const response = json({ languages: ["en", ...languages] });
  response.headers.set("cache-control", "public, max-age=3600");
  return response;
}

function vendorFetch(input, init) {
  // eslint-disable-next-line no-restricted-globals -- the fixed Anthropic API host, never a user-supplied URL
  return fetch(input, init);
}

export const PAGE_STRINGS_KEY = "ui-translations/page-strings.json";

async function pageStringList(env) {
  const object = await env.REPORTS?.get(PAGE_STRINGS_KEY).catch(() => null);
  const list = object ? parseJson(await object.text(), []) : [];
  return Array.isArray(list) ? list.filter((item) => typeof item === "string") : [];
}

export async function translateMissingUiStrings(env, { fetcher = vendorFetch, strings = null } = {}) {
  if (!translatorConfigured(env) || !env.REPORTS) return { translated: 0 };
  strings ||= [...new Set([...UI_STRINGS, ...(await pageStringList(env))])];
  let translated = 0;
  const ready = [];
  const wanted = new Set(strings);
  const share = (dictionary) => strings.length && 1 - missingStrings(strings, dictionary).length / strings.length;
  for (const [language, name] of Object.entries(UI_LANGUAGE_NAMES_EN)) {
    const [base, overlay] = await Promise.all([readStatic(env, language), readOverlay(env, language)]);
    const kept = Object.fromEntries(Object.entries(overlay).filter(([source]) => wanted.has(source)));
    const missing = missingStrings(strings, { ...base, ...kept }, PER_RUN);
    if (!missing.length && Object.keys(kept).length === Object.keys(overlay).length) {
      if (share({ ...base, ...kept }) >= READY_SHARE) ready.push(language);
      continue;
    }
    const batches = [];
    for (let index = 0; index < missing.length; index += BATCH_SIZE)
      batches.push(missing.slice(index, index + BATCH_SIZE));
    const pairs = await runBounded(batches, 2, (batch) =>
      translateBatch(env, name, batch, fetcher, UI_AUDIENCE).catch(() => [])
    );
    const added = Object.fromEntries(pairs.flat());
    translated += Object.keys(added).length;
    await env.REPORTS.put(overlayKey(language), JSON.stringify({ ...kept, ...added }), {
      httpMetadata: { contentType: "application/json" }
    });
    if (share({ ...base, ...kept, ...added }) >= READY_SHARE) ready.push(language);
  }
  await env.REPORTS.put(AVAILABLE_KEY, JSON.stringify({ languages: ready, updated_at: new Date().toISOString() }), {
    httpMetadata: { contentType: "application/json" }
  });
  return { translated, ready };
}
