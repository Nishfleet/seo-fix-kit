import { cleanText } from "../../shared/text.js";
import { AI_VISIBILITY_LIMITS, PROVIDER_LABELS, PROVIDER_UNIT_COST_USD } from "../../shared/ai-visibility.js";
import { parseDataForSeoAiMode } from "../../shared/ai-overviews.js";
import { AI_MODE_ENGINE } from "../../shared/ai-visibility-local.js";
import { vendorCallBilled } from "../../shared/spend-budget.js";
import { typicalAnswerCostUsd } from "../../shared/ai-pricing.js";
import { braveFollowUps, dataForSeoFollowUps, perplexityFollowUps } from "../../shared/ai-follow-ups.js";
import { allowancePausedMessage, meteredAiFetch, monthlyAllowance, recordSpend } from "./spend-budget.js";
import { safeFetch } from "../../shared/url-safety.js";
import { recordHeartbeats } from "./reliability.js";

/** @typedef {(input: string, init?: any) => Promise<Response>} EngineFetcher */
/** @typedef {Record<string, any>} EngineContext */
/** @typedef {{ url: string, title: string }} Citation */
/** @typedef {{ keys: string[], modelVar: string, defaultModel: string,
 *   ask(env: Env, model: string, prompt: string, fetcher: EngineFetcher, context?: EngineContext): Promise<any> }} EngineDefinition */
/** @typedef {{ modelVar: string, defaultModel: string,
 *   ask(env: Env, model: string, prompt: { system: string, user: string }, fetcher: EngineFetcher): Promise<string> }} JudgeDefinition */

export const GEMINI_KEY_HEARTBEAT = "ai-key:gemini";
/** @param {{ WAITLIST_DB?: any }} env @param {boolean} ok @param {string} [error] */
const keyBeat = (env, ok, error = "") =>
  recordHeartbeats(env, [{ name: GEMINI_KEY_HEARTBEAT, ok, error }]).catch(() => {});

const TIMEOUT_MS = 60_000;
const COLLECT_TIMEOUT_MS = 10_000;
const SYSTEM_HINT =
  "Answer the question the way you would for a buyer researching options. Name specific companies or products where relevant and cite your sources.";

const ENGINE_KEYS = ["openai", "anthropic", "perplexity", "gemini", "xai", "meta", "brave", AI_MODE_ENGINE];
const OPT_IN_ENGINES = new Set([AI_MODE_ENGINE]);
const AI_MODE_URL = "https://api.dataforseo.com/v3/serp/google/ai_mode/live/advanced";
const JUDGE_ORDER = ["openai", "gemini", "anthropic", "xai"];
const SCRAPER_API = "https://api.dataforseo.com/v3/ai_optimization";
const SCRAPER_PENDING = new Set([40601, 40602]);
/** @type {Readonly<Record<string, string>>} */
export const SCRAPED_ENGINES = Object.freeze({ openai: "chat_gpt", gemini: "gemini" });
export const QUEUED_ANSWER_COST_USD = 0.0012;
export const LIVE_SCRAPED_COST_USD = 0.004;
/** @type {Readonly<Record<string, string>>} */
export const RESPONSE_ENGINES = Object.freeze({ perplexity: "perplexity" });
export const LLM_RESPONSE_COST_USD = 0.01;

class EngineError extends Error {
  /** @param {string} message @param {number} [status] @param {{ vendor?: boolean }} [options] vendor marks a message
   * that carries the provider's own words, which customers never see */
  constructor(message, status = 0, { vendor = false } = {}) {
    super(message);
    this.name = "EngineError";
    this.status = status;
    this.vendor = vendor;
  }
}

export const ENGINE_FAILURE_TEXT = Object.freeze({
  timeout: "The engine did not answer within 60 seconds.",
  paused: "This engine is paused on our side. We have been alerted.",
  busy: "The engine was busy. The next check asks again.",
  down: "The engine had a problem on its side.",
  refused: "The engine turned this question away.",
  failed: "The engine call failed."
});

/** @param {number} status @returns {string} */
function failureForStatus(status) {
  if ([401, 402, 403].includes(status)) return ENGINE_FAILURE_TEXT.paused;
  if (status === 429) return ENGINE_FAILURE_TEXT.busy;
  if (status >= 400 && status < 500) return ENGINE_FAILURE_TEXT.refused;
  return ENGINE_FAILURE_TEXT.down;
}

/** @param {unknown} caught @returns {string} what a customer may read about a failed answer: our own words, never the
 * provider's, which can name our vendor account, quota or key */
export function engineFailureText(caught) {
  const error = /** @type {any} */ (caught);
  if (error?.name === "TimeoutError" || error?.name === "AbortError") return ENGINE_FAILURE_TEXT.timeout;
  if (error instanceof EngineError) {
    if (error.vendor) return failureForStatus(Number(error.status) || 0);
    return cleanText(error.message, 200) || ENGINE_FAILURE_TEXT.failed;
  }
  if (error?.name === "AiBudgetError") return cleanText(error.message, 200) || ENGINE_FAILURE_TEXT.failed;
  return ENGINE_FAILURE_TEXT.failed;
}

/** @param {unknown} text @returns {string} a stored answer error, with provider wording from before it was kept out
 * replaced by our own */
export function storedEngineFailure(text) {
  const value = String(text || "");
  const status = /^HTTP (\d{3})\b/.exec(value);
  if (status) return failureForStatus(Number(status[1]));
  if (/^Answer scraper returned\b/.test(value)) return ENGINE_FAILURE_TEXT.down;
  return value;
}

/** @param {EngineFetcher} fetcher @param {string} url @param {Record<string, string | undefined>} headers @param {unknown} body
 * @returns {Promise<any>}
 */
async function postJson(fetcher, url, headers, body) {
  const response = await fetcher(url, {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(TIMEOUT_MS)
  });
  const payload = await response.json().catch(() => null);
  if (!response.ok || !payload) {
    const detail = cleanText(payload?.error?.message || payload?.status_message || "", 160);
    throw new EngineError(`HTTP ${response.status}${detail ? `: ${detail}` : ""}`, response.status, { vendor: true });
  }
  return payload;
}

