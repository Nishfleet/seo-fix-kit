import { siteMarket } from "./site-market.js";
import { keywordHistories, previousPosition } from "../../shared/rank-history.js";
import { KEYWORD_MARKETS, pickVolumeKeywords } from "../../shared/keyword-volume.js";
import { registrableDomain } from "../../shared/link-graph.js";
import { devicePlan, mobileMarket } from "../../shared/rank-devices.js";
import { addRankKeywords, savedRankKeywords, trackedKeywordOrder } from "./rank-keywords.js";
import { ENGINE_LABELS, cleanEngines, engineMarket } from "../../shared/rank-engines.js";
import { PLACE_KIND, cleanPlaceQuery, placeLabel, placeMarket } from "../../shared/rank-places.js";
import { keywordDifficulty, languageCode, parseOrganic, positionOf, rankSummary } from "../../shared/rank-tracking.js";
import {
  aiOverviewSummary,
  brandSiteCard,
  overviewCitation,
  parseDataForSeoAiMode,
  parseDataForSeoSerp,
  parseSerperOverview
} from "../../shared/ai-overviews.js";
import { parseDataForSeoFeatures, parseSerperFeatures, serpFeatureRow } from "../../shared/serp-features.js";
import { rankDrops, rankMoves, searchConsolePositions } from "../../shared/serp-insights.js";
import { cleanText } from "../../shared/text.js";
import { brandFromHost } from "../../shared/ai-visibility.js";
import { runBounded } from "./bounded.js";
import { lookupDomain } from "./link-graph.js";
import { alertRules, previousFor, readSerpSnapshots, recordSerpSnapshots } from "./serp-snapshots.js";
import { rankTagIndex, rankTagsFor } from "./rank-tag-index.js";
import { monthlyAllowance, jobScope, paidPlanKey, recordSpend } from "./spend-budget.js";
import { PAID_DATA_DEADLINE_MS, vendorCallBilled } from "../../shared/spend-budget.js";
import { LIVE_COST_USD, WEEKLY_DEPTH } from "../../shared/rank-plan.js";
import { litescrapeAsSerper, overviewDeferred } from "../../shared/litescrape.js";
import { dailyRankSettings, queueRankChecks, rankQueueOn, refreshDailyKeywords } from "./rank-queue.js";
import {
  dataForSeoOn,
  litescrapeOn,
  serpProviders,
  dataForSeoRouted,
  serpProvider,
  rankPlanFor,
  rankDevicesFor,
  rankPlaceFor,
  serpReady
} from "./rank-settings.js";

export {
  dataForSeoOn,
  litescrapeOn,
  serpProviders,
  dataForSeoRouted,
  serpProvider,
  rankPlanFor,
  rankDevicesFor,
  rankPlaceFor
};

import { BudgetSpentError, routeCall } from "./provider-router.js";
import { safeFetch } from "../../shared/url-safety.js";

/** @typedef {import("./rank-queue.js").RankFetcher} RankFetcher */
/** @typedef {import("./rank-queue.js").RankAllowance} RankAllowance */
/** @typedef {import("./rank-queue.js").RankPlace} RankPlace */
/** @typedef {import("../../shared/rank-tracking.js").OrganicResult} OrganicResult */
/** @typedef {import("../../shared/ai-overviews.js").OverviewReference} OverviewReference */
/** @typedef {import("../../shared/serp-features.js").SerpFeatures} SerpFeatures */
/** @typedef {{ shown: boolean, text: string, fullText?: string, references: OverviewReference[] }} AiOverview */
/** @typedef {{ organic: OrganicResult[], aiOverview: AiOverview | null, features?: SerpFeatures | null }} SerpLookup */
/** @typedef {SerpLookup & { provider: string, device: string, checkedAt: string, fellBackFrom?: string[], cached: boolean }} SerpAnswer */
/** @typedef {ReturnType<typeof parseDataForSeoAiMode> & { checkedAt: string, cached: boolean }} AiModeAnswer */
/** @typedef {{ keyword: string, checkedAt: string, position: number, url: string, organic: OrganicResult[], depth?: number, aiSources: string[] | null, features: SerpFeatures | null }} LiveSnapshot */
/** @typedef {{ target_url?: string | null, owner_email?: string | null, access_mode?: string | null }} RankJob The audit job fields rank tracking reads */
/** @typedef {{ keywordRows?: any[] | null, searchConsoleRows?: any[] | null, competitorUrls?: string[] | null, fetcher?: RankFetcher, now?: number }} RankAuditInputs keywordRows and searchConsoleRows are the audit's imported keyword rows, which pickVolumeKeywords reads loosely */

