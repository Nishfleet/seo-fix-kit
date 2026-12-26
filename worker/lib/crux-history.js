import { CRUX_METRICS, LCP_PARTS, lcpParts, parseCruxHistory, siteTrend } from "../../shared/crux-history.js";
import { registrableDomain } from "../../shared/link-graph.js";
import { cleanText } from "../../shared/text.js";
import { jobScope, paidPlanKey } from "./spend-budget.js";
import { safeFetch } from "../../shared/url-safety.js";

/** @typedef {{ owner_email?: string, access_mode?: string, target_url: string }} CruxJob */

const ENDPOINT = "https://chromeuxreport.googleapis.com/v1/records:queryHistoryRecord";
const CACHE_MS = 3 * 86_400_000;
const TIMEOUT_MS = 15_000;
const MAX_SITES = 4;

export const cruxKey = (/** @type {Env} */ env) =>
  String(env?.CRUX_API_KEY || env?.GOOGLE_PAGESPEED_API_KEY || env?.PAGESPEED_API_KEY || "").trim();

function originOf(/** @type {string} */ url) {
  try {
    const parsed = new URL(url);
    return /^https?:$/.test(parsed.protocol) ? parsed.origin : "";
  } catch {
    return "";
  }
}

async function originHistory(
  /** @type {Env} */ env,
  /** @type {string} */ origin,
  /** @type {(input: string | URL | Request, init?: RequestInit) => Promise<Response>} */ fetcher,
  /** @type {number} */ now
) {
  const key = `crux-history/${encodeURIComponent(origin)}.json`;
  const cached = await env.REPORTS?.get(key);
  if (cached) {
    const hit = await cached.json().catch(() => null);
    if (hit && now - Date.parse(hit.checkedAt) < CACHE_MS) return hit.history;
  }
  const response = await fetcher(`${ENDPOINT}?key=${encodeURIComponent(cruxKey(env))}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      origin,
      formFactor: "PHONE",
      metrics: [...Object.keys(CRUX_METRICS), ...Object.keys(LCP_PARTS)],
      collectionPeriodCount: 40
    }),
    signal: AbortSignal.timeout(TIMEOUT_MS)
  });
  if (response.status !== 404 && !response.ok) throw new Error(`Chrome UX Report answered ${response.status}`);
  const history = response.status === 404 ? null : parseCruxHistory(await response.json());
  await env.REPORTS?.put(key, JSON.stringify({ history, checkedAt: new Date(now).toISOString() }), {
    httpMetadata: { contentType: "application/json" }
  });
  return history;
}

export async function cruxHistoryForAudit(
  /** @type {Env} */ env,
  /** @type {CruxJob} */ job,
  /** @type {{ competitorUrls?: string[], fetcher?: (input: string | URL | Request, init?: RequestInit) => Promise<Response>, now?: number }} */ {
    competitorUrls = [],
    fetcher = safeFetch,
    now = Date.now()
  } = {}
) {
  if (!cruxKey(env)) return null;
  try {
    const plan = await paidPlanKey(env, String(job?.owner_email || ""), String(job?.access_mode || ""), jobScope(job));
    if (!plan) return null;
    const own = originOf(job.target_url);
    const origins = [...new Set([own, ...competitorUrls.map(originOf)].filter(Boolean))].slice(0, MAX_SITES);
    const histories = await Promise.all(
      origins.map((origin) => originHistory(env, origin, fetcher, now).catch(() => null))
    );
    const sites = origins
      .map((origin, index) => ({ origin, history: histories[index] }))
      .filter((row) => row.history)
      .map(({ origin, history }) => ({ origin, history, parts: lcpParts(history) }))
      .map(({ origin, history, parts }) => ({
        origin,
        domain: registrableDomain(origin),
        own: origin === own,
        periods: history.periods,
        series: history.series,
        trend: siteTrend(history),
        ...(parts ? { lcpParts: parts } : {})
      }));
    if (!sites.some((site) => site.own)) {
      return {
        status: "skipped",
        warnings: ["Chrome has too few real visitors on your site to publish field speed data yet."]
      };
    }
    return {
      status: "ready",
      checkedAt: new Date(now).toISOString(),
      provider: "Chrome UX Report History API (phones, 75th percentile, weekly)",
      updatedThrough: sites[0].periods.at(-1) || "",
      sites: [...sites.filter((site) => site.own), ...sites.filter((site) => !site.own)]
    };
  } catch (error) {
    return {
      status: "skipped",
      warnings: [
        `Chrome's field speed history could not be read: ${cleanText(/** @type {{ message?: string }} */ (error)?.message || "error", 200)}.`
      ]
    };
  }
}