/** @param {unknown} url @param {unknown} [title] @returns {Citation | null} */
function citation(url, title = "") {
  const clean = cleanText(url, 500);
  return /^https?:\/\//i.test(clean) ? { url: clean, title: cleanText(title, 160) } : null;
}

/** @param {Array<Citation | null>} list @returns {Citation[]} */
function uniqueCitations(list) {
  const seen = new Set();
  return /** @type {Citation[]} */ (
    list.filter((item) => item && !seen.has(item.url) && seen.add(item.url)).slice(0, AI_VISIBILITY_LIMITS.citations)
  );
}

/** @param {any} payload */
function parseOpenAi(payload) {
  const parts = [];
  const citations = [];
  for (const item of payload?.output || []) {
    if (item?.type !== "message") continue;
    for (const content of item.content || []) {
      if (content?.type !== "output_text") continue;
      parts.push(String(content.text || ""));
      for (const note of content.annotations || []) {
        if (note?.type === "url_citation") citations.push(citation(note.url, note.title));
      }
    }
  }
  for (const url of Array.isArray(payload?.citations) ? payload.citations : []) {
    citations.push(typeof url === "string" ? citation(url) : citation(url?.url, url?.title));
  }
  if (!parts.length && typeof payload?.output_text === "string") parts.push(payload.output_text);
  return { text: parts.join("\n"), citations: uniqueCitations(citations), model: servedModel(payload?.model) };
}

/** @param {unknown} value @returns {string} */
const servedModel = (value) => cleanText(value, 80);

/** @template {object} T @param {T} answer @param {string[]} followUps @returns {T & { followUps?: string[] }} */
const withFollowUps = (answer, followUps) => (followUps.length ? { ...answer, followUps } : answer);
/** @param {any} payload @param {Array<{ url: string }>} [cited] */
export function openAiSearchTrace(payload, cited = []) {
  const calls = (Array.isArray(payload?.output) ? payload.output : []).filter(
    (/** @type {any} */ item) => item?.type === "web_search_call"
  );
  const searches = [
    ...new Set(
      calls
        .flatMap((/** @type {any} */ call) => [
          call?.action?.query,
          ...(Array.isArray(call?.action?.queries) ? call.action.queries : [])
        ])
        .map((/** @type {any} */ query) => cleanText(query, 200))
        .filter(Boolean)
    )
  ].slice(0, 10);
  const sourcesListed = calls.some((/** @type {any} */ call) => Array.isArray(call?.action?.sources));
  const citedUrls = new Set(cited.map((item) => item.url));
  const retrieved = uniqueCitations(
    calls.flatMap((/** @type {any} */ call) =>
      (Array.isArray(call?.action?.sources) ? call.action.sources : []).map((/** @type {any} */ source) =>
        citation(source?.url, source?.title)
      )
    )
  ).filter((item) => !citedUrls.has(item.url));
  return {
    searched: calls.length > 0,
    ...(searches.length ? { searches } : {}),
    ...(sourcesListed ? { sourcesListed: true } : {}),
    ...(retrieved.length ? { retrieved } : {})
  };
}

/** @param {Partial<Env> | null | undefined} env @param {string[]} keys @returns {boolean} */
const filled = (env, keys) =>
  keys.every((name) => String(/** @type {Record<string, unknown> | null | undefined} */ (env)?.[name] || "").trim());

/** @param {Partial<Env> | null | undefined} env @returns {boolean} */
export const answerScraperOn = (env) =>
  filled(env, ["DATAFORSEO_LOGIN", "DATAFORSEO_PASSWORD"]) && String(env?.AI_ANSWER_SCRAPER ?? "").trim() !== "false";

/** @param {Partial<Env> | null | undefined} env @param {string} key @returns {boolean} */
export const scrapedEngine = (env, key) => Boolean(SCRAPED_ENGINES[key]) && answerScraperOn(env);

/** @param {Partial<Env> | null | undefined} env @param {string} key @returns {boolean} */
export const respondedEngine = (env, key) => Boolean(RESPONSE_ENGINES[key]) && answerScraperOn(env);

/** @param {Partial<Env>} env @returns {string} */
function scraperAuth(env) {
  return `Basic ${btoa(`${String(env.DATAFORSEO_LOGIN).trim()}:${String(env.DATAFORSEO_PASSWORD).trim()}`)}`;
}

/** @param {string} key @param {unknown} prompt @param {EngineContext} [context] */
function scraperTask(key, prompt, context = {}) {
  return {
    keyword: cleanText(prompt, 700),
    language_code: context.market?.languageCode || "en",
    location_code: context.market?.locationCode || 2840,
    ...(key === "openai" ? { force_web_search: true } : {})
  };
}

/** @param {any} payload */
export function parseLlmScraper(payload) {
  const result = payload?.tasks?.[0]?.result?.[0];
  const items = Array.isArray(result?.items) ? result.items : [];
  const text =
    String(result?.markdown || "").trim() ||
    items
      .filter((/** @type {any} */ item) => /_text$/.test(String(item?.type || "")))
      .map((/** @type {any} */ item) => String(item.markdown || item.text || ""))
      .join("\n");
  const sources = Array.isArray(result?.sources) ? result.sources : [];
  const citations = uniqueCitations(sources.map((/** @type {any} */ source) => citation(source?.url, source?.title)));
  const cited = new Set(citations.map((item) => item.url));
  const listed = (/** @type {any} */ value) => (Array.isArray(value) ? value : []);
  const fanOut = [
    ...new Set(
      listed(result?.fan_out_queries)
        .map((query) => cleanText(query, 200))
        .filter(Boolean)
    )
  ].slice(0, 10);
  const retrieved = uniqueCitations(listed(result?.search_results).map((row) => citation(row?.url, row?.title))).filter(
    (item) => !cited.has(item.url)
  );
  const brands = [
    ...new Set(
      listed(result?.brand_entities)
        .map((row) => cleanText(row?.title, 80))
        .filter(Boolean)
    )
  ].slice(0, 10);
  return {
    text,
    citations,
    model: servedModel(result?.model),
    via: "app",
    ...(fanOut.length ? { fanOut } : {}),
    ...(retrieved.length ? { retrieved } : {}),
    ...(brands.length ? { brands } : {})
  };
}

