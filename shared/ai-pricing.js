const PER_MILLION = Object.freeze({
  anthropic: [
    [/^claude-haiku-5/, 0.1, 0.5],
    [/^claude-haiku/, 1, 5],
    [/^claude-sonnet-5/, 2, 10],
    [/^claude-sonnet/, 3, 15],
    [/^claude-opus-5-5/, 4, 20],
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
  gemini: [
    [/3\.\d+-flash-lite/, 0.3, 2.5],
    [/3\.8-flash/, 0.75, 3.75],
    [/flash-lite/, 0.1, 0.4],
    [/flash/, 0.3, 2.5],
    [/./, 1.25, 10]
  ]
});

const SEARCH_USD = Object.freeze({ anthropic: 0.01, openai: 0.01, perplexity: 0.005, gemini: 0.035, meta: 0.0025 });

export const AI_PROVIDER_HOSTS = Object.freeze({
  "api.anthropic.com": "anthropic",
  "api.openai.com": "openai",
  "api.perplexity.ai": "perplexity",
  "generativelanguage.googleapis.com": "gemini",
  "api.meta.ai": "meta"
});

const count = (value) => Math.max(0, Number(value) || 0);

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
  if (provider === "openai" || provider === "meta") {
    return {
      input: count(usage.input_tokens),
      output: count(usage.output_tokens),
      searches: (Array.isArray(payload?.output) ? payload.output : []).filter(
        (item) => item?.type === "web_search_call"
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
  return { input: 0, output: 0, searches: 0 };
}

export function estimateAiCostUsd(provider, model, payload) {
  const usage = aiUsage(provider, payload);
  if (usage.reportedUsd !== null && usage.reportedUsd !== undefined) return usage.reportedUsd;
  const table = PER_MILLION[provider];
  if (!table) return 0;
  const [, inputPrice, outputPrice] = table.find(([pattern]) => pattern.test(String(model || "")));
  return (
    (usage.input * inputPrice + usage.output * outputPrice) / 1_000_000 + usage.searches * (SEARCH_USD[provider] || 0)
  );
}

export const BROWSER_USD_PER_HOUR = 0.09;

export const browserCostUsd = (seconds) => (count(seconds) / 3600) * BROWSER_USD_PER_HOUR;
