import { vendorCallBilled } from "../../shared/spend-budget.js";
import { KEYWORD_MARKETS } from "../../shared/keyword-volume.js";
import { languageCode } from "../../shared/rank-tracking.js";
import {
  LLM_MENTION_CALL_USD,
  aiVolumeCostUsd,
  mentionMarket,
  parseAiVolumes,
  parseLlmMentions
} from "../../shared/ai-prompt-demand.js";
import {
  BACKLINKS_HISTORY_COST_USD,
  BACKLINK_LIST_COST_USD,
  BACKLINK_LIST_ROWS,
  BULK_LINKS_COST_USD,
  BULK_TRAFFIC_COST_USD,
  parseBulkDomains,
  CONTENT_SEARCH_COST_USD,
  CONTENT_ROWS,
  markContentPages,
  parseContentPages,
  BACKLINKS_SUMMARY_COST_USD,
  COMPETITORS_COST_USD,
  COMPETITOR_ROWS,
  LABS_COST_USD,
  OVERVIEW_COST_USD,
  RESEARCH_ROWS,
  historyTrend,
  multiKeywordGap,
  parseAnchors,
  parseBacklinkHistory,
  parseBacklinkList,
  parseBrokenBacklinks,
  parseDomainIntersection,
  parseReferringDomains,
  parseBacklinkSummary,
  parseCompetitorDomains,
  parseKeywordOverview,
  DOMAIN_OVERVIEW_COST_USD,
  GLOBAL_VOLUME_COST_USD,
  parseGlobalVolume,
  QUESTION_REGEX,
  parseDomainOverview,
  parseKeywordList,
  paidSize,
  parsePaidKeywords,
  parseRankedKeywords,
  parseTopPages,
  rankedSize
} from "../../shared/research-data.js";
import {
  ADS_TRANSPARENCY_COST_USD,
  ADS_TRANSPARENCY_ROWS,
  creativeSummary,
  parseAdsTransparency,
  refreshActive
} from "../../shared/competitor-ads.js";
import { CHATGPT_ADS_COST_USD, chatgptAdRollup, parseChatgptAds } from "../../shared/ad-libraries.js";
import { parseBulkTraffic } from "../../shared/traffic-estimate.js";
import {
  APP_MODES,
  engineCost,
  parseAmazonKeywords,
  parseAppKeywords,
  parseYoutubeSuggestions
} from "../../shared/engine-keywords.js";
import {
  AMAZON_SEARCH_CACHE_MS,
  AMAZON_SEARCH_COST_USD,
  amazonMarket,
  amazonSearchTask,
  parseAmazonSearch
} from "../../shared/amazon-search.js";
import { verifyBrokenTargets } from "./broken-backlinks.js";
import { freshKeywordFacts, saveKeywordFacts, searchKeywordLibrary } from "./keyword-library.js";
import { BudgetSpentError, dataForSeoOn, googleSerp, serpProvider } from "./rank-tracking.js";
import { monthlyAllowance, paidPlanKey, recordSpend } from "./spend-budget.js";
import { safeFetch } from "../../shared/url-safety.js";

/** @typedef {any} DataForSeoPayload A DataForSEO API answer (vendor JSON) */
/** @typedef {(input: string, init?: RequestInit) => Promise<Response>} ResearchFetcher */
/** @typedef {{ ownerEmail: string, accessMode?: unknown, scope?: import("./spend-budget.js").FixPackScope | null }} ResearchWho The signed-in account a lookup is charged to */
/** @typedef {Awaited<ReturnType<typeof monthlyAllowance>>} Allowance */
/** @typedef {(cost: number) => Promise<(error: unknown) => never>} ResearchCharge Takes the cost from the allowance; the function it returns refunds an unbilled call and rethrows */
/** @typedef {{ fetcher?: ResearchFetcher, now?: number }} ResearchOptions */
/** @typedef {{ checkedAt: string, cached: boolean }} CacheStamp */
/** @typedef {{ target: string | undefined, market: string, tag: string }} TargetTask */
/** @typedef {{ position: number, url: string, domain: string, title?: string }} SerpOrganicRow */
/** @typedef {{ keyword: string, global: number | null, countries: unknown[] }} GlobalVolumeRow */
/** @typedef {[string, Record<string, unknown>]} PathTask A DataForSEO endpoint and the task sent to it */

const API = "https://api.dataforseo.com/v3";
const TIMEOUT_MS = 60_000;
const DAY_MS = 86_400_000;
const CACHE = {
  related: 30 * DAY_MS,
  ranked: 14 * DAY_MS,
  summary: 7 * DAY_MS,
  history: 30 * DAY_MS,
  overview: 30 * DAY_MS,
  competitors: 14 * DAY_MS,
  links: 7 * DAY_MS,
  ads: 7 * DAY_MS
};

/** @param {Env & { PAID_RESEARCH?: string }} env */
export const researchOn = (env) => dataForSeoOn(env) && String(env?.PAID_RESEARCH ?? "").trim() !== "false";

export class ResearchError extends Error {
  /** @param {string} message @param {number} status */
  constructor(message, status) {
    super(message);
    this.status = status;
  }
}

/** @param {string} text */
async function sha256(text) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