/** @typedef {Record<string, (typeof KEYWORD_MARKETS)["US"] | undefined>} MarketTable */
const MARKETS = /** @type {MarketTable} */ (KEYWORD_MARKETS);
const ENGINE_NAMES = /** @type {Record<string, string | undefined>} */ (ENGINE_LABELS);

const SERPER_URL = "https://google.serper.dev/search";
const LITESCRAPE_URL = "https://api.litescrape.com/api/google";
const DATAFORSEO_URL = "https://api.dataforseo.com/v3/serp/google/organic/live/advanced";
const AI_MODE_URL = "https://api.dataforseo.com/v3/serp/google/ai_mode/live/advanced";
const AI_MODE_MARKETS = new Set(["US", "GB", "IN"]);
const AI_MODE_KEYWORDS = 20;
const TIMEOUT_MS = 20_000;
const DATAFORSEO_TIMEOUT_MS = 60_000;
const CACHE_MS = 6 * 86_400_000;
const CONCURRENCY = 4;
export const SERP_COST_USD = 0.001;
export const DATAFORSEO_COST_USD = LIVE_COST_USD.dataforseo;
export const AI_MODE_COST_USD = 0.004;

/** @param {Partial<Env> | null | undefined} env @param {string} market @param {string} hl */
export function aiModeOn(env, market, hl) {
  return dataForSeoOn(env) && env?.AI_MODE_TRACKING !== "false" && AI_MODE_MARKETS.has(market) && hl === "en";
}

export const SERP_PROVIDER_LABELS = Object.freeze({
  dataforseo: "Google results via DataForSEO",
  serper: "Google results via serper.dev",
  litescrape: "Google results via Litescrape"
});

/** @param {Partial<Env> | null | undefined} env */
export function rankTrackingOn(env) {
  return Boolean(serpProvider(env));
}

/** @param {string} provider @returns {number} */
export function serpCost(provider) {
  return /** @type {Record<string, number | undefined>} */ (LIVE_COST_USD)[provider] ?? SERP_COST_USD;
}

export { BudgetSpentError };

/** @param {string} text */
async function sha256(text) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

/** @param {Env} env @param {string} keyword @param {string} gl @param {string} hl @param {RankFetcher} fetcher @returns {Promise<SerpLookup>} */
async function askSerper(env, keyword, gl, hl, fetcher) {
  const response = await fetcher(SERPER_URL, {
    method: "POST",
    headers: { "x-api-key": String(env.SERPER_API_KEY), "content-type": "application/json" },
    body: JSON.stringify({ q: keyword, gl, hl, num: 10 }),
    signal: AbortSignal.timeout(TIMEOUT_MS)
  });
  if (!response.ok) throw new Error(`Google results API answered ${response.status}`);
  const payload = await response.json();
  return {
    organic: parseOrganic(payload),
    aiOverview: parseSerperOverview(payload),
    features: parseSerperFeatures(payload)
  };
}

/** @param {Env} env @param {string} path @param {Record<string, string>} params @param {RankFetcher} fetcher @returns {Promise<any>} Litescrape's vendor JSON */
async function litescrapeGet(env, path, params, fetcher) {
  const response = await fetcher(`${LITESCRAPE_URL}/${path}?${new URLSearchParams(params)}`, {
    headers: { authorization: `Bearer ${String(env.LITESCRAPE_API_KEY).trim()}`, accept: "application/json" },
    signal: AbortSignal.timeout(DATAFORSEO_TIMEOUT_MS)
  });
  const payload = /** @type {any} */ (await response.json().catch(() => null));
  if (!response.ok || !payload) {
    throw new Error(`Google results API answered ${payload?.error_code || response.status}`);
  }
  return payload;
}

/** @param {Env} env @param {string} keyword @param {string} gl @param {string} hl @param {RankFetcher} fetcher @param {string} [device] @returns {Promise<SerpLookup>} */
export async function askLitescrape(env, keyword, gl, hl, fetcher, device = "desktop") {
  const params = { q: keyword, gl, hl, num: "10", device, resolve_all_links: "false" };
  const payload = await litescrapeGet(env, "search", params, fetcher);
  const overview = overviewDeferred(payload)
    ? (await litescrapeGet(env, "ai-overview", { q: keyword, gl, hl }, fetcher).catch(() => null))?.ai_overview || null
    : payload.ai_overview;
  const serper =
    /** @type {import("../../shared/serp-features.js").SerperPayload} @description the same shape, with fields the parsers check */ (
      litescrapeAsSerper(payload, overview)
    );
  return {
    organic: parseOrganic(serper),
    aiOverview: parseSerperOverview(serper),
    features: parseSerperFeatures(serper)
  };
}

