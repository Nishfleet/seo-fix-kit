import { UI_LANGUAGE_NAMES_EN, isUiLanguage, missingStrings } from "../../shared/ui-language.js";
import UI_STRINGS from "../../shared/ui-strings.json" with { type: "json" };
import { runBounded } from "../lib/bounded.js";
import { json } from "../lib/http.js";
import { parseJson } from "../lib/text.js";
import { UI_AUDIENCE, translateBatch, translatorConfigured } from "./report-translation.js";
import { aiBudgetLeftUsd, isAiBudgetError } from "../lib/spend-budget.js";
import { safeFetch } from "../../shared/url-safety.js";
import { overlayKey, readOverlay, readStatic } from "../lib/ui-overlays.js";

/** @typedef {Record<string, { n: number, at: string }>} Failures How often each string has failed, by language and text */

export { readOverlay, readStatic };

const BATCH_SIZE = 60;
const PER_RUN = 360;
const AVAILABLE_KEY = "ui-translations/available.json";
const READY_SHARE = 0.9;

/** @param {Request} request
 * @param {Env} env */
export async function getUiTranslation(request, env) {
  const language = new URL(request.url).pathname.split("/").pop() || "";
  if (!isUiLanguage(language) || language === "en") return json({ error: "Pick a supported language." }, 400);
  const dictionary = await readOverlay(env, language);
  const response = json({ language, dictionary });
  response.headers.set("cache-control", "public, max-age=3600");
  return response;
}

/** @param {Request} _request
 * @param {Env} env */
export async function listUiLanguages(_request, env) {
  const object = await env.REPORTS?.get(AVAILABLE_KEY).catch(() => null);
  const saved = object ? parseJson(await object.text(), {}) : {};
  const languages = Array.isArray(saved?.languages)
    ? saved.languages.filter((/** @type {string} */ code) => isUiLanguage(code) && code !== "en")
    : [];
  const response = json({ languages: ["en", ...languages] });
  response.headers.set("cache-control", "public, max-age=3600");
  return response;
}

export const PAGE_STRINGS_KEY = "ui-translations/page-strings.json";

/** @param {Env} env */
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

/** @param {Env} env */
async function readFailures(env) {
  const object = await env.REPORTS.get(FAILURES_KEY).catch(() => null);
  const saved = object ? parseJson(await object.text(), {}) : {};
  return saved && typeof saved === "object" && !Array.isArray(saved) ? saved : {};
}

/** @param {string} language
 * @param {string} text */
const failureKey = (language, text) => `${language}\u0000${text}`;

/** @param {string} language
 * @param {Failures} failures
 * @param {string} text
 * @param {number} now */
function restingAfterFailures(failures, language, text, now) {
  const failure = failures[failureKey(language, text)];
  return Boolean(failure && failure.n >= GIVE_UP_FAILURES && now - Date.parse(failure.at) < GIVE_UP_DAYS * DAY_MS);
}

/** @param {string} language
 * @param {string[]} missing
 * @param {Failures} failures */
function batchesFor(missing, failures, language) {
  /** @param {string} text */
  const triesOf = (text) => failures[failureKey(language, text)]?.n || 0;
  const batches = [];
  for (const [tries, size] of [
    [0, BATCH_SIZE],
    [1, RETRY_BATCH_SIZE]
  ]) {
    const group = missing.filter((/** @type {string} */ text) => triesOf(text) === tries);
    for (let index = 0; index < group.length; index += size) batches.push(group.slice(index, index + size));
  }
  for (const text of missing.filter((/** @type {string} */ item) => triesOf(item) >= 2)) batches.push([text]);
  return batches;
}

const RUN_KEY = "ui-translations/run.json";
/** @param {string} language */
const retiredKey = (language) => `ui-translations/retired/${language}.json`;
const RETIRED_KEEP_DAYS = 180;
/** @param {number} now */
const utcDay = (now) => new Date(now).toISOString().slice(0, 10);

/** @param {Env} env
 * @param {string} key */
async function readJsonObject(env, key) {
  const object = await env.REPORTS.get(key).catch(() => null);
  const saved = object ? parseJson(await object.text(), {}) : {};
  return saved && typeof saved === "object" && !Array.isArray(saved) ? saved : {};
}

/** @param {Env} env
 * @param {string} key
 * @param {unknown} value */
