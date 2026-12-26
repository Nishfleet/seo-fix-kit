import { LABS_COST_USD, RESEARCH_ROWS, parseKeywordList } from "./research-data.js";

export const ENGINE_MODES = ["amazon", "youtube", "app_store", "google_play"];
export const APP_MODES = ["app_store", "google_play"];
export const YOUTUBE_SUGGEST_COST_USD = 0.002;

export const ENGINE_LABELS = {
  amazon: "Amazon",
  youtube: "YouTube",
  app_store: "App Store",
  google_play: "Google Play"
};

/** @param {string} mode */
export const engineCost = (mode) => (mode === "youtube" ? YOUTUBE_SUGGEST_COST_USD : LABS_COST_USD);

/** @param {unknown} value */
const num = (value) => {
  const n = Number(value);
  return value !== null && value !== undefined && value !== "" && Number.isFinite(n) ? n : null;
};
/** @typedef {{ suggestion?: unknown, keyword_data?: { keyword?: unknown, keyword_info?: { search_volume?: unknown } },
 *   ranked_serp_element?: { serp_item?: { rank_group?: unknown, title?: unknown } } }} EngineItem */
/** @typedef {{ tasks?: Array<{ result?: Array<{ items?: EngineItem[] | null } | null> | null }> } | null | undefined} EnginePayload */

/** @param {EnginePayload} payload */
const firstResult = (payload) => payload?.tasks?.[0]?.result?.[0] || null;

/** @param {string} mode
 * @param {unknown} value */
export function appIdFrom(mode, value) {
  const text = String(value || "").trim();
  if (mode === "app_store") {
    const found = text.match(/(?:^|\/id|^id)(\d{6,12})(?:\D|$)/);
    return found ? found[1] : "";
  }
  if (mode === "google_play") {
    const fromUrl = text.match(/[?&]id=([A-Za-z][\w.]{2,150})/);
    const id = fromUrl ? fromUrl[1] : text;
    return /^[A-Za-z][\w]*(\.[A-Za-z_][\w]*)+$/.test(id) && id.length <= 150 ? id : "";
  }
  return "";
}

/** @param {Parameters<typeof parseKeywordList>[0]} payload */
export const parseAmazonKeywords = (payload) => parseKeywordList(payload);

/** @param {EnginePayload} payload
 * @param {string} [seed] */
export function parseYoutubeSuggestions(payload, seed = "") {
  const seen = new Set([String(seed).trim().toLowerCase()]);
  return (firstResult(payload)?.items || [])
    .map((item) =>
      String(item?.suggestion || "")
        .replace(/\s+/g, " ")
        .trim()
        .slice(0, 200)
    )
    .filter((keyword) => keyword && !seen.has(keyword.toLowerCase()) && seen.add(keyword.toLowerCase()))
    .slice(0, RESEARCH_ROWS)
    .map((keyword, index) => ({ keyword, order: index + 1, monthly: null }));
}

/** @param {EnginePayload} payload */
export function parseAppKeywords(payload) {
  const seen = new Set();
  const rows = [];
  for (const item of firstResult(payload)?.items || []) {
    const keyword = String(item?.keyword_data?.keyword || "")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 200);
    if (!keyword || seen.has(keyword.toLowerCase())) continue;
    seen.add(keyword.toLowerCase());
    const serp =
      item?.ranked_serp_element?.serp_item ||
      /** @type {{ rank_group?: unknown, title?: unknown }} @description no result page entry */ ({});
    rows.push({
      keyword,
      monthly: num(item?.keyword_data?.keyword_info?.search_volume),
      position: num(serp.rank_group),
      title: String(serp.title || "").slice(0, 200)
    });
  }
  return rows
    .sort((a, b) => (b.monthly ?? -1) - (a.monthly ?? -1) || (a.position ?? 999) - (b.position ?? 999))
    .slice(0, RESEARCH_ROWS);
}
