import { siteMarket } from "./site-market.js";
import { KEYWORD_MARKETS, normalizeKeyword, pickVolumeKeywords } from "../../shared/keyword-volume.js";
import {
  GRID_KEYWORD_CAPS,
  MAPS_COST_USD,
  affordableKeywords,
  gridPoints,
  gridSetting,
  keywordGridSummary,
  parsePlaces,
  rankAt,
  rivalProfiles,
  pickPin,
  topRivals
} from "../../shared/local-rank-grid.js";
import { sameAddressBusinesses } from "../../shared/local-depth.js";
import { languageCode } from "../../shared/rank-tracking.js";
import { cleanText } from "../../shared/text.js";
import { runBounded } from "./bounded.js";
import { lookupDomain } from "./link-graph.js";
import { monthlyAllowance, jobScope, paidPlanKey, recordSpend } from "./spend-budget.js";
import { PAID_DATA_DEADLINE_MS, vendorCallBilled } from "../../shared/spend-budget.js";
import { safeFetch } from "../../shared/url-safety.js";

/** @typedef {{ website?: string, authority?: unknown }} GridRival */

/** @typedef {{ owner_email?: string, access_mode?: string, target_url: string }} GridJob */
/** @typedef {{ enabled?: boolean, businessName?: string, phone?: string, address?: string, localKeywords?: string[], gridSize?: number, gridSpacingKm?: number }} LocalGridInput */

const MAPS_URL = "https://google.serper.dev/maps";
const PLACES_URL = "https://google.serper.dev/places";
const TIMEOUT_MS = 20_000;
const CACHE_MS = 6 * 86_400_000;
const CONCURRENCY = 5;

const zoomFor = (/** @type {number} */ spacingKm) =>
  spacingKm <= 0.5 ? 15 : spacingKm <= 1 ? 14 : spacingKm <= 3 ? 13 : 12;

class BudgetSpent extends Error {}

export function localRankGridOn(/** @type {Env} */ env) {
  return Boolean(String(env?.SERPER_API_KEY || "").trim());
}

async function sha256(/** @type {string} */ text) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