/** @param {Env} env @param {string} keyword @param {string} market @param {string} hl @param {RankFetcher} fetcher @param {string} [device] @returns {Promise<SerpLookup>} */
async function askDataForSeo(env, keyword, market, hl, fetcher, device = "desktop") {
  const auth = btoa(`${String(env.DATAFORSEO_LOGIN).trim()}:${String(env.DATAFORSEO_PASSWORD).trim()}`);
  const response = await fetcher(DATAFORSEO_URL, {
    method: "POST",
    headers: { authorization: `Basic ${auth}`, "content-type": "application/json" },
    body: JSON.stringify([
      {
        keyword,
        location_code: MARKETS[market]?.googleGeo || 2840,
        language_code: hl,
        device,
        ...(device === "mobile" ? { os: "android" } : {}),
        depth: 10,
        load_async_ai_overview: true,
        resolve_poisoned_results: false
      }
    ]),
    signal: AbortSignal.timeout(DATAFORSEO_TIMEOUT_MS)
  });
  const payload = /** @type {any} */ (await response.json().catch(() => null));
  const task = payload?.tasks?.[0];
  if (!response.ok || !task || Number(task.status_code) !== 20000) {
    throw new Error(`Google results API answered ${task?.status_code || response.status}`);
  }
  return { ...parseDataForSeoSerp(payload), features: parseDataForSeoFeatures(payload) };
}

/** @param {Env} env @param {string} keyword @param {string} market @param {string} hl @param {RankFetcher} fetcher */
async function askAiMode(env, keyword, market, hl, fetcher) {
  const auth = btoa(`${String(env.DATAFORSEO_LOGIN).trim()}:${String(env.DATAFORSEO_PASSWORD).trim()}`);
  const response = await fetcher(AI_MODE_URL, {
    method: "POST",
    headers: { authorization: `Basic ${auth}`, "content-type": "application/json" },
    body: JSON.stringify([
      { keyword, location_code: MARKETS[market]?.googleGeo || 2840, language_code: hl, device: "desktop" }
    ]),
    signal: AbortSignal.timeout(DATAFORSEO_TIMEOUT_MS)
  });
  const payload = /** @type {any} */ (await response.json().catch(() => null));
  const task = payload?.tasks?.[0];
  if (!response.ok || !task || Number(task.status_code) !== 20000) {
    throw new Error(`Google AI Mode API answered ${task?.status_code || response.status}`);
  }
  return parseDataForSeoAiMode(payload);
}

/** @param {Env} env @param {string} keyword @param {string} market @param {RankFetcher} fetcher @param {number} [now] @param {RankAllowance | null} [allowance] @returns {Promise<AiModeAnswer>} */
export async function googleAiMode(env, keyword, market, fetcher, now = Date.now(), allowance = null) {
  const hl = languageCode(MARKETS[market]?.language);
  const key = `serp-cache/dataforseo-ai-mode/${market.toLowerCase()}-${hl}/${await sha256(keyword)}.json`;
  const cached = await env.REPORTS?.get(key);
  if (cached) {
    const body = await cached.json().catch(() => null);
    if (body && now - Date.parse(body.checkedAt) < CACHE_MS) return { ...body, cached: true };
  }
  if (allowance && !(await allowance.take(AI_MODE_COST_USD, "dataforseo"))) throw new BudgetSpentError("budget");
  const answer = await askAiMode(env, keyword, market, hl, fetcher).catch((/** @type {unknown} */ error) => {
    if (!vendorCallBilled(error)) allowance?.refund(AI_MODE_COST_USD, "dataforseo");
    throw error;
  });
  const result = { ...answer, checkedAt: new Date(now).toISOString() };
  await env.REPORTS?.put(key, JSON.stringify(result), { httpMetadata: { contentType: "application/json" } }).catch(
    () => null
  );
  return { ...result, cached: false };
}

