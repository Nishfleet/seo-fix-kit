import { registrableDomain } from "./link-graph.js";

export const RESEARCH_ROWS = 100;
export const LABS_COST_USD = Number((0.012 + 0.00012 * RESEARCH_ROWS).toFixed(4));
export const BACKLINKS_SUMMARY_COST_USD = 0.025;
export const BACKLINKS_HISTORY_COST_USD = 0.025;

/** @typedef {{ pos_1?: unknown, pos_2_3?: unknown, pos_4_10?: unknown, etv?: unknown, count?: unknown, estimated_paid_traffic_cost?: unknown, is_new?: unknown, is_lost?: unknown }} ProviderMetrics */
/** @typedef {{ organic?: ProviderMetrics | null, paid?: ProviderMetrics | null }} ProviderMetricSet */
/** @typedef {{ keyword?: unknown, keyword_info?: { search_volume?: unknown, competition_level?: unknown, cpc?: unknown } | null, keyword_properties?: { keyword_difficulty?: unknown } | null, search_intent_info?: { main_intent?: unknown } | null }} KeywordData */
/** @typedef {{ rank_group?: unknown, url?: unknown, etv?: unknown, title?: unknown, description?: unknown, estimated_paid_traffic_cost?: unknown }} SerpItem */
/** @typedef {{ target?: unknown, domain?: unknown, rank?: unknown, backlinks?: unknown }} IntersectionSide */
/** @description One row of any DataForSEO list; which fields arrive depends on the endpoint, and none is guaranteed.
 * @typedef {KeywordData & {
 *   keyword_data?: KeywordData | null, ranked_serp_element?: { serp_item?: SerpItem | null } | null,
 *   metrics?: ProviderMetricSet | null, full_domain_metrics?: ProviderMetricSet | null,
 *   page_address?: unknown, year?: unknown, month?: unknown, date?: unknown, domain?: unknown, target?: unknown,
 *   intersections?: unknown, avg_position?: unknown, rank?: unknown, backlinks?: unknown,
 *   referring_domains?: unknown, referring_main_domains?: unknown, new_backlinks?: unknown, lost_backlinks?: unknown,
 *   new_referring_domains?: unknown, lost_referring_domains?: unknown, url_from?: unknown, domain_from?: unknown,
 *   url_to?: unknown, anchor?: unknown, dofollow?: unknown, domain_from_rank?: unknown, first_seen?: unknown,
 *   lost_date?: unknown, is_lost?: unknown, url_to_status_code?: unknown,
 *   referring_links_attributes?: { nofollow?: unknown } | null, backlinks_spam_score?: unknown,
 *   domain_intersection?: Record<string, IntersectionSide | null> | null, url?: unknown,
 *   content_info?: { main_title?: unknown, title?: unknown, snippet?: unknown, date_published?: unknown } | null,
 *   main_domain?: unknown, domain_rank?: unknown, url_rank?: unknown, spam_score?: unknown,
 *   search_volume?: unknown, country_distribution?: unknown
 * }} ResearchItem
 */
/** @typedef {{
 *   items?: (ResearchItem | null)[] | null, metrics?: ProviderMetricSet | null, total_count?: unknown, target?: unknown,
 *   rank?: unknown, backlinks?: unknown, referring_domains?: unknown, referring_main_domains?: unknown,
 *   referring_ips?: unknown, broken_backlinks?: unknown, backlinks_spam_score?: unknown, first_seen?: unknown
 * }} ResearchResult
 */
/** @typedef {{ tasks?: ({ result?: (ResearchResult | null)[] | null } | null)[] | null } | null | undefined} ResearchPayload */
/** @typedef {{ keyword: string, monthly: number | null, competition: string | null, cpc: number | null, difficulty: number | null, intent: string | null }} KeywordRow */
/** @typedef {{ keyword: string, monthly: number | null, cpc: number | null, difficulty: number | null, intent: string | null, position?: number | null, url?: string }} GapRow */

/** @param {unknown} value */
const num = (value) => {
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
};

/** @param {ResearchPayload} payload */
const firstResult = (payload) => payload?.tasks?.[0]?.result?.[0] || null;

/** @param {KeywordData | null | undefined} data @returns {KeywordRow | null} */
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

/** @param {{ keyword: string, monthly: number | null }} a @param {{ keyword: string, monthly: number | null }} b */
const byVolume = (a, b) => (b.monthly ?? -1) - (a.monthly ?? -1) || a.keyword.localeCompare(b.keyword);