async function serperPlaces(
  /** @type {Env} */ env,
  /** @type {string} */ url,
  /** @type {Record<string, unknown>} */ body,
  /** @type {(input: string | URL | Request, init?: RequestInit) => Promise<Response>} */ fetcher,
  /** @type {number} */ now,
  /** @type {Awaited<ReturnType<typeof monthlyAllowance>>} */ allowance
) {
  const key = `maps-cache/${await sha256(`${url} ${JSON.stringify(body)}`)}.json`;
  const cached = await env.REPORTS?.get(key);
  if (cached) {
    const hit = await cached.json().catch(() => null);
    if (hit && now - Date.parse(hit.checkedAt) < CACHE_MS) return hit.places;
  }
  if (!(await allowance.take(MAPS_COST_USD))) throw new BudgetSpent("budget");
  let places;
  try {
    const response = await fetcher(url, {
      method: "POST",
      headers: { "x-api-key": String(env.SERPER_API_KEY), "content-type": "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(TIMEOUT_MS)
    });
    if (!response.ok) throw new Error(`Google Maps results API answered ${response.status}`);
    places = parsePlaces(await response.json());
  } catch (error) {
    if (!vendorCallBilled(error)) allowance.refund(MAPS_COST_USD);
    throw error;
  }
  await env.REPORTS?.put(key, JSON.stringify({ places, checkedAt: new Date(now).toISOString() }), {
    httpMetadata: { contentType: "application/json" }
  }).catch(() => null);
  return places;
}

function gridKeywords(
  /** @type {LocalGridInput} */ localSeo,
  /** @type {NonNullable<Parameters<typeof pickVolumeKeywords>[0]>} */ rows,
  /** @type {number} */ cap
) {
  const own = (localSeo.localKeywords || []).map(normalizeKeyword).filter(Boolean);
  const fromSearch = pickVolumeKeywords(rows, cap * 2);
  return [...new Set([...own, ...fromSearch])].slice(0, cap);
}

export async function localRankGridForAudit(
  /** @type {Env} */ env,
  /** @type {GridJob} */ job,
  /** @type {{ localSeo?: LocalGridInput, keywordRows?: NonNullable<Parameters<typeof pickVolumeKeywords>[0]>, searchConsoleRows?: NonNullable<Parameters<typeof pickVolumeKeywords>[0]>, fetcher?: (input: string | URL | Request, init?: RequestInit) => Promise<Response>, now?: number }} */ {
    localSeo,
    keywordRows = [],
    searchConsoleRows = [],
    fetcher = safeFetch,
    now = Date.now()
  }
) {
  if (!localRankGridOn(env) || !localSeo?.enabled || !localSeo.businessName) return null;
  try {
    const ownerEmail = String(job?.owner_email || "");
    const plan = await paidPlanKey(env, ownerEmail, String(job?.access_mode || ""), jobScope(job));
    const wanted = gridKeywords(
      localSeo,
      [...keywordRows, ...searchConsoleRows],
      plan ? GRID_KEYWORD_CAPS[/** @type {keyof typeof GRID_KEYWORD_CAPS} */ (plan)] : 0
    );
    if (!wanted.length) return null;
    const { size, spacingKm } = gridSetting(localSeo.gridSize, localSeo.gridSpacingKm);
    const host = (() => {
      try {
        return new URL(job.target_url).hostname;
      } catch {
        return "";
      }
    })();
    const market = await siteMarket(env, String(job?.owner_email || ""), host);
    const gl = market.toLowerCase();
    const hl = languageCode(KEYWORD_MARKETS[/** @type {keyof typeof KEYWORD_MARKETS} */ (market)]?.language);
    const allowance = await monthlyAllowance(env, ownerEmail, plan, now);
    /** @type {string[]} */
    const warnings = [];
    const keywords = wanted.slice(
      0,
      Math.max(1, affordableKeywords(wanted.length, size, allowance.left, MAPS_COST_USD))
    );
    if (keywords.length < wanted.length) {
      warnings.push(
        `A ${size}\u00d7${size} grid for every keyword would pass this month's Google data allowance, so ${keywords.length} of ${wanted.length} keywords were checked. Pick a smaller grid to cover more.`
      );
    }
    let budgetSpent = false;
    const finish = async (/** @type {{ status: string, [key: string]: unknown }} */ result) => {
      await recordSpend(env, ownerEmail, "serper-maps", allowance, now);
      if (budgetSpent) {
        warnings.push(
          "This month's Google data allowance for your plan is used up, so part of the Maps grid was not checked. It resets on the 1st."
        );
      }
      return { ...result, warnings };
    };

    const query = [localSeo.businessName, localSeo.address].filter(Boolean).join(", ");
    let located;
    try {
      located = await serperPlaces(env, PLACES_URL, { q: query, gl, hl }, fetcher, now, allowance);
    } catch (error) {
      if (error instanceof BudgetSpent) budgetSpent = true;
      else throw error;
      return finish({ status: "skipped" });
    }
    const pin = pickPin(located, {
      name: localSeo.businessName,
      phone: localSeo.phone,
      address: localSeo.address
    });
    if (!pin || !Number.isFinite(pin.lat) || !Number.isFinite(pin.lng)) {
      warnings.push(`Google Maps has no listing that matches "${cleanText(localSeo.businessName, 80)}".`);
      return finish({ status: "skipped" });
    }
    const business = {
      name: localSeo.businessName,
      listedName: pin.title,
      cid: pin.cid,
      placeId: pin.placeId,
      lat: pin.lat,
      lng: pin.lng,
      rating: pin.rating,
      ratingCount: pin.ratingCount,
      category: pin.category,
      website: pin.website,
      phone: pin.phone,
      address: pin.address
    };
    const points = gridPoints(pin.lat, pin.lng, size, spacingKm);
    const jobs = keywords.flatMap((keyword) => points.map((point) => ({ keyword, point })));
    const startedAt = Date.now();
    let outOfTime = false;
    const answers = await runBounded(jobs, CONCURRENCY, async ({ keyword, point }) => {
      if (Date.now() - startedAt > PAID_DATA_DEADLINE_MS) {
        outOfTime = true;
        return { keyword, places: [], cell: { ...point, rank: null, top3: [] } };
      }
      try {
        const places = await serperPlaces(
          env,
          MAPS_URL,
          { q: keyword, ll: `@${point.lat},${point.lng},${zoomFor(spacingKm)}z`, gl, hl },
          fetcher,
          now,
          allowance
        );
        return {
          keyword,
          places: places.slice(0, 10),
          cell: {
            ...point,
            rank: rankAt(places, business),
            top3: places.slice(0, 3).map((/** @type {{ title: string }} */ p) => p.title)
          }
        };
      } catch (error) {
        if (error instanceof BudgetSpent) budgetSpent = true;
        return { keyword, places: [], cell: { ...point, rank: null, top3: [] } };
      }
    });
    if (outOfTime) {
      warnings.push(
        "Google Maps answered slowly, so part of the grid was not checked this time. It is checked on the next audit."
      );
    }
    const rows = keywords.map((keyword) => {
      const cells = answers.filter((cell) => cell.keyword === keyword).map((answer) => answer.cell);
      return { keyword, cells, summary: keywordGridSummary(cells), rivals: topRivals(cells, business) };
    });
    if (!rows.some((row) => row.summary.points > 0)) return finish({ status: "skipped" });
    const neighbours = business.address
      ? await serperPlaces(env, PLACES_URL, { q: business.address, gl, hl }, fetcher, now, allowance).catch(() => [])
      : [];
    const sameAddress = sameAddressBusinesses(
      [...located, ...neighbours, ...answers.flatMap((answer) => answer.places)],
      business
    );
    return finish({
      status: "ready",
      market,
      business,
      size,
      spacingKm,
      checkedAt: new Date(now).toISOString(),
      provider: "Google Maps results via serper.dev",
      cost: { calls: allowance.calls, usd: Number(allowance.used.toFixed(4)) },
      keywords: rows,
      sameAddress,
      rivals: rivalProfiles(
        answers.map((answer) => answer.places.slice(0, 3)),
        business
      )
    });
  } catch (error) {
    return {
      status: "skipped",
      warnings: [
        `The Google Maps rank grid could not be read: ${cleanText(/** @type {{ message?: string }} */ (error)?.message || "error", 200)}.`
      ]
    };
  }
}

/** @param {any} env worker env
 * @param {any} grid a ready map grid; its top 3 rivals get the authority of their website's domain, from our link graph
 * @returns {Promise<void>} */
export async function addRivalAuthority(env, grid) {
  const rivals = (grid?.rivals || []).filter((/** @type {GridRival} */ rival) => rival?.website).slice(0, 3);
  await Promise.all(
    rivals.map(async (/** @type {GridRival} */ rival) => {
      const row = await lookupDomain(env, rival.website).catch(() => null);
      if (row?.found) rival.authority = row.authority;
    })
  );
}
