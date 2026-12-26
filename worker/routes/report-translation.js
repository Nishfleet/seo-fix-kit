import { reportWithAuditRow } from "../../shared/repair-action-rules.js";
import { REPORT_LANGUAGES, isReportLanguage, translationStrings } from "../../shared/report-language.js";
import { cleanText } from "../../shared/text.js";
import { betaAccessResponse, betaAccessStatus } from "../lib/auth.js";
import { runBounded } from "../lib/bounded.js";
import { json, jsonNoStore } from "../lib/http.js";
import { hasAnyPaidPlan } from "../lib/paid-features.js";
import { ownerReportRow } from "../lib/report-data.js";
import { isAiBudgetError, meteredAiFetch } from "../lib/spend-budget.js";
import { parseJson } from "../lib/text.js";
import { safeFetch } from "../../shared/url-safety.js";

/** @typedef {Error & { paid?: boolean, status?: number, retryAfter?: number }} TranslatorError */
/** @typedef {(input: string | URL | Request, init?: RequestInit) => Promise<Response>} TranslatorFetch */

const BATCH_SIZE = 50;
const CONCURRENCY = 3;
const PENDING_MINUTES = 10;
const TIMEOUT_MS = 120_000;
const LOCKED_MESSAGE = "Reports in other languages come with the Fix Pack and the Pro and Agency Workspace plans.";
const SCHEMA = {
  type: "object",
  properties: { translations: { type: "array", items: { type: "string" } } },
  required: ["translations"],
  additionalProperties: false
};

export const translatorConfigured = (/** @type {Env} */ env) => Boolean(env.AI_VISIBILITY_ANTHROPIC_API_KEY);

const REPORT_AUDIENCE = "for the owner of a website reading an SEO audit.";
export const UI_TRANSLATION_MODEL = "claude-sonnet-5-6";
export const UI_AUDIENCE =
  "for the buttons, labels and messages of an SEO audit web app. Some strings are pieces of one sentence split around a number or a name (they may start or end with a space or comma); translate each piece so the sentence still reads naturally when the pieces are joined back in order. Placeholders such as {0} and {1} stand for a number or a name: keep each one exactly as written, once, and move it where the language needs it.";

function translatorPrompt(/** @type {string} */ language, /** @type {string[]} */ strings, audience = REPORT_AUDIENCE) {
  return [
    `Translate each string in the JSON array below from English into ${language}, ${audience}`,
    "Return the translations in the same order, one per input string, with exactly as many items as the input.",
    "Keep unchanged: URLs, file names, code, HTML tags and attributes, numbers, units, brand and product names (SEO Fix Kit, Google, Bing, ChatGPT, Shopify, WordPress), and technical identifiers such as robots.txt, noindex, canonical, hreflang, JSON-LD, schema types and HTTP header names.",
    "Use the plain, direct tone of the original. Do not add or remove information.",
    "",
    JSON.stringify(strings)
  ].join("\n");
}

function paidFailure(/** @type {string} */ message) {
  const error = /** @type {TranslatorError} */ (new Error(message));
  error.paid = true;
  return error;
}

