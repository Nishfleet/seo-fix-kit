import {
  TIKTOK_AD_FIELDS,
  libraryCountries,
  metaArchiveQuery,
  parseMetaAds,
  parseTiktokAds,
  tiktokAdQuery
} from "../../shared/ad-libraries.js";

const TIMEOUT_MS = 30_000;
const CACHE_MS = 7 * 86_400_000;

export const metaAdsOn = (env) => Boolean(String(env?.META_AD_LIBRARY_TOKEN || "").trim());
export const tiktokAdsOn = (env) =>
  Boolean(String(env?.TIKTOK_ADLIB_CLIENT_KEY || "").trim() && String(env?.TIKTOK_ADLIB_CLIENT_SECRET || "").trim());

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

export async function metaAds(env, { domain, market }, { fetcher = vendorFetch, now = Date.now() } = {}) {
  const { countries, euOnly } = libraryCountries(market);
  return cachedLibrary(env, `ad-library/meta/${countries.join("-")}/${domain}.json`, now, async () => {
    const response = await fetcher(metaArchiveQuery(domain, countries, String(env.META_AD_LIBRARY_TOKEN).trim()), {
      signal: AbortSignal.timeout(TIMEOUT_MS)
    });
    const payload = await response.json().catch(() => null);
    if (!response.ok || payload?.error)
      throw new Error(`Meta Ad Library answered ${payload?.error?.code || response.status}`);
    return { countries, euOnly, ads: parseMetaAds(payload, domain, now) };
  });
}

async function tiktokToken(env, fetcher) {
  const response = await fetcher("https://open.tiktokapis.com/v2/oauth/token/", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_key: String(env.TIKTOK_ADLIB_CLIENT_KEY).trim(),
      client_secret: String(env.TIKTOK_ADLIB_CLIENT_SECRET).trim(),
      grant_type: "client_credentials"
    }),
    signal: AbortSignal.timeout(TIMEOUT_MS)
  });
  const payload = await response.json().catch(() => null);
  if (!response.ok || !payload?.access_token) throw new Error(`TikTok sign-in answered ${response.status}`);
  return payload.access_token;
}

export async function tiktokAds(env, { domain, market }, { fetcher = vendorFetch, now = Date.now() } = {}) {
  const { countries, euOnly } = libraryCountries(market);
  return cachedLibrary(env, `ad-library/tiktok/${countries[0]}/${domain}.json`, now, async () => {
    const token = await tiktokToken(env, fetcher);
    const response = await fetcher(
      `https://open.tiktokapis.com/v2/research/adlib/ad/query/?fields=${encodeURIComponent(TIKTOK_AD_FIELDS)}`,
      {
        method: "POST",
        headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
        body: JSON.stringify(tiktokAdQuery(domain, countries, now)),
        signal: AbortSignal.timeout(TIMEOUT_MS)
      }
    );
    const payload = await response.json().catch(() => null);
    const code = String(payload?.error?.code || "ok");
    if (!response.ok || code !== "ok") throw new Error(`TikTok ad library answered ${code}`);
    return { countries: [countries[0]], euOnly, ads: parseTiktokAds(payload, domain) };
  });
}

export async function libraryAds(env, { domain, market }, options = {}) {
  const run = async (on, load, label) => {
    if (!on) return { on: false };
    try {
      return { on: true, ...(await load(env, { domain, market }, options)) };
    } catch (error) {
      console.error(`${label} lookup failed`, error?.message);
      return { on: true, ads: [], error: `${label} didn't answer. Try again later.` };
    }
  };
  const [meta, tiktok] = await Promise.all([
    run(metaAdsOn(env), metaAds, "Meta Ad Library"),
    run(tiktokAdsOn(env), tiktokAds, "TikTok ad library")
  ]);
  return { meta, tiktok };
}