/** @param {any} task @param {any} response @returns {EngineError} */
function scraperFailure(task, response) {
  return new EngineError(
    cleanText(
      `Answer scraper returned ${task?.status_code || response?.status || "no reply"} ${task?.status_message || ""}`,
      160
    ),
    response?.status || 0,
    { vendor: true }
  );
}

/** @param {Env} env @param {string} key @param {string} prompt @param {EngineFetcher} [fetcher] @param {EngineContext} [context] */
export async function scrapeAnswerLive(env, key, prompt, fetcher = safeFetch, context = {}) {
  const owner = String(context.owner || "");
  const allowance = await monthlyAllowance(env, owner, owner ? context.plan || "" : "founder");
  if (!(await allowance.take(LIVE_SCRAPED_COST_USD)))
    throw new EngineError(
      `This answer wasn't asked. ${allowancePausedMessage(allowance.refusedBy || (owner ? "month" : "system"))}`
    );
  let payload;
  try {
    const response = await fetcher(`${SCRAPER_API}/${SCRAPED_ENGINES[key]}/llm_scraper/live/advanced`, {
      method: "POST",
      headers: { authorization: scraperAuth(env), "content-type": "application/json" },
      body: JSON.stringify([scraperTask(key, prompt, context)]),
      signal: AbortSignal.timeout(TIMEOUT_MS)
    });
    payload = await response.json().catch(() => null);
    const task = payload?.tasks?.[0];
    if (!response.ok || Number(task?.status_code) !== 20000) throw scraperFailure(task, response);
  } catch (caught) {
    if (!vendorCallBilled(caught)) allowance.refund(LIVE_SCRAPED_COST_USD);
    throw caught;
  } finally {
    await recordSpend(env, owner, "dataforseo-ai-answers", allowance);
  }
  const answer = parseLlmScraper(payload);
  if (!answer.text) throw new EngineError("The answer came back empty.");
  return answer;
}

/** @param {any} payload */
export function parseLlmResponse(payload) {
  const result = payload?.tasks?.[0]?.result?.[0];
  const parts = [];
  const citations = [];
  for (const item of Array.isArray(result?.items) ? result.items : []) {
    const sections = Array.isArray(item?.sections) ? item.sections : [item];
    for (const section of sections) {
      const text = String(section?.text || section?.markdown || "").trim();
      if (text) parts.push(text);
      for (const note of Array.isArray(section?.annotations) ? section.annotations : []) {
        citations.push(citation(note?.url, note?.title));
      }
    }
  }
  return {
    text: parts.join("\n"),
    citations: uniqueCitations(citations),
    model: servedModel(result?.model_name),
    via: "api"
  };
}

/** @param {Env} env @param {string} key @param {string} model @param {string} prompt @param {EngineFetcher} [fetcher]
 * @param {EngineContext} [context]
 */
