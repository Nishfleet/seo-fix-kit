import { registrableDomain } from "./link-graph.js";

export const RESEARCH_ROWS = 100;
export const LABS_COST_USD = Number((0.012 + 0.00012 * RESEARCH_ROWS).toFixed(4));
export const BACKLINKS_SUMMARY_COST_USD = 0.025;
export const BACKLINKS_HISTORY_COST_USD = 0.025;

const num = (value) => {
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
};

const firstResult = (payload) => payload?.tasks?.[0]?.result?.[0] || null;

function keywordRow(data) {
  const info = data?.keyword_info || {};
  const keyword = String(data?.keyword || "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 200);
  if (!keyword) return null;
  return {
    keyword,
    monthly: num(info.search_volume),
    competition: ["LOW", "MEDIUM", "HIGH"].includes(String(info.competition_level))
      ? String(info.competition_level).toLowerCase()
      : null,
    cpc: num(info.cpc),
    difficulty: num(data?.keyword_properties?.keyword_difficulty),
    intent: data?.search_intent_info?.main_intent ? String(data.search_intent_info.main_intent) : null
  };
}

const byVolume = (a, b) => (b.monthly ?? -1) - (a.monthly ?? -1) || a.keyword.localeCompare(b.keyword);

export function parseRelatedKeywords(payload) {
  const items = firstResult(payload)?.items;
  const seen = new Set();
  return (Array.isArray(items) ? items : [])
    .map((item) => keywordRow(item?.keyword_data))
    .filter((row) => row && !seen.has(row.keyword.toLowerCase()) && seen.add(row.keyword.toLowerCase()))
    .sort(byVolume)
    .slice(0, RESEARCH_ROWS);
}

export function parseRankedKeywords(payload) {
  const items = firstResult(payload)?.items;
  const seen = new Set();
  return (Array.isArray(items) ? items : [])
    .map((item) => {
      const row = keywordRow(item?.keyword_data);
      if (!row || seen.has(row.keyword.toLowerCase())) return null;
      seen.add(row.keyword.toLowerCase());
      const serp = item?.ranked_serp_element?.serp_item || {};
      return { ...row, position: num(serp.rank_group), url: String(serp.url || ""), traffic: num(serp.etv) };
    })
    .filter(Boolean)
    .sort(byVolume)
    .slice(0, RESEARCH_ROWS);
}

export function keywordGap(ownRows, rivalRows) {
  const own = new Map(ownRows.map((row) => [row.keyword.toLowerCase(), row]));
  return rivalRows
    .filter((row) => row.position && row.position <= 20)
    .map((row) => ({ ...row, yourPosition: own.get(row.keyword.toLowerCase())?.position ?? null }))
    .filter((row) => !row.yourPosition || row.yourPosition > row.position)
    .sort(byVolume);
}

export function parseBacklinkSummary(payload) {
  const result = firstResult(payload);
  if (!result) return null;
  return {
    target: registrableDomain(`https://${String(result.target || "").replace(/^https?:\/\//, "")}/`) || null,
    rank: num(result.rank),
    backlinks: num(result.backlinks),
    referringDomains: num(result.referring_domains),
    referringMainDomains: num(result.referring_main_domains),
    referringIps: num(result.referring_ips),
    brokenBacklinks: num(result.broken_backlinks),
    spamScore: num(result.backlinks_spam_score),
    firstSeen: result.first_seen ? String(result.first_seen).slice(0, 10) : null
  };
}

export function parseBacklinkHistory(payload) {
  const items = firstResult(payload)?.items;
  return (Array.isArray(items) ? items : [])
    .map((item) => ({
      month: String(item?.date || "").slice(0, 7),
      rank: num(item?.rank),
      backlinks: num(item?.backlinks),
      referringDomains: num(item?.referring_domains),
      newBacklinks: num(item?.new_backlinks),
      lostBacklinks: num(item?.lost_backlinks),
      newReferringDomains: num(item?.new_referring_domains),
      lostReferringDomains: num(item?.lost_referring_domains)
    }))
    .filter((row) => /^\d{4}-\d{2}$/.test(row.month))
    .sort((a, b) => a.month.localeCompare(b.month));
}

export function historyTrend(rows) {
  if (rows.length < 2) return null;
  const first = rows[0];
  const last = rows[rows.length - 1];
  const delta = (field) => (first[field] === null || last[field] === null ? null : last[field] - first[field]);
  return {
    from: first.month,
    to: last.month,
    referringDomains: delta("referringDomains"),
    backlinks: delta("backlinks"),
    newReferringDomains: rows.reduce((sum, row) => sum + (row.newReferringDomains || 0), 0),
    lostReferringDomains: rows.reduce((sum, row) => sum + (row.lostReferringDomains || 0), 0)
  };
}