/** @param {Env} env @param {string} path @param {Record<string, unknown>} task @param {ResearchFetcher} fetcher
 * @returns {Promise<DataForSeoPayload>} */
async function ask(env, path, task, fetcher) {
  const auth = btoa(`${String(env.DATAFORSEO_LOGIN).trim()}:${String(env.DATAFORSEO_PASSWORD).trim()}`);
  const response = await fetcher(`${API}${path}`, {
    method: "POST",
    headers: { authorization: `Basic ${auth}`, "content-type": "application/json" },
    body: JSON.stringify([task]),
    signal: AbortSignal.timeout(TIMEOUT_MS)
  });
  const payload = await response.json().catch(() => null);
  const status = Number(payload?.tasks?.[0]?.status_code);
  if (!response.ok || status !== 20000)
    throw new ResearchError(`The data provider answered ${status || response.status}.`, 502);
  return payload;
}

/** @template {object} T
 * @param {Env} env @param {string} key @param {number} maxAge @param {number} now @param {() => Promise<T>} load
 * @returns {Promise<T & CacheStamp>} */
async function cached(env, key, maxAge, now, load) {
  const object = await env.REPORTS?.get(key);
  /** @type {(T & { checkedAt: string }) | null} */
  const body = object ? await object.json().catch(() => null) : null;
  if (body && now - Date.parse(body.checkedAt) < maxAge) return { ...body, cached: true };
  const fresh = { ...(await load()), checkedAt: new Date(now).toISOString() };
  await env.REPORTS?.put(key, JSON.stringify(fresh), { httpMetadata: { contentType: "application/json" } });
  return { ...fresh, cached: false };
}

/** @template T
 * @param {Env} env @param {ResearchWho} who @param {string} vendor @param {number} now
 * @param {(charge: ResearchCharge, allowance: Allowance) => Promise<T>} run @returns {Promise<T>} */
async function withAllowance(env, who, vendor, now, run) {
  if (!researchOn(env))
    throw new ResearchError("Keyword and backlink research needs the data provider to be set up.", 503);
  const plan = await paidPlanKey(env, who.ownerEmail, who.accessMode, who.scope || null);
  if (!plan)
    throw new ResearchError("Keyword and backlink research comes with a Fix Pack, Pro or Agency Workspace.", 402);
  const allowance = await monthlyAllowance(env, who.ownerEmail, plan, now);
  /** @type {ResearchCharge} */
  const charge = async (cost) => {
    if (!(await allowance.take(cost)))
      throw new ResearchError("This month's data allowance for your plan is used up. It resets on the 1st.", 429);
    return (error) => {
      if (!vendorCallBilled(error)) allowance.refund(cost);
      throw error;
    };
  };
  try {
    return await run(charge, allowance);
  } finally {
    await recordSpend(env, who.ownerEmail, vendor, allowance, now);
  }
}

const MARKETS = /** @type {Record<string, { language: string, googleGeo: number } | undefined>} */ (KEYWORD_MARKETS);

/** @param {string} market */
const marketTask = (market) => ({
  location_code: MARKETS[market]?.googleGeo || 2840,
  language_code: languageCode(MARKETS[market]?.language)
});

/** @type {Record<string, (seed: string) => PathTask>} */
const SEED_TASKS = {
  related: (seed) => [
    "/dataforseo_labs/google/related_keywords/live",
    { keyword: seed, depth: 2, limit: RESEARCH_ROWS }
  ],
  suggestions: (seed) => [
    "/dataforseo_labs/google/keyword_suggestions/live",
    { keyword: seed, include_seed_keyword: true, limit: RESEARCH_ROWS, order_by: ["keyword_info.search_volume,desc"] }
  ],
  questions: (seed) => [
    "/dataforseo_labs/google/keyword_suggestions/live",
    {
      keyword: seed,
      limit: RESEARCH_ROWS,
      filters: ["keyword", "regex", QUESTION_REGEX],
      order_by: ["keyword_info.search_volume,desc"]
    }
  ],
  ideas: (seed) => [
    "/dataforseo_labs/google/keyword_ideas/live",
    { keywords: [seed], limit: RESEARCH_ROWS, order_by: ["keyword_info.search_volume,desc"] }
  ]
};

/** @param {Env} env @param {ResearchWho} who @param {{ mode: string, seed?: string, target?: string, market: string }} input @param {ResearchOptions} [options] */
export async function keywordResearch(
  env,
  who,
  { mode, seed, target, market },
  { fetcher = safeFetch, now = Date.now() } = {}
) {
  const tag = marketTag(market);
  return withAllowance(env, who, "dataforseo-labs", now, async (charge) => {
    if (SEED_TASKS[mode]) {
      const phrase = /** @type {string} */ (seed);
      const folder = mode === "related" ? "labs-related" : `labs-${mode}`;
      const key = `research-cache/${folder}/${tag}/${await sha256(phrase.toLowerCase())}.json`;
      return cached(env, key, CACHE.related, now, async () => {
        const refund = await charge(LABS_COST_USD);
        const [path, task] = SEED_TASKS[mode](phrase);
        const payload = await ask(env, path, { ...task, ...marketTask(market) }, fetcher).catch(refund);
        const keywords = parseKeywordList(payload, { questionsOnly: mode === "questions" });
        await saveKeywordFacts(env, market, keywords, now);
        return { mode, seed, market, keywords };
      });
    }
    if (mode === "paid") return paidFor(env, charge, { target, market, tag }, fetcher, now);
    if (mode === "top_pages") return topPages(env, charge, { target, market, tag }, fetcher, now);
    if (mode === "overview") return domainOverview(env, charge, { target, market, tag }, fetcher, now);
    return rankedFor(env, charge, { target, market, tag }, fetcher, now);
  });
}

