import { AI_VISIBILITY_LIMITS, analyzeAnswer, normalizeHost } from "../../shared/ai-visibility.js";
import { aiUsage, estimateAiCostUsd, maxAiCostUsd } from "../../shared/ai-pricing.js";
import { safeFetch } from "../../shared/url-safety.js";
import { anthropicAnswerBody, askEngine } from "../lib/ai-answer-engines.js";
import { adminAccessStatus, adminDeniedJson, logAdminAction } from "../lib/auth.js";
import { jsonNoStore } from "../lib/http.js";
import { checkQuotaSet } from "../lib/security.js";
import { meteredAiFetch } from "../lib/spend-budget.js";
import { cleanText, dayWindow } from "../lib/text.js";
import { body, parseJsonBody, text, z } from "../lib/validation.js";

export const COMPARE_MODELS = Object.freeze(["claude-opus-5-5", "claude-sonnet-5-6", "claude-haiku-5-5"]);
export const COMPARE_LIMITS = Object.freeze({ prompts: 5, models: 3, capUsd: 1, perDay: 5 });
export const COMPARE_FEATURE = "ai-visibility-compare";

const CAP_NOTE = `Not asked: the next answer could have taken this comparison past its $${COMPARE_LIMITS.capUsd} cap.`;

const CompareBody = body({
  brand: text(AI_VISIBILITY_LIMITS.nameLength),
  domain: text(253),
  prompts: z.array(z.unknown()).nullish(),
  models: z.array(z.unknown()).nullish()
});

const round = (/** @type {unknown} */ value, places = 4) => Number((Number(value) || 0).toFixed(places));
const percent = (/** @type {number} */ part, /** @type {number} */ whole) =>
  whole ? Math.round((part / whole) * 100) : null;

/** @param {Record<string, any>} input
 * @returns {{ error: string } | { brand: string, domain: string, prompts: string[], models: string[] }}
 */
export function compareRequest(input) {
  const brand = cleanText(input.brand, AI_VISIBILITY_LIMITS.nameLength);
  const domain = normalizeHost(input.domain);
  if (!brand) return { error: "Enter the brand name to look for in the answers." };
  if (!domain || !domain.includes(".")) return { error: "Enter the brand's domain, like example.com." };
  const prompts = (input.prompts || [])
    .map((/** @type {unknown} */ prompt) => cleanText(prompt, AI_VISIBILITY_LIMITS.promptLength))
    .filter(Boolean);
  if (!prompts.length) return { error: "Add at least one prompt." };
  if (prompts.length > COMPARE_LIMITS.prompts)
    return { error: `Compare up to ${COMPARE_LIMITS.prompts} prompts at a time.` };
  const models = [...new Set((input.models || []).map((/** @type {unknown} */ model) => String(model ?? "").trim()))];
  const unknown = models.filter((model) => !COMPARE_MODELS.includes(model));
  if (unknown.length)
    return { error: `${unknown.join(", ")} can't be compared. Pick from ${COMPARE_MODELS.join(", ")}.` };
  if (!models.length) return { error: "Pick at least one model." };
  if (models.length > COMPARE_LIMITS.models)
    return { error: `Compare up to ${COMPARE_LIMITS.models} models at a time.` };
  return { brand, domain, prompts, models };
}

/** @param {any} fetcher
 * @param {{ payload: any }} seen
 */
function tapped(fetcher, seen) {
  return async (/** @type {string} */ input, /** @type {RequestInit} */ init) => {
    const response = await fetcher(input, init);
    if (response?.ok && typeof response.clone === "function")
      seen.payload = await response
        .clone()
        .json()
        .catch(() => null);
    return response;
  };
}

/** @param {Env} env
 * @param {string} model
 * @param {string} prompt
 * @param {{ brand: { name: string, host: string }, competitors: never[] }} site
 * @param {typeof import("../../shared/url-safety.js").safeFetch} fetcher */
async function askOne(env, model, prompt, site, fetcher) {
  const seen = { payload: /** @type {{ model?: string } | null} */ (null) };
  const metered = meteredAiFetch(env, COMPARE_FEATURE, tapped(fetcher, seen));
  const started = Date.now();
  let answer = null;
  let error = "";
  try {
    answer = await askEngine(env, { key: "anthropic", model }, prompt, metered);
    if (!String(answer?.text || "").trim()) error = "The model sent back an empty answer.";
  } catch (caught) {
    error = cleanText(/** @type {Error} */ (caught)?.message || "The model call failed.", 200);
  }
  const latencyMs = Date.now() - started;
  const usage = seen.payload ? aiUsage("anthropic", seen.payload) : { input: 0, output: 0, searches: 0 };
  const costUsd = seen.payload
    ? round(estimateAiCostUsd("anthropic", seen.payload.model || model, seen.payload), 6)
    : 0;
  const tokens = { input: Math.round(usage.input), output: Math.round(usage.output), searches: usage.searches };
  if (error) return { model, status: "failed", error, latencyMs, tokens, costUsd };
  const scored = analyzeAnswer(answer, site);
  return {
    model,
    servedModel: answer.model || "",
    status: "answered",
    mentioned: scored.mentioned,
    position: scored.position,
    citedDomains: scored.citedHosts,
    ownDomainCited: scored.cited,
    answerLength: String(answer.text).length,
    excerpt: cleanText(answer.text, AI_VISIBILITY_LIMITS.answerExcerpt),
    latencyMs,
    tokens,
    costUsd
  };
}

