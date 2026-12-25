/** @type {Readonly<Record<string, ReadonlyArray<[RegExp, number, number]>>>} */
const PER_MILLION = Object.freeze({
  anthropic: [
    [/^claude-haiku-5/, 0.1, 0.5],
    [/^claude-haiku/, 1, 5],
    [/^claude-sonnet-5/, 2, 10],
    [/^claude-sonnet/, 3, 15],
    [/^claude-opus-5-[56]/, 4, 20],
    [/^claude-opus/, 5, 25],
    [/^claude-(fable|mythos)-5-2/, 8, 40],
    [/^claude-(fable|mythos)/, 10, 50],
    [/./, 10, 50]
  ],
  openai: [
    [/nano/, 0.05, 0.4],
    [/mini/, 0.25, 2],
    [/^gpt-5/, 1.25, 10],
    [/./, 2.5, 10]
  ],
  perplexity: [
    [/sonar-pro|sonar-reasoning/, 3, 15],
    [/sonar/, 1, 1],
    [/./, 3, 15]
  ],
  meta: [
    [/muse-spark/, 1.25, 4.25],
    [/./, 1.25, 4.25]
  ],
  xai: [
    [/fast|mini/, 0.3, 1],
    [/./, 3, 15]
  ],
  gemini: [
    [/3\.\d+-flash-lite/, 0.3, 2.5],
    [/3\.8-flash/, 0.75, 3.75],
    [/flash-lite/, 0.1, 0.4],
    [/flash/, 0.3, 2.5],
    [/./, 1.25, 10]
  ]
});

/** @type {Readonly<Record<string, number>>} */
const SEARCH_USD = Object.freeze({
  anthropic: 0.01,
  openai: 0.01,
  perplexity: 0.005,
  gemini: 0.035,
  meta: 0.0025,
  xai: 0.025
});

/** @type {Readonly<Record<string, number>>} */
const PER_CALL_USD = Object.freeze({ brave: 0.005 });

export const AI_PROVIDER_HOSTS = Object.freeze({
  "api.search.brave.com": "brave",
  "api.anthropic.com": "anthropic",
  "api.openai.com": "openai",
  "api.perplexity.ai": "perplexity",
  "generativelanguage.googleapis.com": "gemini",
  "api.meta.ai": "meta",
  "api.x.ai": "xai"
});

/** @param {unknown} value @returns {number} */
const count = (value) => Math.max(0, Number(value) || 0);

/** @param {string} provider @param {any} payload
 * @returns {{ input: number, output: number, searches: number, reportedUsd?: number | null }}
 */
export function aiUsage(provider, payload) {
  const usage = payload?.usage || {};
  if (provider === "anthropic") {
    return {
      input:
        count(usage.input_tokens) +
        count(usage.cache_creation_input_tokens) * 1.25 +
        count(usage.cache_read_input_tokens) * 0.1,
      output: count(usage.output_tokens),
      searches: count(usage.server_tool_use?.web_search_requests)
    };
  }
  if (provider === "openai" || provider === "meta" || provider === "xai") {
    return {
      input: count(usage.input_tokens),
      output: count(usage.output_tokens),
      searches: (Array.isArray(payload?.output) ? payload.output : []).filter(
        (/** @type {any} */ item) => item?.type === "web_search_call"
      ).length
    };
  }
  if (provider === "perplexity") {
    return {
      input: count(usage.input_tokens ?? usage.prompt_tokens),
      output: count(usage.output_tokens ?? usage.completion_tokens),
      searches: 1,
      reportedUsd: Number.isFinite(Number(usage.cost?.total_cost)) ? count(usage.cost.total_cost) : null
    };
  }
  if (provider === "gemini") {
    const meta = payload?.usageMetadata || {};
    return {
      input: count(meta.promptTokenCount),
      output: count(meta.candidatesTokenCount) + count(meta.thoughtsTokenCount),
      searches: payload?.candidates?.[0]?.groundingMetadata ? 1 : 0
    };
  }
  if (provider === "brave") return { input: 0, output: 0, searches: 1 };
  return { input: 0, output: 0, searches: 0 };
}

