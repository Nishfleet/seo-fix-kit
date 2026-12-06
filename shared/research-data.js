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

export const GAP_MAX_COMPETITORS = 5;
export const METRICS_MAX_KEYWORDS = 100;
export const COMPETITOR_ROWS = 20;
export const OVERVIEW_COST_USD = (count) => Number((0.01 + 0.0001 * count).toFixed(4));
export const COMPETITORS_COST_USD = Number((0.01 + 0.0001 * COMPETITOR_ROWS).toFixed(4));
const INTENTS = ["commercial", "transactional", "informational", "navigational"];

export function rankedSize(payload) {
  const result = firstResult(payload);
  if (!result) return null;
  const organic = result.metrics?.organic || {};
  return { keywords: num(organic.count) ?? num(result.total_count), traffic: num(organic.etv) };
}

export function parseKeywordOverview(payload) {
  const items = firstResult(payload)?.items;
  const seen = new Set();
  return (Array.isArray(items) ? items : [])
    .map((item) => keywordRow(item?.keyword_data || item))
    .filter((row) => row && !seen.has(row.keyword.toLowerCase()) && seen.add(row.keyword.toLowerCase()))
    .map((row) => ({
      ...row,
      clickValue: row.monthly !== null && row.cpc !== null ? Math.round(row.monthly * row.cpc) : null
    }))
    .sort(byVolume);
}

export function parseCompetitorDomains(payload, ownDomain = "") {
  const items = firstResult(payload)?.items;
  return (Array.isArray(items) ? items : [])
    .map((item) => {
      const domain = registrableDomain(`https://${String(item?.domain || "").replace(/^https?:\/\//, "")}/`);
      const organic = item?.full_domain_metrics?.organic || item?.metrics?.organic || {};
      return {
        domain,
        sharedKeywords: num(item?.intersections),
        avgPosition: num(item?.avg_position),
        keywords: num(organic.count),
        traffic: num(organic.etv)
      };
    })
    .filter((row) => row.domain && row.domain !== ownDomain)
    .slice(0, COMPETITOR_ROWS);
}

export function brandTokens(domain) {
  const label = String(registrableDomain(`https://${domain}/`) || domain).split(".")[0] || "";
  return [label.replace(/-/g, ""), ...label.split("-")].filter((token) => token.length >= 3);
}

export const isBranded = (keyword, tokens) => {
  const flat = String(keyword)
    .toLowerCase()
    .replace(/[\s-]+/g, "");
  return tokens.some((token) => flat.includes(token));
};

export function multiKeywordGap(ownRows, rivals, { ownDomain = "", limit = RESEARCH_ROWS } = {}) {
  const tokens = [ownDomain, ...rivals.map((rival) => rival.domain)].flatMap(brandTokens);
  const own = new Map(ownRows.map((row) => [row.keyword.toLowerCase(), row]));
  const merged = new Map();
  let branded = 0;
  for (const rival of rivals) {
    for (const row of keywordGap(ownRows, rival.keywords)) {
      if (isBranded(row.keyword, tokens)) {
        branded += 1;
        continue;
      }
      const key = row.keyword.toLowerCase();
      const entry = merged.get(key) || {
        keyword: row.keyword,
        monthly: row.monthly,
        cpc: row.cpc,
        difficulty: row.difficulty,
        intent: INTENTS.includes(row.intent) ? row.intent : null,
        yourPosition: own.get(key)?.position ?? null,
        competitors: []
      };
      entry.competitors.push({ domain: rival.domain, position: row.position, url: row.url });
      merged.set(key, entry);
    }
  }
  const keywords = [...merged.values()]
    .sort((a, b) => b.competitors.length - a.competitors.length || byVolume(a, b))
    .slice(0, limit);
  const groups = [...INTENTS, null]
    .map((intent) => {
      const rows = keywords.filter((row) => row.intent === intent);
      return {
        intent: intent || "unknown",
        count: rows.length,
        monthly: rows.reduce((sum, row) => sum + (row.monthly || 0), 0),
        top: rows.slice(0, 10).map((row) => row.keyword)
      };
    })
    .filter((group) => group.count > 0);
  return { keywords, groups, brandedRemoved: branded };
}
