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
/** @param {any} payload DataForSEO's JSON */
const firstResult = (payload) => payload?.tasks?.[0]?.result?.[0] || null;

/** @param {string} mode @param {unknown} value */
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

/** @param {any} payload DataForSEO's JSON */
export const parseAmazonKeywords = (payload) => parseKeywordList(payload);

/** @param {any} payload DataForSEO's JSON @param {unknown} [seed] */
export function parseYoutubeSuggestions(payload, seed = "") {
  const seen = new Set([String(seed).trim().toLowerCase()]);
  return (firstResult(payload)?.items || [])
    .map((/** @type {{ suggestion?: unknown } | null} */ item) =>
      String(item?.suggestion || "")
        .replace(/\s+/g, " ")
        .trim()
        .slice(0, 200)
    )
    .filter(
      (/** @type {string} */ keyword) => keyword && !seen.has(keyword.toLowerCase()) && seen.add(keyword.toLowerCase())
    )
    .slice(0, RESEARCH_ROWS)
    .map((/** @type {string} */ keyword, /** @type {number} */ index) => ({
      keyword,
      order: index + 1,
      monthly: null
    }));
}

/** @param {any} payload DataForSEO's JSON */
export function parseAppKeywords(payload) {
  const seen = new Set();
  /** @type {{ keyword: string, monthly: number | null, position: number | null, title: string }[]} */
  const rows = [];
  for (const item of firstResult(payload)?.items || []) {
    const keyword = String(item?.keyword_data?.keyword || "")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 200);
    if (!keyword || seen.has(keyword.toLowerCase())) continue;
    seen.add(keyword.toLowerCase());
    const serp = item?.ranked_serp_element?.serp_item || {};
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
