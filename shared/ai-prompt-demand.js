export const AI_VOLUME_MAX_KEYWORDS = 50;
export const aiVolumeCostUsd = (count) => Math.round((0.01 + 0.0001 * count) * 10000) / 10000;
export const LLM_MENTION_CALLS = 3;
export const LLM_MENTION_CALL_USD = 0.1;
export const LLM_MENTIONS_COST_USD = LLM_MENTION_CALLS * LLM_MENTION_CALL_USD;
export const LLM_PLATFORMS = Object.freeze({ google: "Google AI Overviews", chat_gpt: "ChatGPT" });
export const CHATGPT_MENTIONS_MARKET = "US";

const DOMAIN = /^(?=.{3,253}$)([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;

export function mentionTarget(value) {
  const text = String(value || "")
    .replace(/\s+/g, " ")
    .trim();
  if (!text) return null;
  const host = text
    .toLowerCase()
    .replace(/^https?:\/\//, "")
    .replace(/^www\./, "")
    .split(/[/?#]/)[0];
  if (DOMAIN.test(host)) return { kind: "domain", value: host, element: { domain: host, include_subdomains: true } };
  const keyword = text.slice(0, 80);
  return keyword.length >= 2 ? { kind: "brand", value: keyword, element: { keyword } } : null;
}

export const mentionPlatform = (value) => (LLM_PLATFORMS[value] ? value : "google");

export function mentionMarket(platform, market) {
  return platform === "chat_gpt" ? CHATGPT_MENTIONS_MARKET : market;
}

const firstResult = (payload) => payload?.tasks?.[0]?.result?.[0] || {};
const count = (value) => (Number.isFinite(Number(value)) ? Number(value) : 0);
const promptKey = (text) =>
  String(text || "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();

export function parseAiVolumes(payload) {
  return (firstResult(payload).items || [])
    .filter((item) => item?.keyword)
    .map((item) => ({
      keyword: promptKey(item.keyword),
      aiSearchVolume: item.ai_search_volume == null ? null : count(item.ai_search_volume),
      monthly: (item.ai_monthly_searches || [])
        .filter((row) => row?.year && row?.month)
        .map((row) => ({ year: row.year, month: row.month, aiSearchVolume: count(row.ai_search_volume) }))
        .sort((a, b) => a.year - b.year || a.month - b.month)
    }));
}

export function withAiVolumes(prompts, volumes) {
  const byKey = new Map((volumes || []).map((row) => [promptKey(row.keyword), row]));
  return (prompts || []).map((text) => {
    const row = byKey.get(promptKey(text));
    return { prompt: text, aiSearchVolume: row?.aiSearchVolume ?? null, monthly: row?.monthly || [] };
  });
}

const metricRows = (rows, limit = 10) =>
  (rows || [])
    .filter((row) => row?.key)
    .map((row) => ({ key: row.key, mentions: count(row.mentions), aiSearchVolume: count(row.ai_search_volume) }))
    .sort((a, b) => b.mentions - a.mentions || a.key.localeCompare(b.key))
    .slice(0, limit);

export function parseLlmMentions({ metrics, pages, newLost }) {
  const aggregated = firstResult(metrics).aggregated_metrics || {};
  return {
    total: {
      mentions: count(aggregated.total?.mentions),
      aiSearchVolume: count(aggregated.total?.ai_search_volume)
    },
    platforms: metricRows(aggregated.platform),
    topSources: metricRows(aggregated.sources_domain),
    brands: metricRows(aggregated.brand_entities_title),
    topPages: (firstResult(pages).items || [])
      .filter((item) => item?.page)
      .slice(0, 10)
      .map((item) => ({
        page: item.page,
        mentions: count(item.total?.mentions),
        aiSearchVolume: count(item.total?.ai_search_volume)
      })),
    newLost: (firstResult(newLost).items || [])
      .filter((item) => item?.date)
      .map((item) => ({
        date: String(item.date).slice(0, 10),
        newMentions: count(item.new_mentions),
        lostMentions: count(item.lost_mentions)
      }))
      .sort((a, b) => a.date.localeCompare(b.date))
  };
}