/** @param {string} provider @param {unknown} model @param {{ input?: unknown, output?: unknown, searches?: unknown }} usage
 * @returns {number}
 */
export function priceAiUsageUsd(provider, model, usage) {
  if (PER_CALL_USD[provider] !== undefined) return PER_CALL_USD[provider];
  const table = PER_MILLION[provider];
  if (!table) return 0;
  const [, inputPrice, outputPrice] = /** @type {[RegExp, number, number]} */ (
    table.find(([pattern]) => pattern.test(String(model || "")))
  );
  return (
    (count(usage.input) * inputPrice + count(usage.output) * outputPrice) / 1_000_000 +
    count(usage.searches) * (SEARCH_USD[provider] || 0)
  );
}

/** @type {{ input: number, output: number, searches: number }} the token use of one typical AI visibility answer
 * that searches the web: the question plus the search results read, a written answer, and two searches. Used only
 * until real answers for that model have been measured. */
export const TYPICAL_ANSWER_USAGE = Object.freeze({ input: 12_000, output: 1_000, searches: 2 });

/** @param {string} provider
 * @param {string} model
 * @returns {number | null} what one typical answer costs at the model's list price, or null for an engine that is
 *   not priced by tokens */
export function typicalAnswerCostUsd(provider, model) {
  if (!PER_MILLION[provider]) return null;
  const searches = provider === "perplexity" ? 1 : TYPICAL_ANSWER_USAGE.searches;
  return Number(priceAiUsageUsd(provider, model, { ...TYPICAL_ANSWER_USAGE, searches }).toFixed(4));
}

/** @param {string} provider @param {unknown} model @param {any} payload @returns {number} */
export function estimateAiCostUsd(provider, model, payload) {
  const usage = aiUsage(provider, payload);
  if (usage.reportedUsd !== null && usage.reportedUsd !== undefined) return usage.reportedUsd;
  return priceAiUsageUsd(provider, model, usage);
}

const DEFAULT_MAX_OUTPUT_TOKENS = 8192;
const UNKNOWN_SEARCHES = 5;
const MAX_SEARCH_RESULT_TOKENS = 8_000;

/** @param {any} body @returns {number} */
function maxOutputTokens(body) {
  const value =
    body?.max_tokens ??
    body?.max_output_tokens ??
    body?.max_completion_tokens ??
    body?.generationConfig?.maxOutputTokens ??
    body?.generation_config?.max_output_tokens;
  return Number.isFinite(Number(value)) && Number(value) > 0 ? Number(value) : DEFAULT_MAX_OUTPUT_TOKENS;
}

/** @param {string} provider @param {any} body @returns {number} */
function maxSearches(provider, body) {
  if (provider === "perplexity") return 1;
  const tools = Array.isArray(body?.tools) ? body.tools : [];
  let searches = 0;
  for (const tool of tools) {
    const type = String(tool?.type || tool?.name || Object.keys(tool || {})[0] || "");
    if (!/search|grounding/i.test(type)) continue;
    const uses = Number(tool?.max_uses);
    searches += Number.isFinite(uses) && uses > 0 ? uses : UNKNOWN_SEARCHES;
  }
  return searches;
}

/** @param {string} provider @param {unknown} model @param {unknown} bodyText @returns {number} */
export function maxAiCostUsd(provider, model, bodyText) {
  const text = String(bodyText || "");
  let body;
  try {
    body = JSON.parse(text || "{}");
  } catch {
    body = null;
  }
  const searches = maxSearches(provider, body);
  const priced = priceAiUsageUsd(provider, model, {
    input: Math.ceil(text.length / 3) + searches * MAX_SEARCH_RESULT_TOKENS,
    output: maxOutputTokens(body),
    searches
  });
  return PER_MILLION[provider] || PER_CALL_USD[provider] !== undefined ? priced : 0;
}

export const BROWSER_USD_PER_HOUR = 0.09;

/** @param {unknown} seconds @returns {number} */
export const browserCostUsd = (seconds) => (count(seconds) / 3600) * BROWSER_USD_PER_HOUR;