/** @param {Env} env @param {ResearchCharge} charge @param {TargetTask} target @param {ResearchFetcher} fetcher @param {number} now */
function paidFor(env, charge, { target, market, tag }, fetcher, now) {
  return cached(env, `research-cache/labs-paid/${tag}/${target}.json`, CACHE.ranked, now, async () => {
    const refund = await charge(LABS_COST_USD);
    const payload = await ask(
      env,
      "/dataforseo_labs/google/ranked_keywords/live",
      {
        target,
        ...marketTask(market),
        item_types: ["paid"],
        limit: RESEARCH_ROWS,
        order_by: ["keyword_data.keyword_info.search_volume,desc"]
      },
      fetcher
    ).catch(refund);
    const keywords = parsePaidKeywords(payload);
    await saveKeywordFacts(env, market, keywords, now);
    return { mode: "paid", target, market, size: paidSize(payload), keywords };
  });
}

/** @type {Record<string, (query: string, market: string) => PathTask>} */
const ENGINE_TASKS = {
  amazon: (seed, market) => [
    "/dataforseo_labs/amazon/related_keywords/live",
    { keyword: seed.toLowerCase(), depth: 1, include_seed_keyword: true, limit: RESEARCH_ROWS, ...marketTask(market) }
  ],
  youtube: (seed, market) => [
    "/serp/google/autocomplete/live/advanced",
    { keyword: seed, client: "youtube", ...marketTask(market) }
  ],
  app_store: (appId, market) => [
    "/dataforseo_labs/apple/keywords_for_app/live",
    {
      app_id: appId,
      limit: RESEARCH_ROWS,
      order_by: ["keyword_data.keyword_info.search_volume,desc"],
      ...marketTask(market)
    }
  ],
  google_play: (appId, market) => [
    "/dataforseo_labs/google/keywords_for_app/live",
    {
      app_id: appId,
      limit: RESEARCH_ROWS,
      order_by: ["keyword_data.keyword_info.search_volume,desc"],
      ...marketTask(market)
    }
  ]
};

/** @param {Env} env @param {ResearchWho} who @param {{ mode: string, query: string, market: string }} input @param {ResearchOptions} [options] */
export async function engineKeywords(
  env,
  who,
  { mode, query, market },
  { fetcher = safeFetch, now = Date.now() } = {}
) {
  const isApp = APP_MODES.includes(mode);
  return withAllowance(env, who, mode === "youtube" ? "dataforseo-serp" : "dataforseo-labs", now, async (charge) => {
    const key = `research-cache/engine-${mode}/${marketTag(market)}/${await sha256(isApp ? query : query.toLowerCase())}.json`;
    return cached(env, key, isApp ? CACHE.ranked : CACHE.related, now, async () => {
      const refund = await charge(engineCost(mode));
      const [path, task] = ENGINE_TASKS[mode](query, market);
      const payload = await ask(env, path, task, fetcher).catch(refund);
      if (mode === "youtube") return { mode, seed: query, market, keywords: parseYoutubeSuggestions(payload, query) };
      if (mode === "amazon") return { mode, seed: query, market, keywords: parseAmazonKeywords(payload) };
      return { mode, app: query, market, keywords: parseAppKeywords(payload) };
    });
  });
}

/** @param {Env} env @param {ResearchWho} who @param {{ keywords: string[], marketplace: unknown }} input @param {ResearchOptions} [options] */
export async function amazonSearchResults(
  env,
  who,
  { keywords, marketplace },
  { fetcher = safeFetch, now = Date.now() } = {}
) {
  const market = amazonMarket(marketplace);
  return withAllowance(env, who, "dataforseo-amazon-search", now, async (charge) => {
    const out = [];
    for (const keyword of keywords) {
      const key = `research-cache/amazon-search/${market.toLowerCase()}/${await sha256(keyword.toLowerCase())}.json`;
      try {
        const search = await cached(env, key, AMAZON_SEARCH_CACHE_MS, now, async () => {
          const refund = await charge(AMAZON_SEARCH_COST_USD);
          const payload = await ask(
            env,
            "/merchant/amazon/products/live/advanced",
            amazonSearchTask(keyword, market),
            fetcher
          ).catch(refund);
          return { keyword, marketplace: market, ...parseAmazonSearch(payload) };
        });
        out.push({ keyword, search });
      } catch (error) {
        if (error instanceof ResearchError && error.status === 429) {
          out.push({ keyword, error: error.message, stopped: true });
          break;
        }
        out.push({
          keyword,
          error: error instanceof ResearchError ? error.message : "The data provider didn't answer."
        });
      }
    }
    return out;
  });
}