export async function translateBatch(
  /** @type {Env} */ env,
  /** @type {string} */ language,
  /** @type {string[]} */ strings,
  /** @type {(input: string | URL | Request, init?: RequestInit) => Promise<Response>} */ fetcher,
  audience = REPORT_AUDIENCE
) {
  const model =
    audience === UI_AUDIENCE
      ? cleanText(env.AI_TRANSLATION_MODEL || "", 80) || UI_TRANSLATION_MODEL
      : cleanText(env.AI_VISIBILITY_ANTHROPIC_MODEL || "", 80) || "claude-opus-5-5";
  const fallbacks = /^claude-(opus-5|fable-5|sonnet-5-[56])/.test(model);
  const metered = meteredAiFetch(env, audience === REPORT_AUDIENCE ? "report-translation" : "ui-translation", fetcher);
  const response = await metered("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-api-key": env.AI_VISIBILITY_ANTHROPIC_API_KEY,
      "anthropic-version": "2023-06-01",
      ...(fallbacks ? { "anthropic-beta": "server-side-fallback-2026-07-01" } : {})
    },
    body: JSON.stringify({
      model,
      max_tokens: 16000,
      output_config: { effort: "low", format: { type: "json_schema", schema: SCHEMA } },
      ...(fallbacks ? { fallbacks: "default" } : {}),
      messages: [{ role: "user", content: translatorPrompt(language, strings, audience) }]
    }),
    signal: AbortSignal.timeout(TIMEOUT_MS)
  });
  const payload = await response.json().catch(() => null);
  if (!response.ok || !payload) {
    const error = /** @type {TranslatorError} */ (new Error(`The translator answered ${response.status}.`));
    error.status = response.status;
    error.retryAfter = Number(response.headers.get("retry-after")) || 0;
    throw error;
  }
  if (payload.stop_reason !== "end_turn") throw paidFailure("The translator stopped early.");
  const text =
    (payload.content || []).find((/** @type {{ type?: string }} */ block) => block.type === "text")?.text || "";
  const translations = parseJson(text, null)?.translations;
  if (!Array.isArray(translations) || translations.length !== strings.length) {
    throw paidFailure("The translator returned a different number of strings.");
  }
  return strings.map((/** @type {string} */ source, /** @type {number} */ index) => [
    source,
    cleanText(translations[index], 4000) || source
  ]);
}

const RETRY_DELAYS_MS = [2_000, 8_000];
const MAX_RETRY_AFTER_MS = 20_000;
const retryable = (/** @type {TranslatorError} */ error) =>
  !isAiBudgetError(error) &&
  ([429, 500, 502, 503, 529].includes(Number(error?.status)) || error?.name === "TimeoutError");
const defaultWait = (/** @type {number} */ ms) => new Promise((resolve) => setTimeout(resolve, ms));

export async function translateBatchWithRetry(
  /** @type {Env} */ env,
  /** @type {string} */ language,
  /** @type {string[]} */ strings,
  /** @type {(input: string | URL | Request, init?: RequestInit) => Promise<Response>} */ fetcher,
  /** @type {{ audience?: string, wait?: (ms: number) => Promise<unknown> }} */ { audience, wait = defaultWait } = {}
) {
  for (let attempt = 0; ; attempt += 1) {
    try {
      return await translateBatch(env, language, strings, fetcher, audience);
    } catch (error) {
      if (attempt >= RETRY_DELAYS_MS.length || !retryable(/** @type {TranslatorError} */ (error))) throw error;
      const { retryAfter } = /** @type {TranslatorError} */ (error);
      await wait(Math.min(MAX_RETRY_AFTER_MS, Math.max(RETRY_DELAYS_MS[attempt], (retryAfter || 0) * 1000)));
    }
  }
}

async function load(/** @type {Request} */ request, /** @type {Env} */ env) {
  const access = await betaAccessStatus(request, env);
  if (!access.ok) return { response: betaAccessResponse(access) };
  const match = new URL(request.url).pathname.match(/^\/api\/reports\/([^/]+)\/translations\/([a-z]{2})$/);
  const language = match?.[2] || "";
  if (!isReportLanguage(language)) return { response: json({ error: "Pick a supported language." }, 400) };
  const reportId = decodeURIComponent(/** @type {RegExpMatchArray} */ (match)[1]);
  const row = await ownerReportRow(env, reportId, access);
  const parsed = row ? parseJson(row.report_json, null) : null;
  if (!parsed) return { response: json({ error: "Report not found." }, 404) };
  const paid = await hasAnyPaidPlan(env, access.ownerEmail, access);
  return { access, reportId, language, paid, report: reportWithAuditRow(parsed, row, reportId) };
}

const storedRow = (/** @type {Env} */ env, /** @type {string} */ reportId, /** @type {string} */ language) =>
  env.WAITLIST_DB.prepare(
    `SELECT status, result_json, updated_at FROM report_translations WHERE report_id = ? AND language = ? LIMIT 1`
  )
    .bind(reportId, language)
    .first();