/** @param {Env} env @param {string} keyword @param {string} market @param {RankFetcher} fetcher @param {number} [now] @param {RankAllowance | null} [allowance] @param {string} [device] @returns {Promise<SerpAnswer>} */
export async function googleSerp(
  env,
  keyword,
  market,
  fetcher,
  now = Date.now(),
  allowance = null,
  device = "desktop"
) {
  const providers = serpProviders(env);
  const wantsMobile = device === "mobile" && providers.includes("dataforseo");
  const gl = market.toLowerCase();
  const hl = languageCode(MARKETS[market]?.language);
  const hash = await sha256(keyword);
  /** @param {string} provider */
  const keyFor = (provider) =>
    `${provider === "dataforseo" ? "serp-cache/dataforseo" : "serp-cache"}/${gl}-${hl}${provider === "dataforseo" && wantsMobile ? "-mobile" : ""}/${hash}.json`;
  for (const provider of providers) {
    if (wantsMobile && provider !== "dataforseo") continue;
    const cached = await env.REPORTS?.get(keyFor(provider));
    if (!cached) continue;
    const body = await cached.json().catch(() => null);
    if (body && now - Date.parse(body.checkedAt) < CACHE_MS) return { ...body, cached: true };
  }
  const routed = await routeCall(env, "serp", {
    available: serpReady(env),
    supports: (/** @type {string} */ provider) => !wantsMobile || provider === "dataforseo",
    cost: serpCost,
    allowance,
    attempt: (/** @type {string} */ provider) => {
      if (provider === "dataforseo")
        return askDataForSeo(env, keyword, market, hl, fetcher, wantsMobile ? "mobile" : "desktop");
      if (provider === "litescrape") return askLitescrape(env, keyword, gl, hl, fetcher);
      return askSerper(env, keyword, gl, hl, fetcher);
    }
  });
  const mobile = wantsMobile && routed.provider === "dataforseo";
  const result = {
    ...routed.answer,
    provider: routed.provider,
    device: mobile ? "mobile" : "desktop",
    checkedAt: new Date(now).toISOString(),
    ...(routed.fellBackFrom ? { fellBackFrom: routed.fellBackFrom } : {})
  };
  await env.REPORTS?.put(keyFor(routed.provider), JSON.stringify(result), {
    httpMetadata: { contentType: "application/json" }
  }).catch(() => null);
  return { ...result, cached: false };
}

/** @param {Env} env @param {string} keyword @param {string} market */
export async function storedOverviewText(env, keyword, market) {
  const gl = market.toLowerCase();
  const hl = languageCode(MARKETS[market]?.language);
  const spellings = [...new Set([keyword, keyword.toLowerCase()])];
  for (const folder of ["serp-cache/dataforseo", "serp-cache"])
    for (const spelling of spellings) {
      const object = await env.REPORTS?.get(`${folder}/${gl}-${hl}/${await sha256(spelling)}.json`);
      const overview = object
        ? /** @type {{ aiOverview?: { shown?: boolean, fullText?: string, text?: string } } | null} */ (
            await object.json().catch(() => null)
          )?.aiOverview
        : null;
      if (overview?.shown) return String(overview.fullText || overview.text || "");
    }
  return "";
}

/** @param {Env} env @param {string} domain @param {Map<string, Promise<unknown>>} memo @returns {Promise<unknown>} */
function authorityOf(env, domain, memo) {
  if (!memo.has(domain)) {
    memo.set(
      domain,
      lookupDomain(env, domain).then((row) => (row ? row.authority : null))
    );
  }
  return /** @type {Promise<unknown>} */ (memo.get(domain));
}