/** @param {Env} env @param {ResearchCharge} charge @param {TargetTask} target @param {ResearchFetcher} fetcher @param {number} now */
function topPages(env, charge, { target, market, tag }, fetcher, now) {
  return cached(env, `research-cache/labs-top-pages/${tag}/${target}.json`, CACHE.ranked, now, async () => {
    const refund = await charge(LABS_COST_USD);
    const payload = await ask(
      env,
      "/dataforseo_labs/google/relevant_pages/live",
      { target, ...marketTask(market), limit: RESEARCH_ROWS, order_by: ["metrics.organic.etv,desc"] },
      fetcher
    ).catch(refund);
    return { mode: "top_pages", target, market, pages: parseTopPages(payload) };
  });
}

/** @param {Env} env @param {ResearchCharge} charge @param {TargetTask} target @param {ResearchFetcher} fetcher @param {number} now */
function domainOverview(env, charge, { target, market, tag }, fetcher, now) {
  return cached(env, `research-cache/labs-domain-overview/${tag}/${target}.json`, CACHE.ranked, now, async () => {
    const refund = await charge(DOMAIN_OVERVIEW_COST_USD);
    const task = { target, ...marketTask(market) };
    const [rank, history] = await Promise.all([
      ask(env, "/dataforseo_labs/google/domain_rank_overview/live", task, fetcher),
      ask(env, "/dataforseo_labs/google/historical_rank_overview/live", task, fetcher)
    ]).catch(refund);
    return { mode: "overview", target, market, overview: parseDomainOverview(rank, history) };
  });
}

/** @param {Env} env @param {ResearchCharge} charge @param {TargetTask} target @param {ResearchFetcher} fetcher @param {number} now */
function rankedFor(env, charge, { target, market, tag }, fetcher, now) {
  const key = `research-cache/labs-ranked/${tag}/${target}.json`;
  return cached(env, key, CACHE.ranked, now, async () => {
    const refund = await charge(LABS_COST_USD);
    const payload = await ask(
      env,
      "/dataforseo_labs/google/ranked_keywords/live",
      {
        target,
        ...marketTask(market),
        limit: RESEARCH_ROWS,
        order_by: ["keyword_data.keyword_info.search_volume,desc"]
      },
      fetcher
    ).catch(refund);
    const keywords = parseRankedKeywords(payload);
    await saveKeywordFacts(env, market, keywords, now);
    return { mode: "ranked", target, market, size: rankedSize(payload), keywords };
  });
}

/** @param {string} market */
const marketTag = (market) => `${market.toLowerCase()}-${marketTask(market).language_code}`;

/** @param {Env} env @param {ResearchWho} who @param {{ own: string, competitors: string[], market: string }} input @param {ResearchOptions} [options] */
export async function keywordGapResearch(
  env,
  who,
  { own, competitors, market },
  { fetcher = safeFetch, now = Date.now() } = {}
) {
  const tag = marketTag(market);
  return withAllowance(env, who, "dataforseo-labs", now, async (charge) => {
    const [mine, ...rivals] = await Promise.all(
      [own, ...competitors].map((target) => rankedFor(env, charge, { target, market, tag }, fetcher, now))
    );
    return {
      site: own,
      market,
      competitors: rivals.map((rival) => ({ domain: rival.target, size: rival.size || null })),
      ...multiKeywordGap(
        mine.keywords,
        rivals.map((rival) => ({
          domain: /** @type {string} @description rankedFor was asked about this domain */ (rival.target),
          keywords: rival.keywords
        })),
        {
          ownDomain: own
        }
      ),
      cached: [mine, ...rivals].every((row) => row.cached)
    };
  });
}

/** @param {Env} env @param {ResearchWho} who @param {{ keywords: string[], market: string }} input @param {ResearchOptions} [options] */
export async function keywordMetrics(env, who, { keywords, market }, { fetcher = safeFetch, now = Date.now() } = {}) {
  const tag = marketTag(market);
  const list = [...new Set(keywords.map((keyword) => keyword.toLowerCase()))].sort();
  return withAllowance(env, who, "dataforseo-labs", now, async (charge) => {
    const known = await freshKeywordFacts(env, market, list, now);
    const missing = list.filter((keyword) => !known.has(keyword));
    const fetched = missing.length
      ? await cached(
          env,
          `research-cache/labs-overview/${tag}/${await sha256(missing.join("\n"))}.json`,
          CACHE.overview,
          now,
          async () => {
            const refund = await charge(OVERVIEW_COST_USD(missing.length));
            const payload = await ask(
              env,
              "/dataforseo_labs/google/keyword_overview/live",
              { keywords: missing, ...marketTask(market) },
              fetcher
            ).catch(refund);
            const rows = parseKeywordOverview(payload);
            await saveKeywordFacts(env, market, rows, now);
            return { market, keywords: rows };
          }
        )
      : { checkedAt: new Date(now).toISOString(), cached: true, keywords: [] };
    return {
      market,
      keywords: [...known.values(), ...fetched.keywords].sort(
        (a, b) => (b.monthly ?? -1) - (a.monthly ?? -1) || a.keyword.localeCompare(b.keyword)
      ),
      fromLibrary: known.size,
      checkedAt: fetched.checkedAt,
      cached: fetched.cached
    };
  });
}