function view(
  /** @type {Record<string, unknown> | null | { status: string; result_json: string; }} */ row,
  /** @type {{ paid: boolean, enabled: boolean, language: string }} */ { paid, enabled, language }
) {
  return {
    ok: true,
    language,
    languages: REPORT_LANGUAGES,
    locked: !paid,
    message: paid ? "" : LOCKED_MESSAGE,
    enabled,
    status: row?.status || "none",
    dictionary: row?.status === "ready" ? parseJson(row.result_json, null) : null
  };
}

export async function getReportTranslation(/** @type {Request} */ request, /** @type {Env} */ env) {
  const loaded = await load(request, env);
  if (loaded.response) return loaded.response;
  const row = loaded.paid ? await storedRow(env, loaded.reportId, loaded.language) : null;
  return jsonNoStore(view(row, { paid: loaded.paid, enabled: translatorConfigured(env), language: loaded.language }));
}

export async function runReportTranslation(
  /** @type {Request} */ request,
  /** @type {Env} */ env,
  { fetcher = safeFetch, now = Date.now(), wait = defaultWait } = {}
) {
  const loaded = await load(request, env);
  if (loaded.response) return loaded.response;
  const { access, reportId, language, report, paid } = loaded;
  if (!paid) return json({ error: LOCKED_MESSAGE, code: "PAID_FEATURE_LOCKED" }, 402);
  if (!translatorConfigured(env)) {
    return json({ error: "Translation isn't switched on yet.", code: "TRANSLATION_OFF" }, 503);
  }
  const iso = new Date(now).toISOString();
  const claimed = await env.WAITLIST_DB.prepare(
    `INSERT INTO report_translations (report_id, language, owner_email, status, created_at, updated_at) VALUES (?, ?, ?,
      'pending', ?, ?) ON CONFLICT(report_id, language) DO UPDATE SET status = 'pending', updated_at = excluded.updated_at
      WHERE report_translations.status = 'failed' OR (report_translations.status = 'pending' AND
      report_translations.updated_at <= ?)`
  )
    .bind(reportId, language, access.ownerEmail, iso, iso, new Date(now - PENDING_MINUTES * 60_000).toISOString())
    .run();
  if (Number(claimed?.meta?.changes || 0) === 0) {
    return jsonNoStore(view(await storedRow(env, reportId, language), { paid, enabled: true, language }), 409);
  }
  const earlier = await storedRow(env, reportId, language);
  const done = parseJson(earlier?.result_json, null) || {};
  const strings = translationStrings(report);
  const missing = strings.filter((source) => !Object.hasOwn(done, source));
  const batches = [];
  for (let index = 0; index < missing.length; index += BATCH_SIZE)
    batches.push(missing.slice(index, index + BATCH_SIZE));
  let failure = "";
  const pairs = await runBounded(batches, CONCURRENCY, (batch) =>
    translateBatchWithRetry(
      env,
      REPORT_LANGUAGES[/** @type {keyof typeof REPORT_LANGUAGES} */ (language)],
      batch,
      fetcher,
      { wait }
    ).catch((error) => {
      failure = cleanText(error?.message || "The translator did not answer.", 160);
      return [];
    })
  );
  const wanted = new Set(strings);
  const dictionary = Object.fromEntries([
    ...Object.entries(done).filter(([source]) => wanted.has(source)),
    ...pairs.flat()
  ]);
  const status = failure ? "failed" : "ready";
  await env.WAITLIST_DB.prepare(
    `UPDATE report_translations SET status = ?, result_json = ?, updated_at = ? WHERE report_id = ? AND language = ?`
  )
    .bind(status, JSON.stringify(dictionary), new Date(now).toISOString(), reportId, language)
    .run();
  if (failure)
    return jsonNoStore(
      { error: `${failure} The parts already translated are kept, so trying again only translates the rest.` },
      502
    );
  return jsonNoStore(view({ status, result_json: JSON.stringify(dictionary) }, { paid, enabled: true, language }));
}
