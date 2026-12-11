import { vendorCallBilled } from "../../shared/spend-budget.js";
import {
  SCRAPECREATORS_COST_USD,
  libraryCountries,
  metaArchiveQuery,
  parseMetaAds,
  parseScMetaAds,
  parseScTiktokAds,
  pickMetaPage,
  scMetaAdsUrl,
  scMetaCompaniesUrl,
  scTiktokAdsUrl,
  tiktokRegion,
  TIKTOK_OUTSIDE_LIBRARY
} from "../../shared/ad-libraries.js";
import { monthlyAllowance, paidPlanKey, recordSpend } from "./spend-budget.js";

const TIMEOUT_MS = 30_000;
const CACHE_MS = 7 * 86_400_000;

const scrapeCreatorsKey = (env) => String(env?.SCRAPECREATORS_API_KEY || "").trim();
export const scrapeCreatorsOn = (env) => Boolean(scrapeCreatorsKey(env));
export const metaOfficialOn = (env) =>
  env?.META_AD_LIBRARY_ENABLED === "true" && Boolean(String(env?.META_AD_LIBRARY_TOKEN || "").trim());
export const metaAdsOn = (env) => metaOfficialOn(env) || scrapeCreatorsOn(env);
export const tiktokAdsOn = (env) => scrapeCreatorsOn(env);

class AllowanceSpent extends Error {}

function vendorFetch(input, init) {
  // eslint-disable-next-line no-restricted-globals -- fixed ad library API hosts, never a user-supplied URL
  return fetch(input, init);
}

async function cachedLibrary(env, key, now, load) {
  const object = await env.REPORTS?.get(key);
  const body = object ? await object.json().catch(() => null) : null;
  if (body && now - Date.parse(body.checkedAt) < CACHE_MS) return { ...body, cached: true };
  const fresh = { ...(await load()), checkedAt: new Date(now).toISOString() };
  await env.REPORTS?.put(key, JSON.stringify(fresh), { httpMetadata: { contentType: "application/json" } });
  return { ...fresh, cached: false };
}

async function scrapeCreators(env, url, { fetcher, allowance }) {
  if (!(await allowance.take(SCRAPECREATORS_COST_USD))) throw new AllowanceSpent("budget");
  try {
    const response = await fetcher(url, {
      headers: { "x-api-key": scrapeCreatorsKey(env) },
      signal: AbortSignal.timeout(TIMEOUT_MS)
    });
    if (response.status === 204) return null;
    const payload = await response.json().catch(() => null);
    if (!response.ok || payload?.success === false) throw new Error(`ScrapeCreators answered ${response.status}`);
    return payload;
  } catch (error) {
    if (!vendorCallBilled(error)) allowance.refund(SCRAPECREATORS_COST_USD);
    throw error;
  }
}

async function metaOfficial(env, { domain, market }, { fetcher, now }) {
  const { countries, euOnly } = libraryCountries(market);
  return cachedLibrary(env, `ad-library/meta/${countries.join("-")}/${domain}.json`, now, async () => {
    const response = await fetcher(metaArchiveQuery(domain, countries, String(env.META_AD_LIBRARY_TOKEN).trim()), {
      signal: AbortSignal.timeout(TIMEOUT_MS)
    });
    const payload = await response.json().catch(() => null);
    if (!response.ok || payload?.error)
      throw new Error(`Meta Ad Library answered ${payload?.error?.code || response.status}`);
    return { countries, euOnly, source: "meta", ads: parseMetaAds(payload, domain, now) };
  });
}

async function metaViaScrapeCreators(env, { domain, market }, { fetcher, now, allowance }) {
  const country = String(market || "").toUpperCase();
  return cachedLibrary(env, `ad-library/sc-meta/${country || "all"}/${domain}.json`, now, async () => {
    const page = pickMetaPage(await scrapeCreators(env, scMetaCompaniesUrl(domain), { fetcher, allowance }), domain);
    if (!page) return { countries: [], euOnly: false, source: "scrapecreators", page: null, ads: [] };
    const payload = await scrapeCreators(env, scMetaAdsUrl(page.id, country), { fetcher, allowance });
    return { countries: [], euOnly: false, source: "scrapecreators", page, ads: parseScMetaAds(payload, page, now) };
  });
}

async function tiktokViaScrapeCreators(env, { domain, market }, { fetcher, now, allowance }) {
  const region = tiktokRegion(market);
  if (!region) return { countries: [], euOnly: false, ads: [], note: TIKTOK_OUTSIDE_LIBRARY };
  return cachedLibrary(env, `ad-library/sc-tiktok/${region}/${domain}.json`, now, async () => {
    const payload = await scrapeCreators(env, scTiktokAdsUrl(domain, region), { fetcher, allowance });
    return { countries: [], euOnly: false, source: "scrapecreators", ads: parseScTiktokAds(payload, domain, now) };
  });
}

export async function libraryAds(env, who, { domain, market }, { fetcher = vendorFetch, now = Date.now() } = {}) {
  const off = { meta: { on: false }, tiktok: { on: false } };
  if (!metaAdsOn(env) && !tiktokAdsOn(env)) return off;
  const plan = scrapeCreatorsOn(env) ? await paidPlanKey(env, who.ownerEmail, who.accessMode, who.scope || null) : null;
  const allowance = plan ? await monthlyAllowance(env, who.ownerEmail, plan, now) : null;
  const run = async (on, load, label) => {
    if (!on) return { on: false };
    try {
      return { on: true, ...(await load(env, { domain, market }, { fetcher, now, allowance })) };
    } catch (error) {
      if (error instanceof AllowanceSpent)
        return {
          on: true,
          ads: [],
          error: "This month's data allowance for your plan is used up. It resets on the 1st."
        };
      console.error(`${label} lookup failed`, error?.message);
      return { on: true, ads: [], error: `${label} didn't answer. Try again later.` };
    }
  };
  try {
    const [meta, tiktok] = await Promise.all([
      run(
        metaOfficialOn(env) || Boolean(allowance),
        metaOfficialOn(env) ? metaOfficial : metaViaScrapeCreators,
        "Meta Ad Library"
      ),
      run(Boolean(allowance), tiktokViaScrapeCreators, "TikTok ad library")
    ]);
    return { meta, tiktok };
  } finally {
    if (allowance) await recordSpend(env, who.ownerEmail, "scrapecreators", allowance, now);
  }
}