/** @param {Env} env @param {ResearchWho} who @param {{ keywords: string[] }} input @param {ResearchOptions} [options] */
export async function globalVolumes(env, who, { keywords }, { fetcher = safeFetch, now = Date.now() } = {}) {
  const list = [...new Set(keywords.map((keyword) => keyword.toLowerCase()))].sort();
  const usable = list.filter((keyword) => keyword.length >= 3);
  return withAllowance(env, who, "dataforseo-clickstream", now, async (charge) => {
    /** @param {string} keyword */
    const keyOf = async (keyword) => `research-cache/global-volume/${await sha256(keyword)}.json`;
    /** @type {Map<string, GlobalVolumeRow>} */
    const known = new Map();
    for (const keyword of usable) {
      const object = await env.REPORTS?.get(await keyOf(keyword));
      /** @type {{ row: GlobalVolumeRow, checkedAt: string } | null} */
      const body = object ? await object.json().catch(() => null) : null;
      if (body && now - Date.parse(body.checkedAt) < CACHE.overview) known.set(keyword, body.row);
    }
    const missing = usable.filter((keyword) => !known.has(keyword));
    if (missing.length) {
      const refund = await charge(GLOBAL_VOLUME_COST_USD);
      const payload = await ask(
        env,
        "/keywords_data/clickstream_data/global_search_volume/live",
        { keywords: missing },
        fetcher
      ).catch(refund);
      const rows = new Map(parseGlobalVolume(payload).map((row) => [row.keyword, row]));
      const checkedAt = new Date(now).toISOString();
      for (const keyword of missing) {
        const row = rows.get(keyword) || { keyword, global: null, countries: [] };
        known.set(keyword, row);
        await env.REPORTS?.put(await keyOf(keyword), JSON.stringify({ row, checkedAt }), {
          httpMetadata: { contentType: "application/json" }
        });
      }
    }
    return {
      mode: "global",
      keywords: usable
        .map((keyword) => /** @type {GlobalVolumeRow} */ (known.get(keyword)))
        .sort((a, b) => (b.global ?? -1) - (a.global ?? -1) || a.keyword.localeCompare(b.keyword)),
      skipped: list.filter((keyword) => keyword.length < 3),
      bought: missing.length,
      cached: missing.length === 0
    };
  });
}

/** @param {Env} env @param {ResearchWho} who @param {{ seed: string, market: string }} input @param {{ now?: number }} [options] */
export async function keywordLibrary(env, who, { seed, market }, { now = Date.now() } = {}) {
  const plan = await paidPlanKey(env, who.ownerEmail, who.accessMode, who.scope || null);
  if (!plan)
    throw new ResearchError("Keyword and backlink research comes with a Fix Pack, Pro or Agency Workspace.", 402);
  return { mode: "library", seed, market, keywords: await searchKeywordLibrary(env, market, seed, now) };
}

/** @param {Env} env @param {ResearchWho} who @param {{ target: string, market: string }} input @param {ResearchOptions} [options] */
export async function competitorDomains(env, who, { target, market }, { fetcher = safeFetch, now = Date.now() } = {}) {
  const tag = marketTag(market);
  return withAllowance(env, who, "dataforseo-labs", now, async (charge) => {
    const key = `research-cache/labs-competitors/${tag}/${target}.json`;
    return cached(env, key, CACHE.competitors, now, async () => {
      const refund = await charge(COMPETITORS_COST_USD);
      const payload = await ask(
        env,
        "/dataforseo_labs/google/competitors_domain/live",
        { target, ...marketTask(market), limit: COMPETITOR_ROWS + 1, exclude_top_domains: true },
        fetcher
      ).catch(refund);
      return { target, market, competitors: parseCompetitorDomains(payload, target) };
    });
  });
}

/** @param {Env} env @param {ResearchWho} who @param {{ target: string, market: string }} input @param {ResearchOptions} [options] */
export async function competitorAds(env, who, { target, market }, { fetcher = safeFetch, now = Date.now() } = {}) {
  const tag = marketTag(market);
  return withAllowance(env, who, "dataforseo-ads", now, async (charge) => {
    const key = `research-cache/ads-transparency/${tag}/${target}.json`;
    const loaded = await cached(env, key, CACHE.ads, now, async () => {
      const refund = await charge(ADS_TRANSPARENCY_COST_USD);
      const payload = await ask(
        env,
        "/serp/google/ads_search/live/advanced",
        { target, location_code: marketTask(market).location_code, platform: "all", depth: ADS_TRANSPARENCY_ROWS },
        fetcher
      ).catch(refund);
      return { target, market, ...parseAdsTransparency(payload, now) };
    });
    const ads = refreshActive(loaded.ads, now);
    return { ...loaded, ads, summary: creativeSummary(ads, now) };
  });
}