/** @param {Env} env @param {RankJob | null | undefined} job @param {RankAuditInputs} inputs */
export async function rankTrackingForAudit(
  env,
  job,
  { keywordRows, searchConsoleRows, competitorUrls, fetcher = safeFetch, now = Date.now() }
) {
  if (!rankTrackingOn(env)) return null;
  const domain = registrableDomain(job?.target_url);
  if (!domain) return null;
  const owner = String(job?.owner_email || "");
  if ((keywordRows || []).length)
    await addRankKeywords(env, owner, domain, keywordRows, "audit", now).catch((/** @type {unknown} */ error) =>
      console.error("Pasted keywords could not be saved", error)
    );
  const saved = (await savedRankKeywords(env, owner, domain)).map((row) => row.keyword);
  const rows = [...(keywordRows || []), ...(searchConsoleRows || [])];
  if (!rows.length && !saved.length) return null;
  try {
    const ownerEmail = String(job?.owner_email || "");
    const plan = await paidPlanKey(env, ownerEmail, String(job?.access_mode || ""), jobScope(job));
    const chosenDevices = await rankDevicesFor(env, ownerEmail, domain);
    const mobileReady = dataForSeoRouted(env);
    const limits = await rankPlanFor(env, ownerEmail, plan, now);
    const devices = devicePlan(chosenDevices, limits.live, mobileReady);
    const cap = Math.max(limits.keywords, devices.keywords);
    const tracked = trackedKeywordOrder(saved, pickVolumeKeywords(rows, cap), cap);
    const keywords = tracked.slice(0, devices.keywords);
    if (!keywords.length) return null;
    const mobileKeywords = new Set(keywords.slice(0, devices.mobile));
    const allowance = await monthlyAllowance(env, ownerEmail, plan, now);
    let budgetSpent = false;
    let outOfTime = false;
    const startedAt = Date.now();
    const competitors = [...new Set((competitorUrls || []).map(registrableDomain).filter(Boolean))]
      .filter((value) => value !== domain)
      .slice(0, 5);
    const market = await siteMarket(env, ownerEmail, domain);
    const hl = languageCode(MARKETS[market]?.language);
    const aiModeKeywords = new Set(aiModeOn(env, market, hl) ? keywords.slice(0, AI_MODE_KEYWORDS) : []);
    const consolePositions = searchConsolePositions(searchConsoleRows);
    /** @type {Map<string, Promise<unknown>>} */
    const memo = new Map();
    /** @type {string[]} */
    const warnings = [];
    /** @type {LiveSnapshot[]} */
    const snapshots = [];
    /** @type {LiveSnapshot[]} */
    const mobileSnapshots = [];
    if (chosenDevices !== "desktop" && !mobileReady) {
      warnings.push("Mobile positions need the DataForSEO results provider, so these are desktop positions.");
    }
    const results = await runBounded(keywords, CONCURRENCY, async (keyword) => {
      if (Date.now() - startedAt > PAID_DATA_DEADLINE_MS) {
        outOfTime = true;
        return null;
      }
      try {
        const serp = await googleSerp(env, keyword, market, fetcher, now, allowance, devices.primary);
        const own = positionOf(serp.organic, domain);
        snapshots.push({
          keyword,
          checkedAt: serp.checkedAt,
          position: own.position,
          url: own.url,
          organic: serp.organic,
          depth: 10,
          aiSources: serp.aiOverview ? serp.aiOverview.references.map((ref) => ref.domain) : null,
          features: serp.features || null
        });
        const authorities = await Promise.all(serp.organic.map((row) => authorityOf(env, row.domain, memo)));
        const mobile =
          mobileKeywords.has(keyword) && !budgetSpent
            ? await googleSerp(env, keyword, market, fetcher, now, allowance, "mobile")
                .then((answer) => {
                  const hit = positionOf(answer.organic, domain);
                  mobileSnapshots.push({
                    keyword,
                    checkedAt: answer.checkedAt,
                    position: hit.position,
                    url: hit.url,
                    organic: answer.organic,
                    aiSources: null,
                    features: answer.features || null
                  });
                  return { position: hit.position, url: hit.url };
                })
                .catch((/** @type {unknown} */ error) => {
                  if (error instanceof BudgetSpentError) budgetSpent = true;
                  return null;
                })
            : null;
        return {
          keyword,
          position: own.position,
          url: own.url,
          competitors: Object.fromEntries(
            competitors.map((rival) => [rival, positionOf(serp.organic, rival).position])
          ),
          difficulty: keywordDifficulty(authorities),
          top: serp.organic.map((row, index) => ({
            position: row.position,
            domain: row.domain,
            url: row.url,
            title: row.title,
            authority: authorities[index]
          })),
          aiOverview: overviewRow(serp.aiOverview, domain, competitors),
          serp: serpFeatureRow(serp.features || null, domain, own.position),
          gsc: consolePositions.get(keyword) || null,
          mobile,
          aiMode:
            aiModeKeywords.has(keyword) && !budgetSpent
              ? await googleAiMode(env, keyword, market, fetcher, now, allowance)
                  .then((answer) => overviewRow(answer, domain, competitors))
                  .catch((/** @type {unknown} */ error) => {
                    if (error instanceof BudgetSpentError) budgetSpent = true;
                    return null;
                  })
              : null
        };
      } catch (error) {
        if (error instanceof BudgetSpentError) {
          budgetSpent = true;
          return null;
        }
        warnings.push(
          `Google positions for "${keyword}" could not be read: ${cleanText(/** @type {{ message?: string } | null} */ (error)?.message || "error", 160)}.`
        );
        return null;
      }
    });
    const brandQuery = brandFromHost(domain);
    const brandCard =
      aiModeKeywords.size && !budgetSpent && !outOfTime && brandQuery
        ? await googleAiMode(env, brandQuery, market, fetcher, now, allowance)
            .then((answer) => brandSiteCard(brandQuery, answer, domain, competitors))
            .catch((/** @type {unknown} */ error) => {
              if (error instanceof BudgetSpentError) budgetSpent = true;
              return null;
            })
        : null;
    const drops = await rankDropsFor(env, ownerEmail, domain, market, snapshots, now);
    const daily = await dailyRankSettings(env, ownerEmail, domain);
    const dailySet = new Set(
      daily.enabled
        ? daily.keywords
            .slice(0, devicePlan(chosenDevices, limits.daily).keywords)
            .map((keyword) => String(keyword).toLowerCase())
        : []
    );
    const weeklyKeywords = tracked.slice(keywords.length).filter((keyword) => !dailySet.has(keyword.toLowerCase()));
    /** @type {{ queued: number, budgetSpent?: boolean }} */
    const weekly =
      rankQueueOn(env) && weeklyKeywords.length && !budgetSpent
        ? await queueRankChecks(
            env,
            {
              ownerEmail,
              domain,
              market,
              keywords: weeklyKeywords,
              depth: WEEKLY_DEPTH,
              kind: "weekly",
              allowance,
              device: devices.primary
            },
            { fetcher, now }
          ).catch((/** @type {unknown} */ error) => {
            console.error("Weekly rank checks could not be queued", error);
            return { queued: 0 };
          })
        : { queued: 0 };
    if (weekly.budgetSpent) budgetSpent = true;
    const engines = mobileReady && rankQueueOn(env) ? await rankEnginesFor(env, ownerEmail, domain) : [];
    let engineQueued = 0;
    for (const engine of engines) {
      if (budgetSpent) break;
      /** @type {{ queued: number, budgetSpent?: boolean }} */
      const queued = await queueRankChecks(
        env,
        { ownerEmail, domain, market, keywords: tracked, depth: WEEKLY_DEPTH, kind: engine, allowance, engine },
        { fetcher, now }
      ).catch((/** @type {unknown} */ error) => {
        console.error(`${ENGINE_NAMES[engine]} rank checks could not be queued`, error);
        return { queued: 0 };
      });
      engineQueued += queued.queued;
      if (queued.budgetSpent) budgetSpent = true;
    }
    const place = mobileReady && rankQueueOn(env) ? await rankPlaceFor(env, ownerEmail, domain) : null;
    if (place && !budgetSpent) {
      /** @type {{ queued: number, budgetSpent?: boolean }} */
      const queued = await queueRankChecks(
        env,
        { ownerEmail, domain, market, keywords: tracked, depth: WEEKLY_DEPTH, kind: PLACE_KIND, allowance, place },
        { fetcher, now }
      ).catch((/** @type {unknown} */ error) => {
        console.error("Local rank checks could not be queued", error);
        return { queued: 0 };
      });
      engineQueued += queued.queued;
      if (queued.budgetSpent) budgetSpent = true;
    }
    await Promise.all([
      recordSpend(env, ownerEmail, serpProvider(env), allowance, now),
      recordSerpSnapshots(env, ownerEmail, domain, market, snapshots),
      refreshDailyKeywords(env, ownerEmail, domain, tracked, market),
      recordSerpSnapshots(env, ownerEmail, domain, mobileMarket(market), mobileSnapshots)
    ]);
    if (budgetSpent) {
      warnings.push(
        "This month's Google data allowance for your plan is used up, so some keywords were not checked. It resets on the 1st."
      );
    }
    if (outOfTime) {
      warnings.push(
        "Google results answered slowly, so some keywords were not checked this time. They are checked on the next audit."
      );
    }
    const found = /** @type {NonNullable<(typeof results)[number]>[]} */ (results.filter(Boolean));
    if (!found.length) return { status: "skipped", warnings };
    const withMobile = found.filter((row) => row.mobile);
    const [histories, mobileHistories] = await Promise.all([
      rankHistoriesFor(env, ownerEmail, domain, market, found, now),
      withMobile.length ? rankHistoriesFor(env, ownerEmail, domain, mobileMarket(market), withMobile, now) : new Map()
    ]);
    const today = new Date(now).toISOString().slice(0, 10);
    const tagIndex = await rankTagIndex(env, ownerEmail, [domain]).catch(() => new Map());
    const ranked = found.map((row) => {
      const history = histories.get(row.keyword.toLowerCase()) || [];
      const mobileHistory = row.mobile ? mobileHistories.get(row.keyword.toLowerCase()) || [] : [];
      return {
        ...row,
        history,
        previousPosition: previousPosition(history, today),
        tags: rankTagsFor(tagIndex, domain, row),
        mobile: row.mobile
          ? { ...row.mobile, history: mobileHistory, previousPosition: previousPosition(mobileHistory, today) }
          : null
      };
    });
    const mobileRows = ranked.filter((row) => row.mobile).map((row) => ({ ...row, ...row.mobile }));
    const otherEngines = [
      ...(await engineRankings(env, ownerEmail, domain, market, engines, tracked, now)),
      ...(place ? [await placeRankings(env, ownerEmail, domain, market, place, tracked, now)] : [])
    ];
    const ownAuthority = await authorityOf(env, domain, memo).catch(() => null);
    return {
      status: "ready",
      market,
      domain,
      ownAuthority,
      competitors,
      checkedAt: new Date(now).toISOString(),
      provider:
        /** @type {Record<string, string | undefined>} */ (SERP_PROVIDER_LABELS)[serpProvider(env)] ||
        SERP_PROVIDER_LABELS.serper,
      cost: { calls: allowance.calls, usd: Number(allowance.used.toFixed(4)) },
      depth: { checked: 10, weeklyQueued: weekly.queued, engineQueued, plan: limits },
      queuedKeywords: tracked.slice(keywords.length).map((keyword) => ({
        keyword,
        gsc: consolePositions.get(keyword) || null
      })),
      devices: devices.devices,
      device: devices.primary,
      savedKeywords: saved.length,
      keywords: ranked,
      summary: rankSummary(ranked),
      mobileSummary: mobileRows.length ? rankSummary(mobileRows) : null,
      engines: otherEngines,
      drops,
      aiOverviews: ranked.some((row) => row.aiOverview) ? aiOverviewSummary(ranked) : null,
      aiModes: ranked.some((row) => row.aiMode)
        ? aiOverviewSummary(ranked.map((row) => ({ ...row, aiOverview: row.aiMode })))
        : null,
      brandCard,
      warnings
    };
  } catch (error) {
    return {
      status: "skipped",
      warnings: [
        `Google positions could not be read: ${cleanText(/** @type {{ message?: string } | null} */ (error)?.message || "error", 200)}.`
      ]
    };
  }
}