export const SEED_MODES = ["related", "suggestions", "questions", "ideas"];
export const DOMAIN_MODES = ["ranked", "paid", "top_pages", "overview"];
export const KEYWORD_MODES = [
  ...SEED_MODES,
  ...DOMAIN_MODES,
  "traffic",
  "library",
  "content",
  "amazon",
  "youtube",
  "app_store",
  "google_play"
];
export const CONTENT_ROWS = 100;
export const CONTENT_SEARCH_COST_USD = Number((0.02 + 0.0001 * CONTENT_ROWS).toFixed(4));
const QUESTION_WORDS = "how|what|why|when|where|who|which|whose|can|could|does|do|did|is|are|was|should|will|would";
export const QUESTION_REGEX = `^(${QUESTION_WORDS}) `;
/** @param {unknown} keyword */
export const isQuestion = (keyword) => new RegExp(`^(${QUESTION_WORDS})\\b`, "i").test(String(keyword).trim());

/** @param {ResearchPayload} payload @param {{ questionsOnly?: boolean }} [options] */
export function parseKeywordList(payload, { questionsOnly = false } = {}) {
  const items = firstResult(payload)?.items;
  const seen = new Set();
  return (Array.isArray(items) ? items : [])
    .map((item) => keywordRow(item?.keyword_data || item))
    .filter((row) => row !== null)
    .filter((row) => !questionsOnly || isQuestion(row.keyword))
    .filter((row) => !seen.has(row.keyword.toLowerCase()) && seen.add(row.keyword.toLowerCase()))
    .sort(byVolume)
    .slice(0, RESEARCH_ROWS);
}

/** @param {ResearchPayload} payload */
export const parseRelatedKeywords = (payload) => parseKeywordList(payload);

/** @param {ResearchPayload} payload */
export function parseTopPages(payload) {
  const items = firstResult(payload)?.items;
  const seen = new Set();
  return (Array.isArray(items) ? items : [])
    .map((item) => {
      const organic = item?.metrics?.organic || {};
      const top3 = (num(organic.pos_1) || 0) + (num(organic.pos_2_3) || 0);
      return {
        url: String(item?.page_address || "").slice(0, 500),
        traffic: num(organic.etv),
        keywords: num(organic.count),
        top3,
        top10: top3 + (num(organic.pos_4_10) || 0),
        trafficValue: num(organic.estimated_paid_traffic_cost)
      };
    })
    .filter((row) => /^https?:\/\//.test(row.url) && !seen.has(row.url) && seen.add(row.url))
    .sort((a, b) => (b.traffic ?? -1) - (a.traffic ?? -1) || a.url.localeCompare(b.url))
    .slice(0, RESEARCH_ROWS);
}

/** @param {ProviderMetrics | null} [organic] */
function organicSnapshot(organic = {}) {
  const top3 = (num(organic?.pos_1) || 0) + (num(organic?.pos_2_3) || 0);
  return {
    traffic: num(organic?.etv),
    keywords: num(organic?.count),
    top3,
    top10: top3 + (num(organic?.pos_4_10) || 0),
    trafficValue: num(organic?.estimated_paid_traffic_cost),
    newKeywords: num(organic?.is_new),
    lostKeywords: num(organic?.is_lost)
  };
}

/** @param {ResearchPayload} rankPayload @param {ResearchPayload} historyPayload */
export function parseDomainOverview(rankPayload, historyPayload) {
  const metrics = firstResult(rankPayload)?.items?.[0]?.metrics || {};
  const items = firstResult(historyPayload)?.items;
  const history = (Array.isArray(items) ? items : [])
    .map((item) => {
      const organic = item?.metrics?.organic || {};
      const month = `${Number(item?.year)}-${String(Number(item?.month)).padStart(2, "0")}`;
      return { month, traffic: num(organic.etv), keywords: num(organic.count) };
    })
    .filter((row) => /^\d{4}-\d{2}$/.test(row.month))
    .sort((a, b) => a.month.localeCompare(b.month));
  return {
    organic: organicSnapshot(metrics.organic),
    paid: { traffic: num(metrics.paid?.etv), keywords: num(metrics.paid?.count) },
    history
  };
}

export const DOMAIN_OVERVIEW_COST_USD = Number((0.02 + 0.0001 * 13).toFixed(4));

/** @param {ResearchPayload} payload */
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
    .filter((row) => row !== null)
    .sort(byVolume)
    .slice(0, RESEARCH_ROWS);
}