/** @param {Env} env
 * @param {{ brand: string, domain: string, prompts: string[], models: string[] }} request
 * @param {any} [fetcher]
 * @returns {Promise<{ rows: { prompt: string, answers: any[] }[], spentUsd: number, stopped: boolean }>} each prompt
 * asked on each model, one prompt at a time across the models; before each ask the money already spent plus the
 * dearest this answer could cost (its request priced at the full output and search allowance, or the dearest answer
 * this model has given so far if that is more) must fit the cap, and once one doesn't no further question is asked.
 */
export async function compareAnswerModels(env, request, fetcher = safeFetch) {
  const site = { brand: { name: request.brand, host: request.domain }, competitors: [] };
  const dearest = Object.fromEntries(request.models.map((model) => [model, 0]));
  const rows = [];
  let spentUsd = 0;
  let stopped = false;
  for (const prompt of request.prompts) {
    let committed = 0;
    const asks = request.models.map((model) => {
      if (stopped) return Promise.resolve({ model, status: "skipped", error: CAP_NOTE });
      const bodyText = JSON.stringify(anthropicAnswerBody(model, prompt));
      const estimate = Math.max(maxAiCostUsd("anthropic", model, bodyText), dearest[model]);
      if (spentUsd + committed + estimate > COMPARE_LIMITS.capUsd + 1e-9) {
        stopped = true;
        return Promise.resolve({ model, status: "skipped", error: CAP_NOTE });
      }
      committed += estimate;
      return askOne(env, model, prompt, site, fetcher);
    });
    const answers = await Promise.all(asks);
    for (const answer of /** @type {{ model: string, costUsd?: number }[]} */ (answers)) {
      spentUsd += answer.costUsd || 0;
      if (answer.costUsd) dearest[answer.model] = Math.max(dearest[answer.model], answer.costUsd);
    }
    rows.push({ prompt, answers });
  }
  return { rows, spentUsd: round(spentUsd, 6), stopped };
}

/** @param {{ prompt: string, answers: any[] }[]} rows
 * @param {string[]} models in the order picked; the first is the one the others are measured against
 */
export function compareSummary(rows, models) {
  const [first] = models;
  return models.map((model) => {
    const pairs = rows.map((row) => ({
      own: row.answers.find((answer) => answer.model === model),
      base: row.answers.find((answer) => answer.model === first)
    }));
    const asked = pairs.map((pair) => pair.own).filter((answer) => answer && answer.status !== "skipped");
    const answered = asked.filter((answer) => answer.status === "answered");
    const both = pairs.filter((pair) => pair.own?.status === "answered" && pair.base?.status === "answered");
    const costUsd = asked.reduce((sum, answer) => sum + (answer.costUsd || 0), 0);
    return {
      model,
      answered: answered.length,
      failed: asked.length - answered.length,
      mentionRate: percent(answered.filter((answer) => answer.mentioned).length, answered.length),
      ownCitationRate: percent(answered.filter((answer) => answer.ownDomainCited).length, answered.length),
      avgCitedDomains: answered.length
        ? round(answered.reduce((sum, answer) => sum + answer.citedDomains.length, 0) / answered.length, 2)
        : null,
      mentionAgreement: percent(both.filter((pair) => pair.own.mentioned === pair.base.mentioned).length, both.length),
      avgLatencyMs: answered.length
        ? Math.round(answered.reduce((sum, answer) => sum + answer.latencyMs, 0) / answered.length)
        : null,
      costUsd: round(costUsd, 6),
      costPerAnswerUsd: answered.length ? round(costUsd / answered.length, 6) : null
    };
  });
}

/** @param {Request} request
 * @param {Env} env
 * @param {any} [fetcher]
 */
export async function compareModelsAdmin(request, env, fetcher = safeFetch) {
  const admin = await adminAccessStatus(request, env, "compare-answer-models");
  if (!admin.ok) return adminDeniedJson(admin);
  const parsed = await parseJsonBody(request, CompareBody);
  if (parsed.error) return jsonNoStore(parsed.error, 400);
  const asked = compareRequest(parsed.data);
  if ("error" in asked) return jsonNoStore({ error: asked.error }, 400);
  if (!String(env.AI_VISIBILITY_ANTHROPIC_API_KEY || "").trim())
    return jsonNoStore({ error: "Set AI_VISIBILITY_ANTHROPIC_API_KEY to compare Claude models." }, 503);
  const day = dayWindow(new Date());
  const quota = await checkQuotaSet(env, [
    {
      bucket: `admin-model-compare:${day.key}`,
      limit: COMPARE_LIMITS.perDay,
      windowStart: day.key,
      resetAt: day.resetAt,
      error: `Model comparisons are limited to ${COMPARE_LIMITS.perDay} a day. Try again tomorrow.`
    }
  ]);
  if (!quota.ok) return jsonNoStore({ error: quota.error, resetAt: quota.resetAt }, 429);
  const result = await compareAnswerModels(env, asked, fetcher);
  await logAdminAction(
    request,
    env,
    "compare-answer-models",
    true,
    admin.actorEmail,
    `${asked.domain}: ${asked.prompts.length} prompt(s) on ${asked.models.join(", ")}, $${result.spentUsd.toFixed(4)}`
  );
  return jsonNoStore({
    ok: true,
    brand: asked.brand,
    domain: asked.domain,
    models: asked.models,
    capUsd: COMPARE_LIMITS.capUsd,
    spentUsd: result.spentUsd,
    stopped: result.stopped,
    results: result.rows,
    summary: compareSummary(result.rows, asked.models)
  });
}
