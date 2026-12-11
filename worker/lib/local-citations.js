import { siteMarket } from "./site-market.js";
import { directoriesFor, tradesFor } from "../../shared/citation-directories.js";
import { KEYWORD_MARKETS } from "../../shared/keyword-volume.js";
import { GAP_RIVAL_CAPS, citationGap, rivalCitationQuery } from "../../shared/citation-gap.js";
import { citationQuery, citationResult } from "../../shared/local-seo-pack.js";
import { languageCode } from "../../shared/rank-tracking.js";
import { cleanText } from "../../shared/text.js";
import { runBounded } from "./bounded.js";
import { monthlyAllowance, jobScope, paidPlanKey, recordSpend } from "./spend-budget.js";

const SEARCH_URL = "https://google.serper.dev/search";
const TIMEOUT_MS = 20_000;
const CACHE_MS = 14 * 86_400_000;
const CONCURRENCY = 5;
const SEARCH_COST_USD = 0.001;
export const CITATION_CAPS = Object.freeze({ founder: 40, agency_workspace: 30, proof_monitoring: 30, fix_pack: 15 });

async function sha256(text) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

async function search(env, body, fetcher, now, allowance) {
  const key = `citation-cache/${await sha256(JSON.stringify(body))}.json`;
  const cached = await env.REPORTS?.get(key);
  if (cached) {
    const hit = await cached.json().catch(() => null);
    if (hit && now - Date.parse(hit.checkedAt) < CACHE_MS) return hit.organic;
  }
  if (!(await allowance.take(SEARCH_COST_USD))) return null;
  const response = await fetcher(SEARCH_URL, {
    method: "POST",
    headers: { "x-api-key": String(env.SERPER_API_KEY), "content-type": "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(TIMEOUT_MS)
  });
  if (!response.ok) throw new Error(`Google results API answered ${response.status}`);
  const payload = await response.json();
  const organic = (Array.isArray(payload?.organic) ? payload.organic : []).slice(0, 10).map((row) => ({
    url: String(row?.link || "").slice(0, 500),
    title: String(row?.title || "").slice(0, 200),
    snippet: String(row?.snippet || "").slice(0, 400)
  }));
  await env.REPORTS?.put(key, JSON.stringify({ organic, checkedAt: new Date(now).toISOString() }), {
    httpMetadata: { contentType: "application/json" }
  });
  return organic;
}

export async function localCitationsForAudit(env, job, { localSeo, fetcher = vendorFetch, now = Date.now() }) {
  if (!String(env?.SERPER_API_KEY || "").trim() || !localSeo?.enabled || !localSeo.businessName) return null;
  try {
    const ownerEmail = String(job?.owner_email || "");
    const plan = await paidPlanKey(env, ownerEmail, String(job?.access_mode || ""), jobScope(job));
    if (!plan) return null;
    const host = (() => {
      try {
        return new URL(job.target_url).hostname;
      } catch {
        return "";
      }
    })();
    const country = await siteMarket(env, ownerEmail, host);
    const trades = tradesFor(localSeo.businessName, ...(localSeo.localKeywords || []));
    const directories = directoriesFor(country, trades);
    const searchable = directories.filter((row) => row.searchable !== false).slice(0, CITATION_CAPS[plan] || 0);
    const allowance = await monthlyAllowance(env, ownerEmail, plan, now);
    const gl = country.toLowerCase();
    const hl = languageCode(KEYWORD_MARKETS[country]?.language);
    let skipped = 0;
    const checked = await runBounded(searchable, CONCURRENCY, async (directory) => {
      const organic = await search(
        env,
        { q: citationQuery(localSeo, directory.domain), gl, hl, num: 10 },
        fetcher,
        now,
        allowance
      ).catch(() => undefined);
      if (!organic) {
        if (organic === null) skipped += 1;
        return { id: directory.id, status: "unchecked" };
      }
      return { id: directory.id, ...citationResult(organic, directory.domain, localSeo) };
    });
    await recordSpend(env, ownerEmail, "serper-citations", allowance, now);
    return {
      status: "ready",
      country,
      trades,
      checkedAt: new Date(now).toISOString(),
      directories: directories.map((directory) => ({
        ...directory,
        ...(checked.find((row) => row.id === directory.id) || { status: "unchecked" })
      })),
      cost: { calls: allowance.calls, usd: Number(allowance.used.toFixed(4)) },
      warnings: skipped
        ? [`${skipped} directories were not checked because this month's Google data allowance is used up.`]
        : []
    };
  } catch (error) {
    return {
      status: "skipped",
      warnings: [`Directory listings could not be checked: ${cleanText(error?.message || "error", 200)}.`]
    };
  }
}

export async function competitorCitationsForAudit(
  env,
  job,
  { localSeo, localRankGrid, localCitations, fetcher = vendorFetch, now = Date.now() }
) {
  if (localCitations?.status !== "ready" || localRankGrid?.status !== "ready") return null;
  try {
    const ownerEmail = String(job?.owner_email || "");
    const plan = await paidPlanKey(env, ownerEmail, String(job?.access_mode || ""), jobScope(job));
    const rivals = (localRankGrid.rivals || [])
      .filter((rival) => rivalCitationQuery(rival))
      .slice(0, GAP_RIVAL_CAPS[plan] || 0);
    if (!rivals.length) return null;
    const business = {
      name: localSeo?.businessName || localRankGrid.business?.name || "",
      phone: localSeo?.phone || localRankGrid.business?.phone || "",
      address: localSeo?.address || localRankGrid.business?.address || "",
      website: localRankGrid.business?.website || ""
    };
    const host = (() => {
      try {
        return new URL(job.target_url).hostname;
      } catch {
        return "";
      }
    })();
    const gl = String(localCitations.country || "US").toLowerCase();
    const hl = languageCode(KEYWORD_MARKETS[localCitations.country]?.language);
    const allowance = await monthlyAllowance(env, ownerEmail, plan, now);
    const ask = (q) => search(env, { q, gl, hl, num: 10 }, fetcher, now, allowance).catch(() => null);
    const ownQuery = rivalCitationQuery(business);
    const [ownResults, ...rivalResults] = await runBounded(
      [ownQuery, ...rivals.map(rivalCitationQuery)],
      CONCURRENCY,
      (q) => (q ? ask(q) : Promise.resolve([]))
    );
    await recordSpend(env, ownerEmail, "serper-citation-gap", allowance, now);
    const answered = rivalResults.filter(Boolean).length;
    if (!answered) {
      return {
        status: "skipped",
        warnings: [
          "Where your Maps rivals are listed was not checked because this month's Google data allowance is used up."
        ]
      };
    }
    return {
      status: "ready",
      rivalsChecked: rivals.filter((_, index) => rivalResults[index]).map((rival) => rival.name),
      sources: citationGap({
        rivals,
        rivalResults: rivalResults.map((rows) => rows || []),
        ownResults: ownResults || [],
        business,
        listed: (localCitations.directories || []).filter((row) => row.status === "listed"),
        host
      }),
      cost: { calls: allowance.calls, usd: Number(allowance.used.toFixed(4)) }
    };
  } catch (error) {
    return {
      status: "skipped",
      warnings: [
        `Where your Maps rivals are listed could not be checked: ${cleanText(error?.message || "error", 200)}.`
      ]
    };
  }
}

function vendorFetch(input, init) {
  // eslint-disable-next-line no-restricted-globals -- fixed vendor API host above, never a user-supplied URL
  return fetch(input, init);
}