/** @param {unknown} value @param {number} max */
const adText = (value, max) =>
  String(value || "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);

/** @param {ResearchPayload} payload */
export function parsePaidKeywords(payload) {
  const items = firstResult(payload)?.items;
  const seen = new Set();
  return (Array.isArray(items) ? items : [])
    .map((item) => {
      const row = keywordRow(item?.keyword_data);
      if (!row || seen.has(row.keyword.toLowerCase())) return null;
      seen.add(row.keyword.toLowerCase());
      const serp = item?.ranked_serp_element?.serp_item || {};
      const clicks = num(serp.etv);
      return {
        ...row,
        position: num(serp.rank_group),
        url: String(serp.url || ""),
        title: adText(serp.title, 150),
        description: adText(serp.description, 300),
        traffic: clicks,
        spend: num(serp.estimated_paid_traffic_cost) ?? (clicks !== null && row.cpc !== null ? clicks * row.cpc : null)
      };
    })
    .filter((row) => row !== null)
    .sort(byVolume)
    .slice(0, RESEARCH_ROWS);
}

/** @template {GapRow} T
 * @param {GapRow[]} ownRows
 * @param {T[]} rivalRows
 */
export function keywordGap(ownRows, rivalRows) {
  const own = new Map(ownRows.map((row) => [row.keyword.toLowerCase(), row]));
  return rivalRows
    .filter((row) => row.position && row.position <= 20)
    .map((row) => ({ ...row, yourPosition: own.get(row.keyword.toLowerCase())?.position ?? null }))
    .filter(
      (row) =>
        !row.yourPosition ||
        row.yourPosition > /** @type {number} @description rows without a position were filtered out */ (row.position)
    )
    .sort(byVolume);
}

/** @param {ResearchPayload} payload */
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

/** @param {ResearchPayload} payload */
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

/** @param {ReturnType<typeof parseBacklinkHistory>} rows */
export function historyTrend(rows) {
  if (rows.length < 2) return null;
  const first = rows[0];
  const last = rows[rows.length - 1];
  /** @param {"referringDomains" | "backlinks"} field */
  const delta = (field) => {
    const before = first[field];
    const after = last[field];
    return before === null || after === null ? null : after - before;
  };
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
/** @param {number} count */
export const OVERVIEW_COST_USD = (count) => Number((0.01 + 0.0001 * count).toFixed(4));
export const COMPETITORS_COST_USD = Number((0.01 + 0.0001 * COMPETITOR_ROWS).toFixed(4));
const INTENTS = ["commercial", "transactional", "informational", "navigational"];

/** @param {ResearchPayload} payload */
export function paidSize(payload) {
  const result = firstResult(payload);
  if (!result) return null;
  const paid = result.metrics?.paid || {};
  return { keywords: num(paid.count) ?? num(result.total_count), traffic: num(paid.etv) };
}

/** @param {ResearchPayload} payload */
export function rankedSize(payload) {
  const result = firstResult(payload);
  if (!result) return null;
  const organic = result.metrics?.organic || {};
  return { keywords: num(organic.count) ?? num(result.total_count), traffic: num(organic.etv) };
}

/** @param {ResearchPayload} payload */
export function parseKeywordOverview(payload) {
  const items = firstResult(payload)?.items;
  const seen = new Set();
  return (Array.isArray(items) ? items : [])
    .map((item) => keywordRow(item?.keyword_data || item))
    .filter((row) => row !== null)
    .filter((row) => !seen.has(row.keyword.toLowerCase()) && seen.add(row.keyword.toLowerCase()))
    .map((row) => ({
      ...row,
      clickValue: row.monthly !== null && row.cpc !== null ? Math.round(row.monthly * row.cpc) : null
    }))
    .sort(byVolume);
}

/** @param {ResearchPayload} payload @param {string} [ownDomain] */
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

/** @param {string} domain */
export function brandTokens(domain) {
  const label = String(registrableDomain(`https://${domain}/`) || domain).split(".")[0] || "";
  return [label.replace(/-/g, ""), ...label.split("-")].filter((token) => token.length >= 3);
}

/** @param {unknown} keyword @param {string[]} tokens */
export const isBranded = (keyword, tokens) => {
  const flat = String(keyword)
    .toLowerCase()
    .replace(/[\s-]+/g, "");
  return tokens.some((token) => flat.includes(token));
};

/** @param {GapRow[]} ownRows
 * @param {{ domain: string, keywords: GapRow[] }[]} rivals
 * @param {{ ownDomain?: string, limit?: number }} [options]
 */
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
        intent: INTENTS.includes(/** @type {string} @description a null intent is simply not listed */ (row.intent))
          ? row.intent
          : null,
        yourPosition: own.get(key)?.position ?? null,
        competitors:
          /** @type {{ domain: string, position: number | null | undefined, url: string | undefined }[]} @description filled below */ ([])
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

export const BACKLINK_LIST_ROWS = 100;
export const BACKLINK_LIST_COST_USD = Number((0.024 + 0.000036 * BACKLINK_LIST_ROWS).toFixed(4));
export const BACKLINK_REPORTS = Object.freeze([
  "backlinks",
  "referring_domains",
  "anchors",
  "new_lost",
  "intersect",
  "bulk",
  "broken"
]);
export const INTERSECT_MAX_RIVALS = 3;
export const BULK_MAX_TARGETS = 200;
/** @param {number} count */
export const BULK_LINKS_COST_USD = (count) => Number((0.024 + 0.000036 * count).toFixed(4));
/** @param {number} count */
export const BULK_TRAFFIC_COST_USD = (count) => Number((0.01 + 0.0001 * count).toFixed(4));
/** @param {number} count */
export const bulkCostUsd = (count) =>
  Number((2 * BULK_LINKS_COST_USD(count) + BULK_TRAFFIC_COST_USD(count)).toFixed(4));

/** @param {string[]} targets
 * @param {{ ranks?: ResearchPayload, referring?: ResearchPayload, traffic?: ResearchPayload }} [payloads]
 */
export function parseBulkDomains(targets, { ranks = null, referring = null, traffic = null } = {}) {
  /** @param {ResearchPayload} payload */
  const byTarget = (payload) => {
    /** @type {Map<string, ResearchItem | null>} */
    const found = new Map();
    for (const item of items(payload)) {
      const key = text(item?.target, 200).toLowerCase();
      if (key) found.set(key, item);
    }
    return found;
  };
  const [rankRows, referringRows, trafficRows] = [ranks, referring, traffic].map(byTarget);
  return targets.map((target) => {
    const rank = rankRows.get(target);
    const refs = referringRows.get(target);
    const organic = trafficRows.get(target)?.metrics?.organic;
    return {
      domain: target,
      rank: num(rank?.rank),
      referringDomains: num(refs?.referring_domains),
      referringMainDomains: num(refs?.referring_main_domains),
      organicTraffic:
        num(organic?.etv) === null
          ? null
          : Math.round(/** @type {number} @description checked non-null above */ (num(organic?.etv))),
      organicKeywords: num(organic?.count)
    };
  });
}

/** @param {ResearchPayload} payload */
const items = (payload) => {
  const list = firstResult(payload)?.items;
  return Array.isArray(list) ? list : [];
};
/** @param {unknown} value */
const day = (value) => (value ? String(value).slice(0, 10) : null);
/** @param {unknown} value @param {number} [max] */
const text = (value, max = 300) =>
  String(value ?? "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);

/** @param {ResearchPayload} payload */
export function parseBacklinkList(payload) {
  return items(payload)
    .map((item) => ({
      from: text(item?.url_from, 500),
      fromDomain: text(item?.domain_from, 200),
      to: text(item?.url_to, 500),
      anchor: text(item?.anchor, 200),
      dofollow: item?.dofollow === true,
      rank: num(item?.domain_from_rank ?? item?.rank),
      firstSeen: day(item?.first_seen),
      lostOn: day(item?.lost_date),
      lost: Boolean(item?.is_lost || item?.lost_date)
    }))
    .filter((row) => row.from && row.to);
}

/** @param {ResearchPayload} payload */
export function parseBrokenBacklinks(payload) {
  return items(payload)
    .map((item) => ({
      from: text(item?.url_from, 500),
      fromDomain: text(item?.domain_from, 200),
      to: text(item?.url_to, 500),
      anchor: text(item?.anchor, 200),
      dofollow: item?.dofollow === true,
      rank: num(item?.domain_from_rank ?? item?.rank),
      deadStatus: num(item?.url_to_status_code)
    }))
    .filter((row) => row.from && /^https?:\/\//i.test(row.to));
}

/** @param {ResearchPayload} payload */
export function parseReferringDomains(payload) {
  return items(payload)
    .map((item) => ({
      domain: text(item?.domain, 200),
      rank: num(item?.rank),
      backlinks: num(item?.backlinks),
      dofollowBacklinks:
        num(item?.referring_links_attributes?.nofollow) === null || num(item?.backlinks) === null
          ? null
          : Math.max(
              0,
              /** @type {number} @description both counts were checked non-null above */ (num(item?.backlinks)) -
                /** @type {number} @description both counts were checked non-null above */ (
                  num(item?.referring_links_attributes?.nofollow)
                )
            ),
      firstSeen: day(item?.first_seen),
      spamScore: num(item?.backlinks_spam_score)
    }))
    .filter((row) => row.domain);
}

/** @param {ResearchPayload} payload */
export function parseAnchors(payload) {
  return items(payload)
    .map((item) => ({
      anchor: text(item?.anchor, 200),
      backlinks: num(item?.backlinks),
      referringDomains: num(item?.referring_domains),
      firstSeen: day(item?.first_seen)
    }))
    .filter((row) => row.anchor || row.backlinks);
}

/** @param {ResearchPayload} payload @param {string[]} rivals */
export function parseDomainIntersection(payload, rivals) {
  return items(payload)
    .map((item) => {
      const sides = Object.values(item?.domain_intersection || {}).filter((side) => !!side);
      const domain = text(sides.find((side) => side?.domain)?.domain, 200);
      /** @type {Record<string, number | null>} */
      const linksTo = {};
      sides.forEach((side, index) => {
        const rival = text(side?.target, 200) || rivals[index] || "";
        if (rival) linksTo[rival] = num(side?.backlinks);
      });
      return {
        domain,
        rank: Math.max(...sides.map((side) => num(side?.rank) ?? 0), 0) || null,
        linksTo
      };
    })
    .filter((row) => row.domain);
}

/** @param {string} url */
const hostOf = (url) => {
  try {
    return new URL(url).hostname.replace(/^www\./, "").toLowerCase();
  } catch {
    return "";
  }
};

/** @param {ResearchPayload} payload */
export function parseContentPages(payload) {
  const seen = new Set();
  const rows = [];
  for (const item of items(payload)) {
    const url = text(item?.url, 500);
    if (!/^https?:\/\//i.test(url) || seen.has(url)) continue;
    seen.add(url);
    const info = item?.content_info || {};
    rows.push({
      url,
      domain: text(item?.main_domain || item?.domain, 200).toLowerCase() || hostOf(url),
      title: text(info.main_title || info.title, 200),
      snippet: text(info.snippet, 300),
      published: day(info.date_published),
      domainRank: num(item?.domain_rank),
      pageRank: num(item?.url_rank),
      spamScore: num(item?.spam_score)
    });
  }
  return rows;
}

/** @param {ReturnType<typeof parseContentPages>} rows
 * @param {{ own?: string, linkingDomains?: string[] }} [options]
 */
export function markContentPages(rows, { own = "", linkingDomains = [] } = {}) {
  const linking = new Set(linkingDomains.map(registrableDomain).filter(Boolean));
  return rows
    .filter((row) => !own || registrableDomain(row.domain) !== own)
    .map((row) => ({ ...row, linksToYou: linking.has(registrableDomain(row.domain)) }));
}

export const GLOBAL_VOLUME_COST_USD = 0.18;
export const GLOBAL_COUNTRY_ROWS = 10;

/** @param {ResearchPayload} payload */
export function parseGlobalVolume(payload) {
  const rows = [];
  for (const item of firstResult(payload)?.items || []) {
    const keyword = String(item?.keyword || "")
      .replace(/\s+/g, " ")
      .trim()
      .toLowerCase();
    if (!keyword) continue;
    const countries = (Array.isArray(item?.country_distribution) ? item.country_distribution : [])
      .map(
        (/** @type {{ country_iso_code?: unknown, search_volume?: unknown, percentage?: unknown } | null} */ row) => ({
          country: String(row?.country_iso_code || "").toUpperCase(),
          monthly: num(row?.search_volume),
          share: num(row?.percentage)
        })
      )
      .filter((row) => /^[A-Z]{2}$/.test(row.country) && row.monthly !== null)
      .sort(
        (a, b) =>
          /** @type {number} @description rows without a volume were filtered out */ (b.monthly) -
          /** @type {number} @description rows without a volume were filtered out */ (a.monthly)
      )
      .slice(0, GLOBAL_COUNTRY_ROWS);
    rows.push({ keyword, global: num(item?.search_volume), countries });
  }
  return rows;
}