/** @param {Partial<Env> | null | undefined} env @param {string} ownerEmail @param {string} domain */
export async function rankEnginesFor(env, ownerEmail, domain) {
  if (!env?.WAITLIST_DB || !ownerEmail || !domain) return [];
  const row = await env.WAITLIST_DB.prepare(
    `SELECT engines FROM rank_device_sites WHERE owner_email = ? AND site_domain = ?`
  )
    .bind(ownerEmail, domain)
    .first()
    .catch((/** @type {unknown} */ error) => {
      console.error("Rank engine setting could not be read", error);
      return null;
    });
  return cleanEngines(row?.engines);
}

/** @param {Env} env @param {string} ownerEmail @param {string} domain @param {unknown} engines @param {number} [now] */
export async function saveRankEngines(env, ownerEmail, domain, engines, now = Date.now()) {
  await env.WAITLIST_DB.prepare(
    `INSERT INTO rank_device_sites (owner_email, site_domain, devices, engines, updated_at) VALUES (?, ?, 'desktop', ?, ?)
      ON CONFLICT(owner_email, site_domain) DO UPDATE SET engines = excluded.engines, updated_at = excluded.updated_at`
  )
    .bind(ownerEmail, domain, cleanEngines(engines).join(","), new Date(now).toISOString())
    .run();
}