/** @param {Env} env @param {ResearchWho} who @param {{ keywords: string[], market: string, own: unknown }} input @param {ResearchOptions} [options] */
export async function chatgptAdSightings(
  env,
  who,
  { keywords, market, own },
  { fetcher = safeFetch, now = Date.now() } = {}
) {
  const tag = marketTag(market);
  return withAllowance(env, who, "dataforseo-chatgpt-ads", now, async (charge) => {
    const sightings = [];
    for (const keyword of keywords) {
      const key = `research-cache/chatgpt-ads/${tag}/${await sha256(keyword.toLowerCase())}.json`;
      const found = await cached(env, key, CACHE.ads, now, async () => {
        const refund = await charge(CHATGPT_ADS_COST_USD);
        const payload = await ask(
          env,
          "/ai_optimization/chat_gpt/llm_scraper/live/advanced",
          { keyword, ...marketTask(market) },
          fetcher
        ).catch(refund);
        return { keyword, ads: parseChatgptAds(payload) };
      });
      sightings.push({ keyword, ads: found.ads, checkedAt: found.checkedAt, cached: found.cached });
    }
    return { market, sightings, advertisers: chatgptAdRollup(sightings, own) };
  });
}

/** @param {Env} env @param {ResearchWho} who @param {{ keyword: string, market: string, domain: string }} input @param {ResearchOptions} [options] */
export async function serpResults(
  env,
  who,
  { keyword, market, domain },
  { fetcher = safeFetch, now = Date.now() } = {}
) {
  if (!serpProvider(env)) throw new ResearchError("Page-one checks need the search data provider to be set up.", 503);
  return withAllowance(env, who, `${serpProvider(env)}-serp-results`, now, async (charge, allowance) => {
    try {
      const serp = await googleSerp(env, keyword, market, fetcher, now, allowance);
      const own = serp.organic.find((/** @type {SerpOrganicRow} */ row) => row.domain === domain);
      return {
        keyword,
        market,
        provider: serp.provider,
        checkedAt: serp.checkedAt,
        cached: Boolean(serp.cached),
        yourPosition: own?.position ?? null,
        organic: serp.organic.slice(0, 10).map((/** @type {SerpOrganicRow} */ row) => ({
          position: row.position,
          url: row.url,
          domain: row.domain,
          title: row.title || ""
        })),
        aiOverview: serp.aiOverview
          ? serp.aiOverview.references.map((/** @type {{ domain: string }} */ ref) => ref.domain)
          : null,
        features: serp.features || null
      };
    } catch (error) {
      if (error instanceof BudgetSpentError)
        throw new ResearchError("This month's data allowance for your plan is used up. It resets on the 1st.", 429);
      throw error;
    }
  });
}

/** @param {Env} env @param {ResearchWho} who @param {{ target: string }} input @param {ResearchOptions} [options] */
export async function backlinkDepth(env, who, { target }, { fetcher = safeFetch, now = Date.now() } = {}) {
  return withAllowance(env, who, "dataforseo-backlinks", now, async (charge) => {
    const [summary, history] = await Promise.all([
      cached(env, `link-cache/dataforseo-summary/${target}.json`, CACHE.summary, now, async () => {
        const refund = await charge(BACKLINKS_SUMMARY_COST_USD);
        const payload = await ask(
          env,
          "/backlinks/summary/live",
          { target, include_subdomains: true, backlinks_status_type: "live", rank_scale: "one_hundred" },
          fetcher
        ).catch(refund);
        return { summary: parseBacklinkSummary(payload) };
      }),
      cached(env, `link-cache/dataforseo-history/${target}.json`, CACHE.history, now, async () => {
        const refund = await charge(BACKLINKS_HISTORY_COST_USD);
        const from = new Date(now - 366 * DAY_MS).toISOString().slice(0, 10);
        const payload = await ask(
          env,
          "/backlinks/history/live",
          { target, date_from: from, rank_scale: "one_hundred" },
          fetcher
        ).catch(refund);
        return { history: parseBacklinkHistory(payload) };
      })
    ]);
    return {
      target,
      summary: summary.summary,
      history: history.history,
      trend: historyTrend(history.history),
      checkedAt: summary.checkedAt,
      cached: summary.cached && history.cached
    };
  });
}

/** @param {string} report @param {{ target: string, rivals?: string[], own?: string }} subject @param {number} now
 * @returns {{ path: string, task: Record<string, unknown> }} */
function linkTask(report, { target, rivals = [], own = "" }, now) {
  const base = { limit: BACKLINK_LIST_ROWS, include_subdomains: true, rank_scale: "one_hundred" };
  if (report === "referring_domains")
    return { path: "/backlinks/referring_domains/live", task: { ...base, target, order_by: ["rank,desc"] } };
  if (report === "anchors")
    return { path: "/backlinks/anchors/live", task: { ...base, target, order_by: ["referring_domains,desc"] } };
  if (report === "new_lost") {
    const since = new Date(now - 30 * DAY_MS).toISOString().slice(0, 10);
    return {
      path: "/backlinks/backlinks/live",
      task: {
        ...base,
        target,
        mode: "one_per_domain",
        backlinks_status_type: "all",
        filters: [["first_seen", ">", since], "or", ["lost_date", ">", since]],
        order_by: ["first_seen,desc"]
      }
    };
  }
  if (report === "broken")
    return {
      path: "/backlinks/backlinks/live",
      task: {
        ...base,
        target,
        mode: "one_per_domain",
        backlinks_status_type: "live",
        filters: [["is_broken", "=", true]],
        order_by: ["domain_from_rank,desc"]
      }
    };
  if (report === "intersect")
    return {
      path: "/backlinks/domain_intersection/live",
      task: {
        ...base,
        targets: Object.fromEntries(rivals.map((rival, index) => [String(index + 1), rival])),
        exclude_targets: own ? [own] : [],
        intersection_mode: "all",
        order_by: ["1.rank,desc"]
      }
    };
  return {
    path: "/backlinks/backlinks/live",
    task: {
      ...base,
      target,
      mode: "one_per_domain",
      backlinks_status_type: "live",
      order_by: ["domain_from_rank,desc"]
    }
  };
}

