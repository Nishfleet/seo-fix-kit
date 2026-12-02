import { KEYWORD_MARKETS, marketFor, pickVolumeKeywords } from "../../shared/keyword-volume.js";
import { registrableDomain } from "../../shared/link-graph.js";
import {
  RANK_TRACKING_CAPS,
  keywordDifficulty,
  languageCode,
  parseOrganic,
  positionOf,
  rankSummary
} from "../../shared/rank-tracking.js";
import { cleanText } from "../../shared/text.js";
import { runBounded } from "./bounded.js";
import { paidPlanCap } from "./keyword-volumes.js";
import { lookupDomain } from "./link-graph.js";

const SERPER_URL = "https://google.serper.dev/search";
const TIMEOUT_MS = 20_000;
const CACHE_MS = 6 * 86_400_000;
const CONCURRENCY = 4;
export const SERP_COST_USD = 0.001;

/** @param {Partial<Env>} env */
export function rankTrackingOn(env) {
  return Boolean(String(env?.SERPER_API_KEY || "").trim());
}

/** @param {string} text */
async function sha256(text) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

/** @typedef {(input: string, init: RequestInit) => Promise<Response>} Fetcher */

/** @param {Env} env @param {string} keyword @param {string} market @param {Fetcher} fetcher @param {number} now */
export async function googleTop10(env, keyword, market, fetcher, now = Date.now()) {
  const gl = market.toLowerCase();
  const hl = languageCode(KEYWORD_MARKETS[market]?.language);
  const key = `serp-cache/${gl}-${hl}/${await sha256(keyword)}.json`;
  const cached = await env.REPORTS?.get(key);
  if (cached) {
    const body = await cached.json().catch(() => null);
    if (body && now - Date.parse(body.checkedAt) < CACHE_MS) return { ...body, cached: true };
  }
  const response = await fetcher(SERPER_URL, {
    method: "POST",
    headers: { "x-api-key": String(env.SERPER_API_KEY), "content-type": "application/json" },
    body: JSON.stringify({ q: keyword, gl, hl, num: 10 }),
    signal: AbortSignal.timeout(TIMEOUT_MS)
  });
  if (!response.ok) throw new Error(`Google results API answered ${response.status}`);
  const result = { organic: parseOrganic(await response.json()), checkedAt: new Date(now).toISOString() };
  await env.REPORTS?.put(key, JSON.stringify(result), { httpMetadata: { contentType: "application/json" } });
  return { ...result, cached: false };
}

/** @param {Env} env @param {string} domain @param {Map<string, Promise<number | null>>} memo */
function authorityOf(env, domain, memo) {
  if (!memo.has(domain)) {
    memo.set(
      domain,
      lookupDomain(env, domain).then((row) => (row ? row.authority : null))
    );
  }
  return /** @type {Promise<number | null>} */ (memo.get(domain));
}

export async function rankTrackingForAudit(
  env,
  job,
  { keywordRows, searchConsoleRows, competitorUrls, fetcher = vendorFetch, now = Date.now() }
) {
  if (!rankTrackingOn(env)) return null;
  const domain = registrableDomain(job?.target_url);
  const rows = [...(keywordRows || []), ...(searchConsoleRows || [])];
  if (!domain || !rows.length) return null;
  try {
    const cap = await paidPlanCap(
      env,
      String(job.owner_email || ""),
      String(job.access_mode || ""),
      RANK_TRACKING_CAPS
    );
    const keywords = pickVolumeKeywords(rows, cap);
    if (!keywords.length) return null;
    const competitors = [...new Set((competitorUrls || []).map(registrableDomain).filter(Boolean))]
      .filter((value) => value !== domain)
      .slice(0, 5);
    const market = marketFor(domain, env.KEYWORD_VOLUME_COUNTRY);
    const memo = new Map();
    const warnings = [];
    let calls = 0;
    const results = await runBounded(keywords, CONCURRENCY, async (keyword) => {
      try {
        const serp = await googleTop10(env, keyword, market, fetcher, now);
        if (!serp.cached) calls += 1;
        const own = positionOf(serp.organic, domain);
        const authorities = await Promise.all(serp.organic.map((row) => authorityOf(env, row.domain, memo)));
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
            authority: authorities[index]
          }))
        };
      } catch (error) {
        warnings.push(
          `Google positions for "${keyword}" could not be read: ${cleanText(error?.message || "error", 160)}.`
        );
        return null;
      }
    });
    const ranked = results.filter(Boolean);
    if (!ranked.length) return { status: "skipped", warnings };
    return {
      status: "ready",
      market,
      domain,
      competitors,
      checkedAt: new Date(now).toISOString(),
      provider: "Google results via serper.dev",
      cost: { calls, usd: Number((calls * SERP_COST_USD).toFixed(4)) },
      keywords: ranked,
      summary: rankSummary(ranked),
      warnings
    };
  } catch (error) {
    return {
      status: "skipped",
      warnings: [`Google positions could not be read: ${cleanText(error?.message || "error", 200)}.`]
    };
  }
}

/** @type {Fetcher} */
function vendorFetch(input, init) {
  // eslint-disable-next-line no-restricted-globals -- fixed vendor API host above, never a user-supplied URL
  return fetch(input, init);
}