/** @param {Env} env @param {string} ownerEmail @param {string} domain @param {{ code?: unknown, name?: unknown } | null | undefined} place @param {number} [now] */
export async function saveRankPlace(env, ownerEmail, domain, place, now = Date.now()) {
  const code = Number(place?.code) || null;
  const name = code ? cleanPlaceQuery(place?.name) : "";
  await env.WAITLIST_DB.prepare(
    `INSERT INTO rank_device_sites (owner_email, site_domain, devices, place_code, place_name, updated_at)
      VALUES (?, ?, 'desktop', ?, ?, ?)
      ON CONFLICT(owner_email, site_domain) DO UPDATE SET place_code = excluded.place_code,
        place_name = excluded.place_name, updated_at = excluded.updated_at`
  )
    .bind(ownerEmail, domain, code, name, new Date(now).toISOString())
    .run();
}

/** @param {Env} env @param {string} ownerEmail @param {string} domain @param {string} storedMarket @param {unknown[] | null | undefined} tracked @param {number} now */
async function storedRankings(env, ownerEmail, domain, storedMarket, tracked, now) {
  const wanted = new Set((tracked || []).map((keyword) => String(keyword).toLowerCase()));
  /** @type {Awaited<ReturnType<typeof readSerpSnapshots>>} */
  const history = await readSerpSnapshots(env, ownerEmail, domain, { days: 120, now, market: storedMarket }).catch(
    () => []
  );
  /** @type {Map<string, typeof history>} */
  const byKeyword = new Map();
  for (const row of history) {
    const key = String(row.keyword).toLowerCase();
    if (!wanted.has(key)) continue;
    if (!byKeyword.has(key)) byKeyword.set(key, []);
    byKeyword.get(key)?.push(row);
  }
  const rows = [...byKeyword.values()].map((list) => {
    const [latest, before] = list.sort((a, b) => b.checkedAt.localeCompare(a.checkedAt));
    const previous = before ? Number(before.position) || 0 : null;
    const position = Number(latest.position) || 0;
    return {
      keyword: latest.keyword,
      position,
      url: latest.url || "",
      checkedAt: latest.checkedAt,
      previousPosition: previous,
      change: previous && position ? previous - position : null
    };
  });
  rows.sort((a, b) => (a.position || 999) - (b.position || 999) || a.keyword.localeCompare(b.keyword));
  return {
    summary: {
      ...rankSummary(rows.map((row) => ({ ...row, difficulty: null }))),
      waiting: wanted.size - rows.length
    },
    rows
  };
}