export async function askLlmResponse(env, key, model, prompt, fetcher = safeFetch, context = {}) {
  const owner = String(context.owner || "");
  const allowance = await monthlyAllowance(env, owner, owner ? context.plan || "" : "founder");
  if (!(await allowance.take(LLM_RESPONSE_COST_USD)))
    throw new EngineError(
      `This answer wasn't asked. ${allowancePausedMessage(allowance.refusedBy || (owner ? "month" : "system"))}`
    );
  let payload;
  try {
    const response = await fetcher(`${SCRAPER_API}/${RESPONSE_ENGINES[key]}/llm_responses/live`, {
      method: "POST",
      headers: { authorization: scraperAuth(env), "content-type": "application/json" },
      body: JSON.stringify([
        {
          user_prompt: cleanText(prompt, 500),
          model_name: String(model || "sonar").replace(/^[^/]+\//, ""),
          web_search: true
        }
      ]),
      signal: AbortSignal.timeout(TIMEOUT_MS)
    });
    payload = await response.json().catch(() => null);
    const task = payload?.tasks?.[0];
    if (!response.ok || Number(task?.status_code) !== 20000) throw scraperFailure(task, response);
  } catch (caught) {
    if (!vendorCallBilled(caught)) allowance.refund(LLM_RESPONSE_COST_USD);
    throw caught;
  } finally {
    await recordSpend(env, owner, "dataforseo-ai-answers", allowance);
  }
  const answer = parseLlmResponse(payload);
  if (!answer.text) throw new EngineError("The answer came back empty.");
  return answer;
}

/** @param {Partial<Env>} env @param {string} key @param {string} prompt @param {EngineFetcher} [fetcher] @param {EngineContext} [context]
 * @returns {Promise<string>}
 */
export async function postAnswerTask(env, key, prompt, fetcher = safeFetch, context = {}) {
  const response = await fetcher(`${SCRAPER_API}/${SCRAPED_ENGINES[key]}/llm_scraper/task_post`, {
    method: "POST",
    headers: { authorization: scraperAuth(env), "content-type": "application/json" },
    body: JSON.stringify([{ ...scraperTask(key, prompt, context), tag: "ai-visibility" }]),
    signal: AbortSignal.timeout(TIMEOUT_MS)
  });
  const payload = await response.json().catch(() => null);
  const task = payload?.tasks?.[0];
  if (!response.ok || Number(task?.status_code) !== 20100 || !task?.id) throw scraperFailure(task, response);
  return String(task.id);
}

/** @param {Partial<Env>} env @param {string} key @param {string} id @param {EngineFetcher} [fetcher] */
export async function collectAnswerTask(env, key, id, fetcher = safeFetch) {
  const response = await fetcher(
    `${SCRAPER_API}/${SCRAPED_ENGINES[key]}/llm_scraper/task_get/advanced/${encodeURIComponent(id)}`,
    { headers: { authorization: scraperAuth(env) }, signal: AbortSignal.timeout(COLLECT_TIMEOUT_MS) }
  ).catch(() => null);
  const payload = response?.ok ? await response.json().catch(() => null) : null;
  const code = Number(payload?.tasks?.[0]?.status_code);
  if (!payload || SCRAPER_PENDING.has(code)) return { status: "posted" };
  if (code !== 20000) {
    const failure = scraperFailure(payload.tasks?.[0], response);
    console.warn("AI answer task failed", key, failure.message);
    return { status: "failed", unbilled: true, error: engineFailureText(failure) };
  }
  const answer = parseLlmScraper(payload);
  return answer.text ? { status: "done", answer } : { status: "failed", error: "The answer came back empty." };
}

/** @param {any} payload */
function parseAnthropic(payload) {
  const parts = [];
  const citations = [];
  for (const block of payload?.content || []) {
    if (block?.type === "text") {
      parts.push(String(block.text || ""));
      for (const note of block.citations || []) citations.push(citation(note.url, note.title));
    }
  }
  return { text: parts.join(""), citations: uniqueCitations(citations), model: servedModel(payload?.model) };
}

/** @param {any} payload */
function parsePerplexity(payload) {
  if (payload?.status && payload.status !== "completed") {
    throw new EngineError(String(payload?.error?.message || `Perplexity run ${payload.status}.`), 502, {
      vendor: true
    });
  }
  const output = Array.isArray(payload?.output) ? payload.output : [];
  const text = output
    .filter((/** @type {any} */ item) => item?.type === "message")
    .flatMap((/** @type {any} */ item) => item.content || [])
    .filter((/** @type {any} */ part) => part?.type === "output_text")
    .map((/** @type {any} */ part) => String(part.text || ""))
    .join("");
  const results = output
    .filter((/** @type {any} */ item) => item?.type === "search_results")
    .flatMap((/** @type {any} */ item) => item.results || [])
    .map((/** @type {any} */ row) => citation(row?.url, row?.title));
  return withFollowUps(
    { text, citations: uniqueCitations(results), model: servedModel(payload?.model) },
    perplexityFollowUps(payload)
  );
}

/** @param {string} model @returns {string} */
export const perplexityModel = (model) =>
  String(model || "").includes("/") ? model : `perplexity/${model || "sonar"}`;

/** @param {any} payload */
function parseGemini(payload) {
  const candidate = payload?.candidates?.[0];
  const text = (candidate?.content?.parts || []).map((/** @type {any} */ part) => String(part?.text || "")).join("");
  const citations = (candidate?.groundingMetadata?.groundingChunks || []).map((/** @type {any} */ chunk) =>
    citation(chunk?.web?.uri, chunk?.web?.title)
  );
  return { text, citations: uniqueCitations(citations), model: servedModel(payload?.modelVersion) };
}

const GROUNDING_REDIRECT = /^https:\/\/vertexaisearch\.cloud\.google\.com\/grounding-api-redirect\//;
const REDIRECT_TIMEOUT_MS = 4000;

/** @param {string} url @param {EngineFetcher} fetcher @returns {Promise<string>} */
async function groundingTarget(url, fetcher) {
  try {
    const response = await fetcher(url, {
      method: "GET",
      redirect: "manual",
      signal: AbortSignal.timeout(REDIRECT_TIMEOUT_MS)
    });
    const location = response.headers?.get?.("location") || "";
    const target = location ? new URL(location, url).href : "";
    return /^https?:\/\//i.test(target) && !GROUNDING_REDIRECT.test(target) ? target : "";
  } catch {
    return "";
  }
}

/** @param {unknown} title @param {string} url @returns {boolean} */
function domainOnlyTitle(title, url) {
  /** @param {unknown} value */
  const bare = (value) =>
    String(value || "")
      .trim()
      .toLowerCase()
      .replace(/^www\./, "");
  return !bare(title) || /^[a-z0-9.-]+\.[a-z]{2,}$/.test(bare(title)) || bare(title) === bare(new URL(url).hostname);
}

/** @param {Citation[]} citations @param {EngineFetcher} fetcher @returns {Promise<Citation[]>} */
export async function resolveGroundingLinks(citations, fetcher) {
  const resolved = await Promise.all(
    citations.map(async (item) => {
      if (!GROUNDING_REDIRECT.test(item.url)) return item;
      const target = await groundingTarget(item.url, fetcher);
      return target ? citation(target, domainOnlyTitle(item.title, target) ? "" : item.title) : item;
    })
  );
  return uniqueCitations(resolved);
}

/** @param {any} payload */
export function parseBrave(payload) {
  const results = (Array.isArray(payload?.web?.results) ? payload.web.results : []).slice(0, 10);
  /** @param {unknown} value */
  const strip = (value) =>
    String(value || "")
      .replace(/<\/?strong>/g, "")
      .replace(/[<>]/g, "");
  return withFollowUps(
    {
      text: results
        .map(
          (/** @type {any} */ row, /** @type {number} */ index) =>
            `${index + 1}. ${strip(row?.title)}: ${strip(row?.description)}`
        )
        .join("\n"),
      citations: uniqueCitations(results.map((/** @type {any} */ row) => citation(row?.url, strip(row?.title)))),
      model: "brave-web-search"
    },
    braveFollowUps(payload)
  );
}

/** @param {EngineContext | null | undefined} context @returns {string} */
function askedCountry(context) {
  const country = String(context?.market?.country || "").toUpperCase();
  return !context?.location && /^[A-Z]{2}$/.test(country) ? country : "";
}

/** @param {Record<string, unknown>} tool @param {EngineContext | null | undefined} context */
function locatedTool(tool, context) {
  const country = askedCountry(context);
  return country ? { ...tool, user_location: { type: "approximate", country } } : tool;
}

/** @param {unknown} model @returns {boolean} */
const anthropicFallbacks = (model) => /^claude-(opus-5|fable-5|sonnet-5-[56])/.test(String(model || ""));

/** @param {string} model
 * @param {string} prompt
 * @param {Record<string, any>} [context]
 * @returns {Record<string, any>} the Messages API body an AI visibility answer sends to Claude: effort and the dynamic
 * web search tool on every model from the 4.6 generation on, the basic search tool and no effort on Haiku 4.
 */
export function anthropicAnswerBody(model, prompt, context = {}) {
  const legacy = /^claude-haiku-4/.test(String(model || ""));
  return {
    model,
    max_tokens: 4096,
    system: context.system || SYSTEM_HINT,
    ...(legacy ? {} : { output_config: { effort: "low" } }),
    ...(anthropicFallbacks(model) ? { fallbacks: "default" } : {}),
    tools: [
      locatedTool(
        { type: legacy ? "web_search_20250305" : "web_search_20260209", name: "web_search", max_uses: 3 },
        context
      )
    ],
    messages: [{ role: "user", content: prompt }]
  };
}

/** @type {Record<string, EngineDefinition>} */
const ENGINES = {
  openai: {
    keys: ["AI_VISIBILITY_OPENAI_API_KEY"],
    modelVar: "AI_VISIBILITY_OPENAI_MODEL",
    defaultModel: "gpt-5-mini",
    async ask(env, model, prompt, fetcher, context = {}) {
      if (!filled(env, this.keys)) return scrapeAnswerLive(env, "openai", prompt, fetcher, context);
      const payload = await postJson(
        fetcher,
        "https://api.openai.com/v1/responses",
        { authorization: `Bearer ${env.AI_VISIBILITY_OPENAI_API_KEY}` },
        {
          model,
          instructions: context.system || SYSTEM_HINT,
          input: prompt,
          tools: [locatedTool({ type: "web_search" }, context)],
          include: ["web_search_call.action.sources"],
          store: false
        }
      );
      const answer = parseOpenAi(payload);
      return { ...answer, ...openAiSearchTrace(payload, answer.citations) };
    }
  },
  anthropic: {
    keys: ["AI_VISIBILITY_ANTHROPIC_API_KEY"],
    modelVar: "AI_VISIBILITY_ANTHROPIC_MODEL",
    defaultModel: "claude-opus-5-5",
    async ask(env, model, prompt, fetcher, context = {}) {
      const payload = await postJson(
        fetcher,
        "https://api.anthropic.com/v1/messages",
        {
          "x-api-key": env.AI_VISIBILITY_ANTHROPIC_API_KEY,
          "anthropic-version": "2023-06-01",
          ...(anthropicFallbacks(model) ? { "anthropic-beta": "server-side-fallback-2026-07-01" } : {})
        },
        anthropicAnswerBody(model, prompt, context)
      );
      if (payload.stop_reason === "refusal") throw new EngineError("The model declined to answer.");
      return parseAnthropic(payload);
    }
  },
  perplexity: {
    keys: ["AI_VISIBILITY_PERPLEXITY_API_KEY"],
    modelVar: "AI_VISIBILITY_PERPLEXITY_MODEL",
    defaultModel: "perplexity/sonar",
    async ask(env, model, prompt, fetcher, context = {}) {
      if (!filled(env, this.keys)) return askLlmResponse(env, "perplexity", model, prompt, fetcher, context);
      const country = askedCountry(context);
      const payload = await postJson(
        fetcher,
        "https://api.perplexity.ai/v1/agent",
        { authorization: `Bearer ${env.AI_VISIBILITY_PERPLEXITY_API_KEY}` },
        {
          model: perplexityModel(model),
          instructions: context.system || SYSTEM_HINT,
          input: prompt,
          tools: [{ type: "web_search", ...(country ? { user_location: { country } } : {}) }],
          tool_choice: { type: "web_search" }
        }
      );
      return parsePerplexity(payload);
    }
  },
  gemini: {
    keys: ["AI_VISIBILITY_GEMINI_API_KEY"],
    modelVar: "AI_VISIBILITY_GEMINI_MODEL",
    defaultModel: "gemini-3.5-flash-lite",
    async ask(env, model, prompt, fetcher, context = {}) {
      if (!filled(env, this.keys)) return scrapeAnswerLive(env, "gemini", prompt, fetcher, context);
      let payload;
      try {
        payload = await postJson(
          fetcher,
          `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
          { "x-goog-api-key": env.AI_VISIBILITY_GEMINI_API_KEY },
          {
            systemInstruction: { parts: [{ text: context.system || SYSTEM_HINT }] },
            contents: [{ role: "user", parts: [{ text: prompt }] }],
            tools: [{ google_search: {} }]
          }
        );
      } catch (error) {
        await keyBeat(env, false, cleanText(/** @type {any} */ (error)?.message || "error", 200));
        if (!scrapedEngine(env, "gemini")) throw error;
        console.warn(
          `Gemini key failed (${cleanText(/** @type {any} */ (error)?.message || "error", 120)}); using the Gemini scraper`
        );
        return scrapeAnswerLive(env, "gemini", prompt, fetcher, context);
      }
      await keyBeat(env, true);
      const answer = parseGemini(payload);
      return { ...answer, citations: await resolveGroundingLinks(answer.citations, fetcher) };
    }
  }
};

ENGINES.xai = {
  keys: ["AI_VISIBILITY_XAI_API_KEY"],
  modelVar: "AI_VISIBILITY_XAI_MODEL",
  defaultModel: "grok-4.7",
  async ask(env, model, prompt, fetcher, context = {}) {
    const payload = await postJson(
      fetcher,
      "https://api.x.ai/v1/responses",
      { authorization: `Bearer ${env.AI_VISIBILITY_XAI_API_KEY}` },
      {
        model,
        instructions: context.system || SYSTEM_HINT,
        input: prompt,
        tools: [{ type: "web_search" }],
        store: false
      }
    );
    return parseOpenAi(payload);
  }
};

ENGINES.meta = {
  keys: ["AI_VISIBILITY_META_API_KEY"],
  modelVar: "AI_VISIBILITY_META_MODEL",
  defaultModel: "muse-spark-1.3",
  async ask(env, model, prompt, fetcher, context = {}) {
    const payload = await postJson(
      fetcher,
      "https://api.meta.ai/v1/responses",
      { authorization: `Bearer ${env.AI_VISIBILITY_META_API_KEY}` },
      { model, instructions: context.system || SYSTEM_HINT, input: prompt, tools: [{ type: "web_search" }] }
    );
    return parseOpenAi(payload);
  }
};

ENGINES.brave = {
  keys: ["BRAVE_SEARCH_API_KEY"],
  modelVar: "",
  defaultModel: "brave-web-search",
  async ask(env, _model, prompt, fetcher, context = {}) {
    const params = new URLSearchParams({ q: cleanText(prompt, 400), count: "10", safesearch: "moderate" });
    const country = askedCountry(context) || cleanText(env.BRAVE_SEARCH_COUNTRY, 2).toUpperCase();
    if (/^[A-Z]{2}$/.test(country)) params.set("country", country);
    const response = await fetcher(`https://api.search.brave.com/res/v1/web/search?${params}`, {
      headers: { accept: "application/json", "x-subscription-token": env.BRAVE_SEARCH_API_KEY },
      signal: AbortSignal.timeout(TIMEOUT_MS)
    });
    const payload = await response.json().catch(() => null);
    if (!response.ok || !payload) throw new EngineError(`HTTP ${response.status}`, response.status, { vendor: true });
    return parseBrave(payload);
  }
};

/** @type {Record<string, JudgeDefinition>} */
const JUDGES = {
  openai: {
    modelVar: "AI_VISIBILITY_JUDGE_OPENAI_MODEL",
    defaultModel: "gpt-5-mini",
    async ask(env, model, { system, user }, fetcher) {
      const payload = await postJson(
        fetcher,
        "https://api.openai.com/v1/responses",
        { authorization: `Bearer ${env.AI_VISIBILITY_OPENAI_API_KEY}` },
        { model, instructions: system, input: user, store: false }
      );
      return parseOpenAi(payload).text;
    }
  },
  gemini: {
    modelVar: "AI_VISIBILITY_JUDGE_GEMINI_MODEL",
    defaultModel: "gemini-3.5-flash-lite",
    async ask(env, model, { system, user }, fetcher) {
      const payload = await postJson(
        fetcher,
        `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
        { "x-goog-api-key": env.AI_VISIBILITY_GEMINI_API_KEY },
        {
          systemInstruction: { parts: [{ text: system }] },
          contents: [{ role: "user", parts: [{ text: user }] }],
          generationConfig: { responseMimeType: "application/json" }
        }
      );
      return parseGemini(payload).text;
    }
  },
  anthropic: {
    modelVar: "AI_VISIBILITY_JUDGE_ANTHROPIC_MODEL",
    defaultModel: "claude-haiku-5-5",
    async ask(env, model, { system, user }, fetcher) {
      const payload = await postJson(
        fetcher,
        "https://api.anthropic.com/v1/messages",
        { "x-api-key": env.AI_VISIBILITY_ANTHROPIC_API_KEY, "anthropic-version": "2023-06-01" },
        { model, max_tokens: 1024, system, messages: [{ role: "user", content: user }] }
      );
      return parseAnthropic(payload).text;
    }
  },
  xai: {
    modelVar: "AI_VISIBILITY_JUDGE_XAI_MODEL",
    defaultModel: "grok-4.7",
    async ask(env, model, { system, user }, fetcher) {
      const payload = await postJson(
        fetcher,
        "https://api.x.ai/v1/responses",
        { authorization: `Bearer ${env.AI_VISIBILITY_XAI_API_KEY}` },
        { model, instructions: system, input: user, store: false }
      );
      return parseOpenAi(payload).text;
    }
  }
};

ENGINES[AI_MODE_ENGINE] = {
  keys: ["DATAFORSEO_LOGIN", "DATAFORSEO_PASSWORD"],
  modelVar: "",
  defaultModel: "google-ai-mode",
  async ask(env, model, prompt, fetcher, context = {}) {
    const auth = btoa(`${String(env.DATAFORSEO_LOGIN).trim()}:${String(env.DATAFORSEO_PASSWORD).trim()}`);
    const location = cleanText(context.location, 120);
    const market = context.market || null;
    const response = await fetcher(AI_MODE_URL, {
      method: "POST",
      headers: { authorization: `Basic ${auth}`, "content-type": "application/json" },
      body: JSON.stringify([
        {
          keyword: cleanText(prompt, 700),
          language_code: market?.languageCode || "en",
          device: "desktop",
          ...(location ? { location_name: location } : { location_code: market?.locationCode || 2840 })
        }
      ]),
      signal: AbortSignal.timeout(TIMEOUT_MS)
    });
    const payload = await response.json().catch(() => null);
    const task = payload?.tasks?.[0];
    if (!response.ok || !task || Number(task.status_code) !== 20000) {
      throw new EngineError(
        Number(task?.status_code) === 40501
          ? `Google AI Mode doesn't know the place "${location}". Write it as City,Region,Country.`
          : `Google AI Mode answered ${task?.status_code || response.status}`,
        response.status
      );
    }
    const answer = parseDataForSeoAiMode(payload);
    return withFollowUps(
      {
        text: answer.text,
        citations: answer.references.map((ref) => ({ url: ref.url, title: ref.title || "" })),
        model: model || "google-ai-mode"
      },
      dataForSeoFollowUps(payload)
    );
  }
};

/** @param {Partial<Env>} env @returns {{ key: string, model: string } | null} */
export function judgeEngine(env) {
  const key = JUDGE_ORDER.find((name) => filled(env, ENGINES[name].keys) && !engineHealth.off.has(name));
  return key
    ? {
        key,
        model:
          cleanText(/** @type {Record<string, unknown>} */ (env)[JUDGES[key].modelVar], 80) || JUDGES[key].defaultModel
      }
    : null;
}

/** @param {any} env
 * @param {any} judge
 * @param {any} prompt
 * @param {any} [fetcher]
 * @param {{ allowance?: any, charged?: boolean }} [billing] the customer allowance that pays for the call
 */
export function askJudge(env, judge, prompt, fetcher = safeFetch, billing = {}) {
  const definition = JUDGES[judge?.key];
  if (!definition) return Promise.reject(new EngineError(`Unknown judge ${judge?.key}`));
  return definition.ask(env, judge.model, prompt, meteredAiFetch(env, "ai-visibility-judge", fetcher, billing));
}

/** @param {Partial<Env>} env */
export function engineStatus(env) {
  return ENGINE_KEYS.map((key) => ({
    key,
    on: filled(env, ENGINES[key].keys) || scrapedEngine(env, key) || respondedEngine(env, key),
    ...(scrapedEngine(env, key) ? { scraped: true } : {}),
    ...(respondedEngine(env, key) && !filled(env, ENGINES[key].keys) ? { relayed: true } : {}),
    optIn: OPT_IN_ENGINES.has(key),
    secrets: ENGINES[key].keys,
    model:
      cleanText(/** @type {Record<string, unknown>} */ (env)[ENGINES[key].modelVar], 80) || ENGINES[key].defaultModel
  }));
}

const MEASURED_DAYS = 14;
const MEASURED_MIN_ANSWERS = 5;

/** @param {string} served @param {string} configured @returns {boolean} */
const sameModel = (served, configured) =>
  Boolean(served && configured) && (served.startsWith(configured) || configured.startsWith(served));

/** @param {any} env
 * @param {number} [now]
 * @returns {Promise<Record<string, Array<{ model: string, answers: number, usd: number }>>>} the average real cost
 *   of the AI visibility answers each engine gave in the last two weeks, by served model, from the AI call log */
export async function recentAnswerCosts(env, now = Date.now()) {
  if (!env?.WAITLIST_DB) return {};
  const since = new Date(now - MEASURED_DAYS * 86_400_000).toISOString().slice(0, 10);
  const rows = await env.WAITLIST_DB.prepare(
    `SELECT provider, model, COUNT(*) AS answers, AVG(usd) AS usd FROM ai_call_log WHERE feature = 'ai-visibility' AND
      outcome = 'ok' AND day >= ? GROUP BY provider, model`
  )
    .bind(since)
    .all()
    .catch(() => null);
  /** @type {Record<string, Array<{ model: string, answers: number, usd: number }>>} */
  const out = {};
  for (const row of rows?.results || [])
    (out[/** @type {string} */ (row.provider)] ||= []).push({
      model: String(row.model || ""),
      answers: Number(row.answers) || 0,
      usd: Number(row.usd) || 0
    });
  return out;
}

/** @param {{ key: string, model: string }} engine @param {Record<string, Array<{ model: string, answers: number, usd: number }>>} measured
 * @returns {number | null}
 */
function directAnswerCost(engine, measured) {
  const seen = (measured[engine.key] || []).filter((row) => sameModel(row.model, engine.model));
  const answers = seen.reduce((sum, row) => sum + row.answers, 0);
  if (answers >= MEASURED_MIN_ANSWERS)
    return Number((seen.reduce((sum, row) => sum + row.usd * row.answers, 0) / answers).toFixed(4));
  return typicalAnswerCostUsd(engine.key, engine.model);
}

/** @param {any} env
 * @param {{ queued?: boolean, measured?: Record<string, Array<{ model: string, answers: number, usd: number }>> }}
 *   [options] queued: scheduled answers that go through the answer scraper's queue. measured: recentAnswerCosts, so
 *   an engine asked through its API is quoted at what its answers really cost lately, and at the configured model's
 *   list price for a typical answer until enough have been measured. */
export function answerUnitCosts(env, { queued = false, measured = {} } = {}) {
  /** @type {Record<string, number>} */
  const costs = { ...PROVIDER_UNIT_COST_USD };
  for (const engine of engineStatus(env)) {
    const usd = directAnswerCost(engine, measured);
    if (usd !== null) costs[engine.key] = usd;
  }
  for (const key of Object.keys(SCRAPED_ENGINES)) {
    if (!scrapedEngine(env, key)) continue;
    if (queued) costs[key] = QUEUED_ANSWER_COST_USD;
    else if (!filled(env, ENGINES[key].keys)) costs[key] = LIVE_SCRAPED_COST_USD;
  }
  for (const key of Object.keys(RESPONSE_ENGINES)) {
    if (respondedEngine(env, key) && !filled(env, ENGINES[key].keys)) costs[key] = LLM_RESPONSE_COST_USD;
  }
  return costs;
}

/** @param {Partial<Env>} env @param {{ withOptIn?: boolean }} [options] @returns {Array<{ key: string, model: string, optIn?: boolean }>} */
export function configuredEngines(env, { withOptIn = false } = {}) {
  return engineStatus(env)
    .filter((engine) => engine.on && (withOptIn || !engine.optIn))
    .map(({ key, model, optIn }) => ({ key, model, ...(optIn ? { optIn } : {}) }));
}

/** @type {Record<string, string>} */
const ENGINE_NAMES = { ...PROVIDER_LABELS, brave: "Brave Search" };

/** @description Statuses that mean the engine can't answer until someone acts: a bad or revoked key (401, 403) or an account
 * out of credit (402). Rate limits and outages pass on their own, so they don't take an engine off. */
const UNPAID_STATUSES = new Set([401, 402, 403]);
const HEALTH_TTL_MS = 10 * 60_000;
const HEALTH_LOOKBACK_DAYS = 14;
const HEALTH_TIMEOUT_MS = 800;
/** @type {{ at: number, off: Map<string, { status: number, at: string }> }} */
let engineHealth = { at: 0, off: new Map() };

/** @description Reads, at most every ten minutes per isolate, which engines' latest AI visibility call failed for a
 * bad key or no credit, so public copy and new sites leave them out until a call succeeds again.
 * @param {any} env
 * @param {number} [now]
 * @returns {Promise<Map<string, { status: number, at: string }>>} engine key to its failing call */
export async function refreshEngineHealth(env, now = Date.now()) {
  if (now - engineHealth.at < HEALTH_TTL_MS || !env?.WAITLIST_DB) return engineHealth.off;
  const since = new Date(now - HEALTH_LOOKBACK_DAYS * 86_400_000).toISOString().slice(0, 10);
  /** @type {ReturnType<typeof setTimeout> | undefined} */
  let timer;
  const rows = /** @type {D1Result<Record<string, unknown>> | null} */ (
    await Promise.race([
      Promise.resolve()
        .then(() =>
          env.WAITLIST_DB.prepare(
            `SELECT provider, status, at FROM ai_call_log WHERE id IN (SELECT MAX(id) FROM ai_call_log WHERE feature =
            'ai-visibility' AND day >= ? GROUP BY provider)`
          )
            .bind(since)
            .all()
        )
        .catch(() => null),
      new Promise((resolve) => {
        timer = setTimeout(() => resolve(null), HEALTH_TIMEOUT_MS);
      })
    ])
  );
  clearTimeout(timer);
  if (!rows) {
    engineHealth = { at: now, off: engineHealth.off };
    return engineHealth.off;
  }
  /** @type {Map<string, { status: number, at: string }>} */
  const off = new Map();
  for (const row of rows.results || [])
    if (UNPAID_STATUSES.has(Number(row.status)))
      off.set(String(row.provider), { status: Number(row.status), at: String(row.at || "") });
  engineHealth = { at: now, off };
  return off;
}

/** @returns {Map<string, { status: number, at: string }>} the engines last seen failing for a key or credit */
export const enginesOff = () => engineHealth.off;

/** @param {any} env @param {{ withOptIn?: boolean }} [options] @returns {Array<{ key: string, model: string, optIn?: boolean }>} the
 * switched-on engines whose last call didn't fail for a bad key or no credit */
export function answeringEngines(env, options = {}) {
  return configuredEngines(env, options).filter((engine) => !engineHealth.off.has(engine.key));
}

/** @description For tests: forget what refreshEngineHealth read. */
export function resetEngineHealth() {
  engineHealth = { at: 0, off: new Map() };
}

/** @param {string} key @returns {string} */
export const engineName = (key) => ENGINE_NAMES[key] || key;

/** @returns {string} the engines AI visibility tracking asks right now, like "ChatGPT, Claude and Gemini"; empty
 * while no engine key is set, so public copy never names an engine that is off.
 * @param {any} env */
export function trackedEnginesText(env) {
  const names = answeringEngines(env).map((engine) => engineName(engine.key));
  return names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
}

/** @param {any} env
 * @param {any} engine
 * @param {string} prompt
 * @param {any} [fetcher]
 * @param {Record<string, any>} [context] owner and plan charge scraped answers to that customer; allowance charges a
 * direct engine call's real cost to it; charged marks a call the caller already took from the customer's allowance.
 */
export function askEngine(env, engine, prompt, fetcher = safeFetch, context = {}) {
  const definition = ENGINES[engine.key];
  if (!definition) return Promise.reject(new EngineError(`Unknown engine ${engine.key}`));
  const billing = { allowance: context.allowance || null, charged: Boolean(context.charged) };
  return definition.ask(env, engine.model, prompt, meteredAiFetch(env, "ai-visibility", fetcher, billing), context);
}

const ENGINE_ALERT_MIN_FAILED = 5;
const ENGINE_ALERT_SHARE = 0.25;

/** @description One alert per switched-on engine whose latest AI visibility call failed for no credit or a bad key.
 * It stays open until a call succeeds, unlike the 24-hour error share, which goes quiet between weekly checks.
 * @param {any} env
 * @param {number} [now]
 * @returns {Promise<Array<{ key: string, line: string }>>} */
export async function aiEngineUnpaidAlerts(env, now = Date.now()) {
  resetEngineHealth();
  const off = await refreshEngineHealth(env, now);
  const on = new Set(configuredEngines(env, { withOptIn: true }).map((engine) => engine.key));
  return [...off]
    .filter(([key]) => on.has(key))
    .map(([key, failure]) => ({
      key: `ai-engine-unpaid:${key}`,
      line: `AI visibility engine ${engineName(key)} can't answer: its last call${failure.at ? ` (${failure.at.slice(0, 10)})` : ""} got HTTP ${failure.status}, ${failure.status === 402 ? "the account is out of credit" : "the key was refused"}. It is left out of public copy, new sites and judging until a call succeeds. ${failure.status === 402 ? "Top up its credit" : "Replace its key"}.`
    }));
}

/** @param {{ WAITLIST_DB: any }} env @param {number} [now] @returns {Promise<{ key: string, line: string }[]>} one
 * ops alert per engine whose answers failed on the provider's side for at least a quarter of the last day's questions */
export async function aiEngineErrorAlerts(env, now = Date.now()) {
  const vendorTexts = Object.values(ENGINE_FAILURE_TEXT);
  const rows = await env.WAITLIST_DB.prepare(
    `SELECT provider, COUNT(*) AS asked, SUM(CASE WHEN error IN (${vendorTexts.map(() => "?").join(", ")}) OR error
      LIKE 'HTTP %' OR error LIKE 'Answer scraper returned%' THEN 1 ELSE 0 END) AS failed FROM ai_visibility_samples
      WHERE created_at >= ? GROUP BY provider`
  )
    .bind(...vendorTexts, new Date(now - 24 * 60 * 60 * 1000).toISOString())
    .all();
  return (rows.results || [])
    .map((/** @type {any} */ row) => ({
      engine: String(row.provider),
      asked: Number(row.asked) || 0,
      failed: Number(row.failed) || 0
    }))
    .filter(
      (/** @type {any} */ row) => row.failed >= ENGINE_ALERT_MIN_FAILED && row.failed >= row.asked * ENGINE_ALERT_SHARE
    )
    .map((/** @type {any} */ row) => ({
      key: `ai-engine-errors:${row.engine}`,
      line: `AI visibility engine ${row.engine}: ${row.failed} of ${row.asked} answers failed on the provider's side in the last 24 hours. Check its key, credit and status page.`
    }));
}
