import { KEYWORD_MARKETS } from "../../shared/keyword-volume.js";
import { languageCode } from "../../shared/rank-tracking.js";
import {
  BACKLINKS_HISTORY_COST_USD,
  BACKLINKS_SUMMARY_COST_USD,
  LABS_COST_USD,
  RESEARCH_ROWS,
  historyTrend,
  parseBacklinkHistory,
  parseBacklinkSummary,
  parseRankedKeywords,
  parseRelatedKeywords
} from "../../shared/research-data.js";
import { dataForSeoOn } from "./rank-tracking.js";
import { monthlyAllowance, paidPlanKey, recordSpend } from "./spend-budget.js";

const API = "https://api.dataforseo.com/v3";
const TIMEOUT_MS = 60_000;
const DAY_MS = 86_400_000;
const CACHE = { related: 30 * DAY_MS, ranked: 14 * DAY_MS, summary: 7 * DAY_MS, history: 30 * DAY_MS };

export const researchOn = (env) => dataForSeoOn(env) && String(env?.PAID_RESEARCH ?? "").trim() !== "false";

export class ResearchError extends Error {
  constructor(message, status) {
    super(message);
    this.status = status;
  }
}

function vendorFetch(input, init) {
  // eslint-disable-next-line no-restricted-globals -- fixed vendor API host above, never a user-supplied URL
  return fetch(input, init);
}

async function sha256(text) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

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

async function cached(env, key, maxAge, now, load) {
  const object = await env.REPORTS?.get(key);
  const body = object ? await object.json().catch(() => null) : null;
  if (body && now - Date.parse(body.checkedAt) < maxAge) return { ...body, cached: true };
  const fresh = { ...(await load()), checkedAt: new Date(now).toISOString() };
  await env.REPORTS?.put(key, JSON.stringify(fresh), { httpMetadata: { contentType: "application/json" } });
  return { ...fresh, cached: false };
}

async function withAllowance(env, who, vendor, now, run) {
  if (!researchOn(env))
    throw new ResearchError("Keyword and backlink research needs the data provider to be set up.", 503);
  const plan = await paidPlanKey(env, who.ownerEmail, who.accessMode);
  if (!plan)
    throw new ResearchError("Keyword and backlink research comes with a Fix Pack, Pro or Agency Workspace.", 402);
  const allowance = await monthlyAllowance(env, who.ownerEmail, plan, now);
  const charge = (cost) => {
    if (!allowance.take(cost))
      throw new ResearchError("This month's data allowance for your plan is used up. It resets on the 1st.", 429);
  };
  try {
    return await run(charge);
  } finally {
    await recordSpend(env, who.ownerEmail, vendor, allowance, now);
  }
}

const marketTask = (market) => ({
  location_code: KEYWORD_MARKETS[market]?.googleGeo || 2840,
  language_code: languageCode(KEYWORD_MARKETS[market]?.language)
});

export async function keywordResearch(
  env,
  who,
  { mode, seed, target, market },
  { fetcher = vendorFetch, now = Date.now() } = {}
) {
  const tag = `${market.toLowerCase()}-${marketTask(market).language_code}`;
  return withAllowance(env, who, "dataforseo-labs", now, async (charge) => {
    if (mode === "related") {
      const key = `research-cache/labs-related/${tag}/${await sha256(seed.toLowerCase())}.json`;
      return cached(env, key, CACHE.related, now, async () => {
        charge(LABS_COST_USD);
        const payload = await ask(
          env,
          "/dataforseo_labs/google/related_keywords/live",
          { keyword: seed, ...marketTask(market), depth: 2, limit: RESEARCH_ROWS },
          fetcher
        );
        return { mode, seed, market, keywords: parseRelatedKeywords(payload) };
      });
    }
    const key = `research-cache/labs-ranked/${tag}/${target}.json`;
    return cached(env, key, CACHE.ranked, now, async () => {
      charge(LABS_COST_USD);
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
      );
      return { mode, target, market, keywords: parseRankedKeywords(payload) };
    });
  });
}

export async function backlinkDepth(env, who, { target }, { fetcher = vendorFetch, now = Date.now() } = {}) {
  return withAllowance(env, who, "dataforseo-backlinks", now, async (charge) => {
    const [summary, history] = await Promise.all([
      cached(env, `link-cache/dataforseo-summary/${target}.json`, CACHE.summary, now, async () => {
        charge(BACKLINKS_SUMMARY_COST_USD);
        const payload = await ask(
          env,
          "/backlinks/summary/live",
          { target, include_subdomains: true, backlinks_status_type: "live", rank_scale: "one_hundred" },
          fetcher
        );
        return { summary: parseBacklinkSummary(payload) };
      }),
      cached(env, `link-cache/dataforseo-history/${target}.json`, CACHE.history, now, async () => {
        charge(BACKLINKS_HISTORY_COST_USD);
        const from = new Date(now - 366 * DAY_MS).toISOString().slice(0, 10);
        const payload = await ask(
          env,
          "/backlinks/history/live",
          { target, date_from: from, rank_scale: "one_hundred" },
          fetcher
        );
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