/** @param {Env} env @param {string} ownerEmail @param {string} domain @param {string} market @param {string[] | null | undefined} engines @param {unknown[] | null | undefined} tracked @param {number} [now] */
export async function engineRankings(env, ownerEmail, domain, market, engines, tracked, now = Date.now()) {
  if (!engines?.length) return [];
  return Promise.all(
    engines.map(async (engine) => ({
      engine,
      label: ENGINE_NAMES[engine],
      ...(await storedRankings(env, ownerEmail, domain, engineMarket(market, engine), tracked, now))
    }))
  );
}

/** @param {Env} env @param {string} ownerEmail @param {string} domain @param {string} market @param {RankPlace} place @param {unknown[] | null | undefined} tracked @param {number} [now] */
export async function placeRankings(env, ownerEmail, domain, market, place, tracked, now = Date.now()) {
  return {
    engine: "google",
    key: `near${place.code}`,
    place: place.name,
    label: placeLabel(place.name),
    ...(await storedRankings(env, ownerEmail, domain, placeMarket(market, place.code), tracked, now))
  };
}

/** @param {Env} env @param {string} ownerEmail @param {string} domain @param {unknown} devices @param {number} [now] */
export async function saveRankDevices(env, ownerEmail, domain, devices, now = Date.now()) {
  await env.WAITLIST_DB.prepare(
    `INSERT INTO rank_device_sites (owner_email, site_domain, devices, updated_at) VALUES (?, ?, ?, ?)
      ON CONFLICT(owner_email, site_domain) DO UPDATE SET devices = excluded.devices, updated_at = excluded.updated_at`
  )
    .bind(ownerEmail, domain, devices, new Date(now).toISOString())
    .run();
}

/** @param {Env} env @param {string} ownerEmail @param {string} domain @param {string} market @param {{ keyword: string }[]} rows @param {number} now */
async function rankHistoriesFor(env, ownerEmail, domain, market, rows, now) {
  if (!env?.WAITLIST_DB || !ownerEmail) return new Map();
  try {
    const since = new Date(now - 366 * 86_400_000).toISOString();
    const result = await env.WAITLIST_DB.prepare(
      `SELECT keyword, checked_at, position FROM serp_snapshots
        WHERE owner_email = ? AND site_domain = ? AND market = ? AND checked_at >= ?
        ORDER BY checked_at DESC LIMIT 5000`
    )
      .bind(ownerEmail, domain, market, since)
      .all();
    return keywordHistories(
      result.results || [],
      rows.map((row) => row.keyword)
    );
  } catch (error) {
    console.error("Rank history could not be read", error);
    return new Map();
  }
}

/** @param {Env} env @param {string} ownerEmail @param {string} domain @param {string} market @param {LiveSnapshot[]} snapshots @param {number} now */
async function rankDropsFor(env, ownerEmail, domain, market, snapshots, now) {
  try {
    const [history, rules] = await Promise.all([
      readSerpSnapshots(env, ownerEmail, domain, { days: 90, now, market }),
      alertRules(env, ownerEmail, domain)
    ]);
    const seen = new Set(history.map((row) => `${row.keyword}\n${row.checkedAt}`));
    const fresh = snapshots.filter((row) => !seen.has(`${row.keyword}\n${row.checkedAt}`));
    const previous = previousFor(history, fresh);
    return {
      threshold: rules.dropBy,
      rows: rankDrops(previous, fresh, rules.dropBy),
      moves: rankMoves(previous, fresh, rules)
    };
  } catch (error) {
    console.error("Rank drops could not be read", error);
    return null;
  }
}

/** @param {{ shown?: boolean, text: string, references: OverviewReference[] } | null | undefined} overview @param {string} domain @param {string[]} competitors */
function overviewRow(overview, domain, competitors) {
  if (!overview) return null;
  const own = overviewCitation(overview, domain);
  const sources = overview.references.map((ref) => ref.domain);
  return {
    shown: Boolean(overview.shown),
    cited: own.cited,
    citedRank: own.rank,
    citedUrl: own.url,
    rivalsCited: competitors.filter((rival) => sources.includes(rival)),
    sources: [...new Set(sources)].slice(0, 10),
    text: overview.text
  };
}