const putJson = (env, key, value) =>
  env.REPORTS.put(key, JSON.stringify(value), { httpMetadata: { contentType: "application/json" } });

/** @param {Env} env
 * @param {string} language
 * @param {Record<string, string>} overlay
 * @param {Set<string>} wanted
 * @param {number} now */
async function sortRetired(env, language, overlay, wanted, now) {
  const retired = await readJsonObject(env, retiredKey(language));
  const at = new Date(now).toISOString();
  /** @type {Record<string, string>} */
  const kept = {};
  let changed = false;
  for (const [source, text] of Object.entries(overlay)) {
    if (wanted.has(source)) kept[source] = text;
    else {
      retired[source] = { t: text, at };
      changed = true;
    }
  }
  for (const source of wanted) {
    const saved = retired[source];
    if (!saved) continue;
    if (!Object.hasOwn(kept, source) && typeof saved.t === "string") kept[source] = saved.t;
    delete retired[source];
    changed = true;
  }
  for (const [source, saved] of Object.entries(retired)) {
    if (now - Date.parse(saved?.at) < RETIRED_KEEP_DAYS * DAY_MS) continue;
    delete retired[source];
    changed = true;
  }
  if (changed) await putJson(env, retiredKey(language), retired);
  return kept;
}

/** @param {Env} env @param {{ fetcher?: typeof safeFetch, strings?: string[] | null, now?: number }} [options] */
export async function translateMissingUiStrings(env, { fetcher = safeFetch, strings = null, now = Date.now() } = {}) {
  if (!translatorConfigured(env) || !env.REPORTS) return { translated: 0 };
  const lastRun = await readJsonObject(env, RUN_KEY);
  if (lastRun.day === utcDay(now) && lastRun.complete) return { translated: 0, doneToday: true };
  if (!((await aiBudgetLeftUsd(env, "ui-translation", now).catch(() => 0)) > 0)) {
    return { translated: 0, paused: true };
  }
  strings ||= [...new Set([...UI_STRINGS, ...(await pageStringList(env))])];
  let translated = 0;
  let room = RUN_STRING_LIMIT;
  let paused = false;
  let unfinished = false;
  let failuresChanged = false;
  const failures = await readFailures(env);
  const ready = [];
  const wanted = new Set(strings);
  /** @param {Record<string, string>} dictionary */
  const share = (dictionary) => strings.length && 1 - missingStrings(strings, dictionary).length / strings.length;
  for (const [language, name] of Object.entries(UI_LANGUAGE_NAMES_EN)) {
    const [base, overlay] = await Promise.all([readStatic(env, language), readOverlay(env, language)]);
    const kept = await sortRetired(env, language, overlay, wanted, now);
    const missing = paused
      ? []
      : missingStrings(strings, { ...base, ...kept }).filter(
          (text) => !restingAfterFailures(failures, language, text, now)
        );
    const batches = batchesFor(missing.slice(0, Math.min(PER_RUN, room)), failures, language);
    const asked = batches.reduce((sum, batch) => sum + batch.length, 0);
    if (missing.length > asked) unfinished = true;
    const unchanged =
      Object.keys(kept).length === Object.keys(overlay).length &&
      Object.keys(kept).every((source) => kept[source] === overlay[source]);
    if (!batches.length && unchanged) {
      if (share({ ...base, ...kept }) >= READY_SHARE) ready.push(language);
      continue;
    }
    room -= asked;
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
        unfinished = true;
        if (isAiBudgetError(error)) {
          paused = true;
          return [];
        }
        if (!(/** @type {{ paid?: unknown }} */ (error)?.paid)) return [];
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
    await putJson(env, overlayKey(language), { ...kept, ...added });
    if (share({ ...base, ...kept, ...added }) >= READY_SHARE) ready.push(language);
  }
  if (failuresChanged) {
    const live = Object.fromEntries(
      Object.entries(failures).filter(([key]) => wanted.has(key.slice(key.indexOf("\u0000") + 1)))
    );
    await putJson(env, FAILURES_KEY, live);
  }
  await putJson(env, AVAILABLE_KEY, { languages: ready, updated_at: new Date(now).toISOString() });
  const complete = !paused && !unfinished;
  await putJson(env, RUN_KEY, { day: utcDay(now), complete, updated_at: new Date(now).toISOString() });
  return { translated, ready, paused, complete };
}
