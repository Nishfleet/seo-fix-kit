import { vendorCallBilled } from "../../shared/spend-budget.js";
import {
  buildTrafficEstimate,
  parseRadarRank,
  parseSimilarwebProfile,
  parseTrancoRanks
} from "../../shared/traffic-estimate.js";
import { ResearchError, bulkTraffic, keywordResearch, researchOn } from "./paid-research.js";
import { monthlyAllowance, paidPlanKey, recordSpend } from "./spend-budget.js";

const DAY_MS = 86_400_000;
const RANK_CACHE_MS = 7 * DAY_MS;
const TIMEOUT_MS = 15_000;
const TRANCO_API = "https://tranco-list.eu/api/ranks/domain/";
const RADAR_API = "https://api.cloudflare.com/client/v4/radar/ranking/domain/";
const SIMILARWEB_API = "https://api.openwebninja.com/realtime-similarweb-data/website-traffic-profile";
const SIMILARWEB_CACHE_MS = 30 * DAY_MS;
export const SIMILARWEB_COST_USD = 0.005;

function rankFetch(input, init) {
  // eslint-disable-next-line no-restricted-globals -- fixed ranking API hosts above, the domain is validated by the caller
  return fetch(input, init);
}

export const trancoOn = (env) => String(env?.TRAFFIC_TRANCO ?? "").trim() !== "false";
export const radarOn = (env) => Boolean(String(env?.CLOUDFLARE_RADAR_TOKEN || "").trim());
export const similarwebOn = (env) => Boolean(String(env?.OPENWEBNINJA_API_KEY || "").trim());

async function cachedRank(env, key, now, load, maxAge = RANK_CACHE_MS) {
  const object = await env.REPORTS?.get(key);
  const body = object ? await object.json().catch(() => null) : null;
  if (body && now - Date.parse(body.checkedAt) < maxAge) return body.value;
  const value = await load();
  await env.REPORTS?.put(key, JSON.stringify({ value, checkedAt: new Date(now).toISOString() }), {
    httpMetadata: { contentType: "application/json" }
  });
  return value;
}

async function getJson(fetcher, url, headers = {}) {
  const response = await fetcher(url, { headers, signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (response.status === 404) return null;
  if (!response.ok) throw new Error(`Ranking API answered ${response.status}`);
  return response.json();
}

function trancoRank(env, target, fetcher, now) {
  return cachedRank(env, `traffic-cache/tranco/${target}.json`, now, async () =>
    parseTrancoRanks(await getJson(fetcher, `${TRANCO_API}${encodeURIComponent(target)}`))
  );
}

function radarRank(env, target, fetcher, now) {
  return cachedRank(env, `traffic-cache/radar/${target}.json`, now, async () =>
    parseRadarRank(
      await getJson(fetcher, `${RADAR_API}${encodeURIComponent(target)}`, {
        authorization: `Bearer ${String(env.CLOUDFLARE_RADAR_TOKEN).trim()}`
      })
    )
  );
}

async function similarwebVisits(env, who, plan, target, fetcher, now) {
  const allowance = await monthlyAllowance(env, who.ownerEmail, plan, now);
  try {
    return await cachedRank(
      env,
      `traffic-cache/similarweb/${target}.json`,
      now,
      async () => {
        if (!allowance.take(SIMILARWEB_COST_USD))
          throw new ResearchError("This month's data allowance for your plan is used up.", 429);
        try {
          const url = `${SIMILARWEB_API}?domain=${encodeURIComponent(target)}`;
          return parseSimilarwebProfile(
            await getJson(fetcher, url, { "x-api-key": String(env.OPENWEBNINJA_API_KEY).trim() })
          );
        } catch (error) {
          if (!vendorCallBilled(error)) allowance.refund(SIMILARWEB_COST_USD);
          throw error;
        }
      },
      SIMILARWEB_CACHE_MS
    );
  } finally {
    await recordSpend(env, who.ownerEmail, "openwebninja-traffic", allowance, now);
  }
}

async function settle(on, run) {
  if (!on) return { value: null, status: "off" };
  try {
    const value = await run();
    return { value, status: value ? "used" : "none" };
  } catch (error) {
    if (error instanceof ResearchError && error.status === 429) return { value: null, status: "capped" };
    console.error("Traffic source failed", error?.message || error);
    return { value: null, status: "failed" };
  }
}

export async function trafficEstimate(
  env,
  who,
  { target, own, market, measured, compare = [] },
  { fetcher, rankFetcher = rankFetch, now = Date.now() } = {}
) {
  const plan = await paidPlanKey(env, who.ownerEmail, who.accessMode, who.scope || null);
  if (!plan) throw new ResearchError("Traffic estimates come with a Fix Pack, Pro or Agency Workspace.", 402);
  const paid = researchOn(env);
  const overviewOf = (domain) =>
    keywordResearch(env, who, { mode: "overview", target: domain, market }, { fetcher, now }).then(
      (result) => result.overview
    );
  const calibrate = paid && own && target !== own && measured?.searchClicks > 0;
  const rivals = compare.filter((domain) => domain !== target);
  const [overview, ownOverview, tranco, radar, compared] = await Promise.all([
    settle(paid, () => overviewOf(target)),
    settle(calibrate, () => overviewOf(own)),
    settle(trancoOn(env), () => trancoRank(env, target, rankFetcher, now)),
    settle(radarOn(env), () => radarRank(env, target, rankFetcher, now)),
    settle(paid && rivals.length > 0, () =>
      bulkTraffic(env, who, { targets: [target, ...rivals], market }, { fetcher, now }).then((result) =>
        [target, ...rivals].map((domain) => result.rows.find((row) => row.domain === domain))
      )
    )
  ]);
  const modelMissing = overview.status !== "used";
  const similarweb = await settle(similarwebOn(env) && modelMissing, () =>
    similarwebVisits(env, who, plan, target, rankFetcher, now)
  );
  return {
    mode: "traffic",
    market,
    checkedAt: new Date(now).toISOString(),
    ...buildTrafficEstimate({
      target,
      own,
      overview: overview.value,
      ownOverview: ownOverview.value,
      tranco: tranco.value,
      radar: radar.value,
      similarweb: similarweb.value,
      compare: compared.value || [],
      measured,
      sources: {
        dataforseo: overview.status === "used" ? undefined : overview.status,
        tranco: tranco.status === "used" ? undefined : tranco.status,
        radar: radar.status === "used" ? undefined : radar.status,
        similarweb:
          similarweb.status === "used"
            ? undefined
            : similarweb.status === "off" && similarwebOn(env)
              ? "spare"
              : similarweb.status
      }
    })
  };
}