/** @param {string} report @param {DataForSeoPayload} payload @param {string[]} rivals */
function parseLinks(report, payload, rivals) {
  if (report === "referring_domains") return parseReferringDomains(payload);
  if (report === "anchors") return parseAnchors(payload);
  if (report === "intersect") return parseDomainIntersection(payload, rivals);
  if (report === "broken") return parseBrokenBacklinks(payload);
  return parseBacklinkList(payload);
}

/** @param {Env} env @param {ResearchWho} who @param {{ report: string, target?: string, rivals?: string[], own?: string }} input
 * @param {ResearchOptions & { privateAddressResolver?: (hostname: string) => Promise<boolean> }} [options] */
export async function backlinkReport(
  env,
  who,
  { report, target = "", rivals = [], own = "" },
  { fetcher = safeFetch, now = Date.now(), privateAddressResolver } = {}
) {
  return withAllowance(env, who, "dataforseo-backlinks", now, async (charge) => {
    const subject = report === "intersect" ? [...rivals].sort().join("+") + (own ? `-${own}` : "") : target;
    const key = `link-cache/dataforseo-${report}/${await sha256(subject)}.json`;
    const loaded = await cached(env, key, CACHE.links, now, async () => {
      const refund = await charge(BACKLINK_LIST_COST_USD);
      const { path, task } = linkTask(report, { target, rivals, own }, now);
      const payload = await ask(env, path, task, fetcher).catch(refund);
      const rows = parseLinks(report, payload, rivals);
      if (report !== "broken") return { rows };
      return {
        rows: await verifyBrokenTargets(
          /** @type {ReturnType<typeof parseBrokenBacklinks>} report is "broken", so parseLinks used parseBrokenBacklinks */ (
            rows
          ),
          { fetcher, privateAddressResolver }
        )
      };
    });
    return {
      report,
      target: report === "intersect" ? null : target,
      rivals: report === "intersect" ? rivals : [],
      rows: loaded.rows,
      checkedAt: loaded.checkedAt,
      cached: loaded.cached
    };
  });
}

/** @param {Env} env @param {ResearchWho} who @param {{ targets: string[], market: string }} input @param {ResearchOptions} [options] */
export async function bulkTraffic(env, who, { targets, market }, { fetcher = safeFetch, now = Date.now() } = {}) {
  const list = [...new Set(targets)].sort();
  return withAllowance(env, who, "dataforseo-labs", now, async (charge) => {
    const key = `research-cache/labs-bulk-traffic/${marketTag(market)}/${await sha256(list.join(","))}.json`;
    return cached(env, key, CACHE.ranked, now, async () => {
      const refund = await charge(BULK_TRAFFIC_COST_USD(list.length));
      const payload = await ask(
        env,
        "/dataforseo_labs/google/bulk_traffic_estimation/live",
        { targets: list, ...marketTask(market), item_types: ["organic", "paid"] },
        fetcher
      ).catch(refund);
      return { rows: parseBulkTraffic(list, payload) };
    });
  });
}

/** @param {Env} env @param {ResearchWho} who @param {{ targets: string[], market: string }} input @param {ResearchOptions} [options] */
export async function bulkDomains(env, who, { targets, market }, { fetcher = safeFetch, now = Date.now() } = {}) {
  const list = [...new Set(targets)].sort();
  return withAllowance(env, who, "dataforseo-backlinks", now, async (charge, allowance) => {
    const key = `link-cache/dataforseo-bulk/${await sha256(`${market}:${list.join(",")}`)}.json`;
    const loaded = await cached(env, key, CACHE.links, now, async () => {
      /** @type {[string, Record<string, unknown>, number][]} */
      const calls = [
        ["/backlinks/bulk_ranks/live", { targets: list, rank_scale: "one_hundred" }, BULK_LINKS_COST_USD(list.length)],
        ["/backlinks/bulk_referring_domains/live", { targets: list }, BULK_LINKS_COST_USD(list.length)],
        [
          "/dataforseo_labs/google/bulk_traffic_estimation/live",
          { targets: list, ...marketTask(market), item_types: ["organic"] },
          BULK_TRAFFIC_COST_USD(list.length)
        ]
      ];
      /** @type {((error: unknown) => never)[]} */
      const refunds = [];
      try {
        for (const [, , cost] of calls) refunds.push(await charge(cost));
      } catch (error) {
        calls.slice(0, refunds.length).forEach(([, , cost]) => allowance.refund(cost));
        throw error;
      }
      const [ranks, referring, traffic] = await Promise.allSettled(
        calls.map(([path, task], index) => ask(env, path, task, fetcher).catch(refunds[index]))
      );
      const settled = [ranks, referring, traffic];
      if (settled.every((result) => result.status === "rejected")) throw settled[0].reason;
      /** @param {PromiseSettledResult<DataForSeoPayload>} result */
      const value = (result) => (result.status === "fulfilled" ? result.value : null);
      return {
        rows: parseBulkDomains(list, { ranks: value(ranks), referring: value(referring), traffic: value(traffic) }),
        missing: ["rank", "referringDomains", "organicTraffic"].filter(
          (_, index) => settled[index].status === "rejected"
        )
      };
    });
    if (loaded.missing.length) await env.REPORTS?.delete?.(key);
    return {
      report: "bulk",
      market,
      rows: loaded.rows,
      missing: loaded.missing,
      checkedAt: loaded.checkedAt,
      cached: loaded.cached
    };
  });
}

