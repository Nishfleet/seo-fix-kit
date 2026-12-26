import { buildTrafficEstimate, parseRadarRank, parseTrancoRanks } from "../../shared/traffic-estimate.js";
import { ResearchError, bulkTraffic, keywordResearch, researchOn } from "./paid-research.js";
import { paidPlanKey } from "./spend-budget.js";
import { safeFetch } from "../../shared/url-safety.js";

const DAY_MS = 86_400_000;
const RANK_CACHE_MS = 7 * DAY_MS;
const TIMEOUT_MS = 15_000;
const TRANCO_API = "https://tranco-list.eu/api/ranks/domain/";
const RADAR_API = "https://api.cloudflare.com/client/v4/radar/ranking/domain/";
/** @typedef {(input: string, init?: RequestInit) => Promise<Response>} RankFetcher */
/** @typedef {{ value: unknown, status: "off" | "used" | "none" | "capped" | "failed" }} Settled */

/** @param {Env | null | undefined} env */
export const trancoOn = (env) => String(env?.TRAFFIC_TRANCO ?? "").trim() !== "false";
/** @param {Env | null | undefined} env */
export const radarOn = (env) => Boolean(String(env?.CLOUDFLARE_RADAR_TOKEN || "").trim());

/** @param {Env} env @param {string} key @param {number} now @param {() => Promise<unknown>} load */
async function cachedRank(env, key, now, load) {
  const object = await env.REPORTS?.get(key);
  /** @type {{ value: unknown, checkedAt: string } | null} */
  const body = object ? await object.json().catch(() => null) : null;
  if (body && now - Date.parse(body.checkedAt) < RANK_CACHE_MS) return body.value;
  const value = await load();
  await env.REPORTS?.put(key, JSON.stringify({ value, checkedAt: new Date(now).toISOString() }), {
    httpMetadata: { contentType: "application/json" }
  });
  return value;
}

/** @param {RankFetcher} fetcher @param {string} url @param {Record<string, string>} [headers]
 * @returns {Promise<any>} the Tranco or Cloudflare Radar answer (vendor JSON), or null when the domain isn't ranked */
async function getJson(fetcher, url, headers = {}) {
  const response = await fetcher(url, { headers, signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (response.status === 404) return null;
  if (!response.ok) throw new Error(`Ranking API answered ${response.status}`);
  return response.json();
}

/** @param {Env} env @param {string} target @param {RankFetcher} fetcher @param {number} now */
function trancoRank(env, target, fetcher, now) {
  return cachedRank(env, `traffic-cache/tranco/${target}.json`, now, async () =>
    parseTrancoRanks(await getJson(fetcher, `${TRANCO_API}${encodeURIComponent(target)}`))
  );
}

/** @param {Env} env @param {string} target @param {RankFetcher} fetcher @param {number} now */
function radarRank(env, target, fetcher, now) {
  return cachedRank(env, `traffic-cache/radar/${target}.json`, now, async () =>
    parseRadarRank(
      await getJson(fetcher, `${RADAR_API}${encodeURIComponent(target)}`, {
        authorization: `Bearer ${String(env.CLOUDFLARE_RADAR_TOKEN).trim()}`
      })
    )
  );
}

/** @param {unknown} on @param {() => Promise<unknown>} run @returns {Promise<Settled>} */
async function settle(on, run) {
  if (!on) return { value: null, status: "off" };
  try {
    const value = await run();
    return { value, status: value ? "used" : "none" };
  } catch (error) {
    if (error instanceof ResearchError && error.status === 429) return { value: null, status: "capped" };
    console.error("Traffic source failed", /** @type {Error | undefined} */ (error)?.message || error);
    return { value: null, status: "failed" };
  }
}

/** @typedef {Parameters<typeof buildTrafficEstimate>[0]} TrafficInput */

/** @param {Env} env @param {import("./paid-research.js").ResearchWho} who
 * @param {{ target: string, own: string, market: string, measured?: { searchClicks?: number | null } | null, compare?: string[] }} input
 * @param {{ fetcher?: import("./paid-research.js").ResearchFetcher, rankFetcher?: RankFetcher, now?: number }} [options] */
export async function trafficEstimate(
  env,
  who,
  { target, own, market, measured, compare = [] },
  { fetcher, rankFetcher = safeFetch, now = Date.now() } = {}
) {
  const plan = await paidPlanKey(env, who.ownerEmail, who.accessMode, who.scope || null);
  if (!plan) throw new ResearchError("Traffic estimates come with a Fix Pack, Pro or Agency Workspace.", 402);
  const paid = researchOn(env);
  /** @param {string} domain */
  const overviewOf = (domain) =>
    keywordResearch(env, who, { mode: "overview", target: domain, market }, { fetcher, now }).then((result) =>
      "overview" in result ? result.overview : undefined
    );
  const calibrate = paid && own && target !== own && Number(measured?.searchClicks) > 0;

  const rivals = compare.filter((domain) => domain !== target);
  const [overview, ownOverview, tranco, radar, compared] = await Promise.all([
    settle(paid, () => overviewOf(target)),
    settle(calibrate, () => overviewOf(own)),
    settle(trancoOn(env), () => trancoRank(env, target, rankFetcher, now)),
    settle(radarOn(env), () => radarRank(env, target, rankFetcher, now)),
    settle(paid && rivals.length > 0, () =>
      bulkTraffic(env, who, { targets: [target, ...rivals], market }, { fetcher, now }).then((result) =>
        [target, ...rivals].map((domain) =>
          result.rows.find((/** @type {{ domain?: string }} */ row) => row.domain === domain)
        )
      )
    )
  ]);
  return {
    mode: "traffic",
    market,
    checkedAt: new Date(now).toISOString(),
    ...buildTrafficEstimate({
      target,
      own,
      overview: /** @type {TrafficInput["overview"]} @description what its source call resolves to */ (overview.value),
      ownOverview: /** @type {TrafficInput["ownOverview"]} @description what its source call resolves to */ (
        ownOverview.value
      ),
      tranco: /** @type {TrafficInput["tranco"]} @description what its source call resolves to */ (tranco.value),
      radar: /** @type {TrafficInput["radar"]} @description what its source call resolves to */ (radar.value),
      compare: /** @type {TrafficInput["compare"]} @description one row per asked domain */ (compared.value || []),
      measured,
      sources: {
        dataforseo: overview.status === "used" ? undefined : overview.status,
        tranco: tranco.status === "used" ? undefined : tranco.status,
        radar: radar.status === "used" ? undefined : radar.status
      }
    })
  };
}
