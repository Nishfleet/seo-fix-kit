import { UI_LANGUAGE_NAMES_EN, isUiLanguage, missingStrings } from "../../shared/ui-language.js";
import UI_STRINGS from "../../shared/ui-strings.json" with { type: "json" };
import { runBounded } from "../lib/bounded.js";
import { json } from "../lib/http.js";
import { parseJson } from "../lib/text.js";
import { UI_AUDIENCE, translateBatch, translatorConfigured } from "./report-translation.js";
import { aiBudgetLeftUsd, isAiBudgetError } from "../lib/spend-budget.js";

const BATCH_SIZE = 60;
const PER_RUN = 360;
const overlayKey = (language) => `ui-translations/${language}.json`;
const AVAILABLE_KEY = "ui-translations/available.json";
const READY_SHARE = 0.9;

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

const RUN_STRING_LIMIT = 600;
const RETRY_BATCH_SIZE = 10;
const GIVE_UP_FAILURES = 3;
const GIVE_UP_DAYS = 7;
const FAILURES_KEY = "ui-translations/failures.json";
const DAY_MS = 86_400_000;

async function readFailures(env) {
  const object = await env.REPORTS.get(FAILURES_KEY).catch(() => null);
  const saved = object ? parseJson(await object.text(), {}) : {};
  return saved && typeof saved === "object" && !Array.isArray(saved) ? saved : {};
}

const failureKey = (language, text) => `${language}\u0000${text}`;

function restingAfterFailures(failures, language, text, now) {
  const failure = failures[failureKey(language, text)];
  return Boolean(failure && failure.n >= GIVE_UP_FAILURES && now - Date.parse(failure.at) < GIVE_UP_DAYS * DAY_MS);
}

function batchesFor(missing, failures, language) {
  const triesOf = (text) => failures[failureKey(language, text)]?.n || 0;
  const batches = [];
  for (const [tries, size] of [
    [0, BATCH_SIZE],
    [1, RETRY_BATCH_SIZE]
  ]) {
    const group = missing.filter((text) => triesOf(text) === tries);
    for (let index = 0; index < group.length; index += size) batches.push(group.slice(index, index + size));
  }
  for (const text of missing.filter((item) => triesOf(item) >= 2)) batches.push([text]);
  return batches;
}

export async function translateMissingUiStrings(env, { fetcher = vendorFetch, strings = null, now = Date.now() } = {}) {
  if (!translatorConfigured(env) || !env.REPORTS) return { translated: 0 };
  if (!((await aiBudgetLeftUsd(env, "ui-translation", now).catch(() => 0)) > 0)) {
    return { translated: 0, paused: true };
  }
  strings ||= [...new Set([...UI_STRINGS, ...(await pageStringList(env))])];
  let translated = 0;
  let room = RUN_STRING_LIMIT;
  let paused = false;
  let failuresChanged = false;
  const failures = await readFailures(env);
  const ready = [];
  const wanted = new Set(strings);
  const share = (dictionary) => strings.length && 1 - missingStrings(strings, dictionary).length / strings.length;
  for (const [language, name] of Object.entries(UI_LANGUAGE_NAMES_EN)) {
    const [base, overlay] = await Promise.all([readStatic(env, language), readOverlay(env, language)]);
    const kept = Object.fromEntries(Object.entries(overlay).filter(([source]) => wanted.has(source)));
    const missing = paused
      ? []
      : missingStrings(strings, { ...base, ...kept }).filter(
          (text) => !restingAfterFailures(failures, language, text, now)
        );
    const batches = batchesFor(missing.slice(0, Math.min(PER_RUN, room)), failures, language);
    if (!batches.length && Object.keys(kept).length === Object.keys(overlay).length) {
      if (share({ ...base, ...kept }) >= READY_SHARE) ready.push(language);
      continue;
    }
    room -= batches.reduce((sum, batch) => sum + batch.length, 0);
    const pairs = await runBounded(batches, 2, async (batch) => {
      if (paused) return [];
      try {
        const done = await translateBatch(env, name, batch, fetcher, UI_AUDIENCE);
        for (const text of batch) {
          if (!failures[failureKey(language, text)]) continue;
          delete failures[failureKey(language, text)];
          failuresChanged = true;
        }
        return done;
      } catch (error) {
        if (isAiBudgetError(error)) {
          paused = true;
          return [];
        }
        if (!error?.paid) return [];
        for (const text of batch) {
          const before = failures[failureKey(language, text)];
          failures[failureKey(language, text)] = { n: (before?.n || 0) + 1, at: new Date(now).toISOString() };
        }
        failuresChanged = true;
        return [];
      }
    });
    const added = Object.fromEntries(pairs.flat());
    translated += Object.keys(added).length;
    await env.REPORTS.put(overlayKey(language), JSON.stringify({ ...kept, ...added }), {
      httpMetadata: { contentType: "application/json" }
    });
    if (share({ ...base, ...kept, ...added }) >= READY_SHARE) ready.push(language);
  }
  if (failuresChanged) {
    const live = Object.fromEntries(
      Object.entries(failures).filter(([key]) => wanted.has(key.slice(key.indexOf("\u0000") + 1)))
    );
    await env.REPORTS.put(FAILURES_KEY, JSON.stringify(live), { httpMetadata: { contentType: "application/json" } });
  }
  await env.REPORTS.put(AVAILABLE_KEY, JSON.stringify({ languages: ready, updated_at: new Date(now).toISOString() }), {
    httpMetadata: { contentType: "application/json" }
  });
  return { translated, ready, paused };
}