/** @param {Env} env @param {ResearchWho} who @param {{ seed: string, own?: string, linkingDomains?: string[] }} input @param {ResearchOptions} [options] */
export async function contentExplorer(
  env,
  who,
  { seed, own = "", linkingDomains = [] },
  { fetcher = safeFetch, now = Date.now() } = {}
) {
  return withAllowance(env, who, "dataforseo-content", now, async (charge) => {
    const key = `research-cache/content-search/${await sha256(seed.toLowerCase())}.json`;
    const loaded = await cached(env, key, CACHE.links, now, async () => {
      const refund = await charge(CONTENT_SEARCH_COST_USD);
      const payload = await ask(
        env,
        "/content_analysis/search/live",
        { keyword: seed, search_mode: "as_is", limit: CONTENT_ROWS, order_by: ["domain_rank,desc"] },
        fetcher
      ).catch(refund);
      return { rows: parseContentPages(payload) };
    });
    return {
      mode: "content",
      seed,
      pages: markContentPages(
        loaded.rows,
        /** @type {Parameters<typeof markContentPages>[1]} shared/research-data.js infers never[] from its [] default */ ({
          own,
          linkingDomains
        })
      ),
      checkedAt: loaded.checkedAt,
      cached: loaded.cached
    };
  });
}

/** @param {Env} env @param {ResearchWho} who @param {{ keywords: string[], market: string }} input @param {ResearchOptions} [options] */
export async function aiSearchVolumes(env, who, { keywords, market }, { fetcher = safeFetch, now = Date.now() } = {}) {
  const list = [...new Set(keywords.map((keyword) => keyword.toLowerCase().replace(/\s+/g, " ").trim()))]
    .filter(Boolean)
    .sort();
  return withAllowance(env, who, "dataforseo-ai-lookups", now, async (charge) =>
    cached(
      env,
      `research-cache/ai-volume/${marketTag(market)}/${await sha256(list.join("\n"))}.json`,
      CACHE.overview,
      now,
      async () => {
        const refund = await charge(aiVolumeCostUsd(list.length));
        const payload = await ask(
          env,
          "/ai_optimization/ai_keyword_data/keywords_search_volume/live",
          { keywords: list, ...marketTask(market) },
          fetcher
        ).catch(refund);
        return { market, costUsd: aiVolumeCostUsd(list.length), keywords: parseAiVolumes(payload) };
      }
    )
  );
}

/** @param {Env} env @param {ResearchWho} who
 * @param {{ target: { element: unknown, kind: string, value: string }, platform: string, market: string }} input @param {ResearchOptions} [options] */
export async function llmMentions(
  env,
  who,
  { target, platform, market },
  { fetcher = safeFetch, now = Date.now() } = {}
) {
  const asked = mentionMarket(platform, market);
  const base = { target: [target.element], platform, ...marketTask(asked) };
  const from = new Date(now - 180 * DAY_MS).toISOString().slice(0, 10);
  return withAllowance(env, who, "dataforseo-ai-lookups", now, async (charge) =>
    cached(
      env,
      `research-cache/llm-mentions/${marketTag(asked)}/${platform}/${await sha256(`${target.kind}:${target.value}`)}.json`,
      CACHE.summary,
      now,
      async () => {
        /** @param {string} path @param {Record<string, unknown>} extra */
        const call = async (path, extra) => {
          const refund = await charge(LLM_MENTION_CALL_USD);
          return ask(env, path, { ...base, ...extra }, fetcher).catch(refund);
        };
        const metrics = await call("/ai_optimization/llm_mentions/target_metrics/live", { internal_list_limit: 10 });
        const [pages, newLost] = await Promise.all([
          call("/ai_optimization/llm_mentions/top_mentioned_pages/live", { limit: 10 }).catch(() => null),
          call("/ai_optimization/llm_mentions/timeseries_new_lost/live", {
            date_from: from,
            group_range: "month"
          }).catch(() => null)
        ]);
        return {
          target: target.value,
          kind: target.kind,
          platform,
          market: asked,
          ...parseLlmMentions({ metrics, pages, newLost })
        };
      }
    )
  );
}
