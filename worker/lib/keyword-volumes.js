import { siteMarket } from "./site-market.js";
import {
  KEYWORD_IDEA_CAPS,
  KEYWORD_MARKETS,
  KEYWORD_VOLUME_CAPS,
  buildKeywordVolumes,
  parseKeywordIdeas,
  pickVolumeKeywords,
  summarizeSeries
} from "../../shared/keyword-volume.js";
import { monthPoints } from "../../shared/keyword-trends.js";
import { hostKey } from "../../shared/search-data.js";
import { cleanText } from "../../shared/text.js";
import { openJson, sealJson, secretBoxConfigured } from "./secret-box.js";
import { vendorCallBilled } from "../../shared/spend-budget.js";
import { languageCode } from "../../shared/rank-tracking.js";
import { jobScope, monthlyAllowance, paidPlanKey, recordSpend } from "./spend-budget.js";
import { parseJson } from "./text.js";
import { safeFetch } from "../../shared/url-safety.js";

/** @typedef {(input: string, init?: RequestInit) => Promise<Response>} VolumeFetcher */
/** @typedef {{ year: number, month: number, count: number }} MonthCount A month's search count */
/** @typedef {Map<string, MonthCount[]>} KeywordSeries Each lowercased keyword's monthly counts */
/** @typedef {{ language: string, prior: number, googleGeo: number, googleLanguage: number }} KeywordMarket */
/** @typedef {{ label: string, secrets: (keyof Env)[], flag?: keyof Env, offFlag?: keyof Env, paid?: boolean }} VolumeProvider */
/** @typedef {(cost: number) => Promise<(error: unknown) => never>} VolumeCharge Takes the cost from the allowance; the function it returns refunds an unbilled call and rethrows */
/** @typedef {{ charge?: VolumeCharge }} VolumeOptions */
/** @typedef {(env: Env, market: string, keywords: string[], fetcher: VolumeFetcher, now: number, options?: VolumeOptions) => Promise<KeywordSeries>} SeriesFetcher */
/** @typedef {{ target_url?: unknown, owner_email?: unknown, access_mode?: unknown }} VolumeJob The audit job the volumes are for */
/** @typedef {{ keywordRows?: unknown[] | null, searchConsoleRows?: any[] | null, fetcher?: VolumeFetcher, now?: number }} VolumeInputs */

const TIMEOUT_MS = 30_000;
const CACHE_DAYS = 30;
const POOLED_DAYS = 180;
const DAY_MS = 86_400_000;
const BING_DEVICES = ["Computers", "Smartphones", "Tablets"];
const BING_URL = "https://adinsight.api.bingads.microsoft.com/AdInsight/v13/HistoricalSearchCount/Query";
const BING_SCOPE = "https://ads.microsoft.com/msads.manage offline_access";
const GOOGLE_ADS_VERSION = "v26";
const GOOGLE_ADS_BATCH = 1000;
const DATAFORSEO_URL = "https://api.dataforseo.com/v3/keywords_data/google_ads/search_volume/live";
const DATAFORSEO_BATCH = 1000;
export const DATAFORSEO_VOLUME_COST_USD = 0.075;
const MONTH_ENUM = [
  "JANUARY",
  "FEBRUARY",
  "MARCH",
  "APRIL",
  "MAY",
  "JUNE",
  "JULY",
  "AUGUST",
  "SEPTEMBER",
  "OCTOBER",
  "NOVEMBER",
  "DECEMBER"
];

/** @type {Readonly<Record<string, KeywordMarket>>} */
const MARKETS = KEYWORD_MARKETS;

/** @type {Readonly<Record<string, VolumeProvider>>} */
export const KEYWORD_VOLUME_PROVIDERS = Object.freeze({
  bing: {
    label: "Microsoft Advertising Ad Insight",
    secrets: [
      "MSADS_DEVELOPER_TOKEN",
      "MSADS_CLIENT_ID",
      "MSADS_REFRESH_TOKEN",
      "MSADS_CUSTOMER_ID",
      "MSADS_ACCOUNT_ID"
    ]
  },
  google_ads: {
    label: "Google Ads Keyword Planner",
    flag: "KEYWORD_PLANNER_ENABLED",
    secrets: ["GOOGLE_ADS_CUSTOMER_ID", "GOOGLE_ADS_CLIENT_ID", "GOOGLE_ADS_CLIENT_SECRET", "GOOGLE_ADS_REFRESH_TOKEN"]
  },
  dataforseo: {
    label: "DataForSEO",
    paid: true,
    offFlag: "KEYWORD_VOLUME_DATAFORSEO",
    secrets: ["DATAFORSEO_LOGIN", "DATAFORSEO_PASSWORD"]
  }
});

class VolumeError extends Error {
  /** @param {string} message @param {number} [status] */
  constructor(message, status = 0) {
    super(message);
    this.name = "VolumeError";
    this.status = status;
  }
}

/** @param {Env} env @param {string} key */
export function providerOn(env, key) {
  const provider = KEYWORD_VOLUME_PROVIDERS[key];
  if (provider.flag && String(env?.[provider.flag] || "").toLowerCase() !== "true") return false;
  if (provider.offFlag && String(env?.[provider.offFlag] || "").toLowerCase() === "false") return false;
  return provider.secrets.every((name) => String(env?.[name] || "").trim());
}

/** @param {Env} env */
export function keywordVolumeProviders(env) {
  return Object.keys(KEYWORD_VOLUME_PROVIDERS).filter((key) => providerOn(env, key));
}

/** @param {Env} env @param {string} ownerEmail @param {string} accessMode @param {Readonly<Record<string, number>>} caps @param {import("./spend-budget.js").FixPackScope | null} [scope] */
export async function paidPlanCap(env, ownerEmail, accessMode, caps, scope = null) {
  const plan = await paidPlanKey(env, ownerEmail, accessMode, scope);
  return plan ? caps[plan] || 0 : 0;
}

/** @param {Env} env @param {string} ownerEmail @param {string} [accessMode] @param {import("./spend-budget.js").FixPackScope | null} [scope] */
export function keywordVolumeCap(env, ownerEmail, accessMode = "", scope = null) {
  return paidPlanCap(env, ownerEmail, accessMode, KEYWORD_VOLUME_CAPS, scope);
}

/** @param {VolumeFetcher} fetcher @param {string} url @param {RequestInit} init @returns {Promise<any>} the vendor's JSON answer */
async function requestJson(fetcher, url, init) {
  /** @type {Response} */
  let response;
  try {
    response = await fetcher(url, { ...init, signal: AbortSignal.timeout(TIMEOUT_MS) });
  } catch (error) {
    const thrown = /** @type {Error | undefined} */ (error);
    const failed = new VolumeError(
      thrown?.name === "TimeoutError" ? "did not answer in 30 seconds" : "could not be reached"
    );
    if (thrown?.name === "TimeoutError" || thrown?.name === "AbortError") failed.name = thrown.name;
    throw failed;
  }
  /** @type {any} */
  const payload = await response.json().catch(() => null);
  if (!response.ok || !payload) {
    const detail = cleanText(
      payload?.error_description ||
        payload?.error?.message ||
        payload?.Errors?.[0]?.Message ||
        payload?.OperationErrors?.[0]?.Message ||
        payload?.Message ||
        "",
      160
    );
    throw new VolumeError(`HTTP ${response.status}${detail ? `: ${detail}` : ""}`, response.status);
  }
  return payload;
}

/** @type {Map<string, { token: string, expiresAt: number }>} */
const accessTokens = new Map();

/** @param {Env} env @param {VolumeFetcher} fetcher @param {number} now @returns {Promise<string>} */
async function microsoftAccessToken(env, fetcher, now) {
  const cached = accessTokens.get("bing");
  if (cached && cached.expiresAt > now + 60_000) return cached.token;
  const stored = await storedRefreshToken(env);
  /** @type {any} */
  let payload;
  try {
    payload = await microsoftTokenRequest(env, fetcher, stored || env.MSADS_REFRESH_TOKEN);
  } catch (error) {
    if (!stored || /** @type {VolumeError | undefined} */ (error)?.status !== 400) throw error;
    payload = await microsoftTokenRequest(env, fetcher, env.MSADS_REFRESH_TOKEN);
  }
  if (!payload.access_token) throw new VolumeError("Microsoft sign-in returned no access token");
  if (payload.refresh_token && payload.refresh_token !== stored) await saveRefreshToken(env, payload.refresh_token);
  accessTokens.set("bing", { token: payload.access_token, expiresAt: now + Number(payload.expires_in || 3600) * 1000 });
  return payload.access_token;
}

/** @param {Env} env @param {VolumeFetcher} fetcher @param {string | undefined} refreshToken */
function microsoftTokenRequest(env, fetcher, refreshToken) {
  const form = new URLSearchParams({
    client_id: /** @type {string} providerOn checked it is set */ (env.MSADS_CLIENT_ID),
    grant_type: "refresh_token",
    refresh_token: /** @type {string} the stored token, or MSADS_REFRESH_TOKEN, which providerOn checked */ (
      refreshToken
    ),
    scope: BING_SCOPE
  });
  if (env.MSADS_CLIENT_SECRET) form.set("client_secret", env.MSADS_CLIENT_SECRET);
  const tenant = encodeURIComponent(cleanText(env.MSADS_TENANT || "common", 60));
  return requestJson(fetcher, `https://login.microsoftonline.com/${tenant}/oauth2/v2.0/token`, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: form.toString()
  });
}

/** @param {Env} env */
async function storedRefreshToken(env) {
  if (!secretBoxConfigured(env)) return "";
  const row = await env.WAITLIST_DB.prepare(`SELECT sealed FROM keyword_volume_tokens WHERE provider = 'bing' LIMIT 1`)
    .first()
    .catch(() => null);
  if (!row?.sealed) return "";
  try {
    const value = await openJson(env, row.sealed, "keyword-volume-token:bing");
    return value?.seed === env.MSADS_REFRESH_TOKEN ? String(value.token || "") : "";
  } catch {
    return "";
  }
}

/** @param {Env} env @param {string} token */
async function saveRefreshToken(env, token) {
  if (!secretBoxConfigured(env)) return;
  const sealed = await sealJson(env, { token, seed: env.MSADS_REFRESH_TOKEN }, "keyword-volume-token:bing");
  await env.WAITLIST_DB.prepare(
    `INSERT INTO keyword_volume_tokens (provider, sealed, updated_at) VALUES ('bing', ?, ?) ON CONFLICT(provider) DO
      UPDATE SET sealed = excluded.sealed, updated_at = excluded.updated_at`
  )
    .bind(sealed, new Date().toISOString())
    .run();
}

/** @param {Date} date */
const dayParts = (date) => ({ Day: date.getUTCDate(), Month: date.getUTCMonth() + 1, Year: date.getUTCFullYear() });

/** @param {number} now */
export function bingDateRange(now) {
  const today = new Date(now);
  const end = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), 0));
  const start = new Date(Date.UTC(end.getUTCFullYear(), end.getUTCMonth() - 23, 1));
  return { StartDate: dayParts(start), EndDate: dayParts(end) };
}

/** @param {any} payload Ad Insight's JSON answer @returns {KeywordSeries} */
export function parseBingCounts(payload) {
  /** @type {KeywordSeries} */
  const out = new Map();
  for (const item of payload?.KeywordSearchCounts || []) {
    if (!item?.Keyword) continue;
    /** @type {Map<string, MonthCount>} */
    const months = new Map();
    for (const device of item.SearchCountsByAttributes || []) {
      for (const count of device?.HistoricalSearchCounts || []) {
        const date = count?.DayMonthAndYear;
        if (!date?.Year || !date?.Month) continue;
        const key = `${date.Year}-${date.Month}`;
        const row = months.get(key) || { year: Number(date.Year), month: Number(date.Month), count: 0 };
        row.count += Math.max(0, Number(count.SearchCount) || 0);
        months.set(key, row);
      }
    }
    out.set(String(item.Keyword).toLowerCase(), [...months.values()]);
  }
  return out;
}

/** @type {SeriesFetcher} */
async function fetchBing(env, market, keywords, fetcher, now) {
  const token = await microsoftAccessToken(env, fetcher, now);
  const payload = await requestJson(fetcher, BING_URL, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      authorization: `Bearer ${token}`,
      DeveloperToken: /** @type {string} providerOn checked all three are set */ (env.MSADS_DEVELOPER_TOKEN),
      CustomerId: /** @type {string} */ (env.MSADS_CUSTOMER_ID),
      CustomerAccountId: /** @type {string} */ (env.MSADS_ACCOUNT_ID)
    },
    body: JSON.stringify({
      Keywords: keywords,
      Language: MARKETS[market].language,
      PublisherCountries: [market],
      ...bingDateRange(now),
      TimePeriodRollup: "Monthly",
      Devices: BING_DEVICES
    })
  });
  return parseBingCounts(payload);
}

/** @param {any} payload Keyword Planner's JSON answer @returns {KeywordSeries} */
export function parseGoogleAdsMetrics(payload) {
  /** @type {KeywordSeries} */
  const out = new Map();
  for (const result of payload?.results || []) {
    const months = (result?.keywordMetrics?.monthlySearchVolumes || [])
      .map((/** @type {any} */ row) => ({
        year: Number(row?.year),
        month: MONTH_ENUM.indexOf(String(row?.month || "")) + 1,
        count: Number(row?.monthlySearches) || 0
      }))
      .filter((/** @type {MonthCount} */ row) => row.year && row.month);
    if (!months.length) continue;
    for (const text of [result.text, ...(result.closeVariants || [])]) {
      const key = String(text || "").toLowerCase();
      if (key && !out.has(key)) out.set(key, months);
    }
  }
  return out;
}

/** @param {Env} env @param {VolumeFetcher} fetcher @returns {Promise<(method: string, body: unknown) => Promise<any>>} */
async function googleAdsCaller(env, fetcher) {
  const token = await requestJson(fetcher, "https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: /** @type {string} providerOn checked it is set */ (env.GOOGLE_ADS_CLIENT_ID),
      client_secret: /** @type {string} */ (env.GOOGLE_ADS_CLIENT_SECRET),
      refresh_token: /** @type {string} */ (env.GOOGLE_ADS_REFRESH_TOKEN),
      grant_type: "refresh_token"
    }).toString()
  });
  const version = /^v\d+$/.test(String(env.GOOGLE_ADS_API_VERSION || ""))
    ? env.GOOGLE_ADS_API_VERSION
    : GOOGLE_ADS_VERSION;
  const customer = String(env.GOOGLE_ADS_CUSTOMER_ID).replace(/\D/g, "");
  const login = String(env.GOOGLE_ADS_LOGIN_CUSTOMER_ID || "").replace(/\D/g, "");
  return (method, body) =>
    requestJson(fetcher, `https://googleads.googleapis.com/${version}/customers/${customer}:${method}`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${token.access_token}`,
        ...(login ? { "login-customer-id": login } : {})
      },
      body: JSON.stringify(body)
    });
}

/** @param {string} market */
const googleAdsTargeting = (market) => ({
  language: `languageConstants/${MARKETS[market].googleLanguage}`,
  geoTargetConstants: [`geoTargetConstants/${MARKETS[market].googleGeo}`],
  keywordPlanNetwork: "GOOGLE_SEARCH"
});

/** @param {number} now @returns {{ historicalMetricsOptions?: { yearMonthRange: { start: { year: number, month: string }, end: { year: number, month: string } } } }} */
export function googleAdsMonthRange(now) {
  const today = new Date(now);
  const end = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() - 1, 1));
  const start = new Date(Date.UTC(end.getUTCFullYear(), end.getUTCMonth() - 46, 1));
  /** @param {Date} date */
  const part = (date) => ({ year: date.getUTCFullYear(), month: MONTH_ENUM[date.getUTCMonth()] });
  return { historicalMetricsOptions: { yearMonthRange: { start: part(start), end: part(end) } } };
}

/** @type {SeriesFetcher} */
async function fetchGoogleAds(env, market, keywords, fetcher, now = Date.now()) {
  const call = await googleAdsCaller(env, fetcher);
  /** @type {KeywordSeries} */
  const out = new Map();
  let range = googleAdsMonthRange(now);
  for (let index = 0; index < keywords.length; index += GOOGLE_ADS_BATCH) {
    const body = { keywords: keywords.slice(index, index + GOOGLE_ADS_BATCH), ...googleAdsTargeting(market) };
    /** @type {any} */
    let payload;
    try {
      payload = await call("generateKeywordHistoricalMetrics", { ...body, ...range });
    } catch (error) {
      if (!range.historicalMetricsOptions) throw error;
      range = {};
      payload = await call("generateKeywordHistoricalMetrics", body);
    }
    for (const [key, months] of parseGoogleAdsMetrics(payload)) out.set(key, months);
  }
  return out;
}

/** @param {any} payload DataForSEO's JSON answer @returns {KeywordSeries} */
export function parseDataForSeoVolumes(payload) {
  /** @type {KeywordSeries} */
  const out = new Map();
  for (const item of payload?.tasks?.[0]?.result || []) {
    const key = String(item?.keyword || "").toLowerCase();
    if (!key) continue;
    const months = (item.monthly_searches || [])
      .map((/** @type {any} */ row) => ({
        year: Number(row?.year),
        month: Number(row?.month),
        count: Number(row?.search_volume) || 0
      }))
      .filter((/** @type {MonthCount} */ row) => row.year && row.month >= 1 && row.month <= 12);
    if (months.length) out.set(key, months);
    else if (Number(item.search_volume) > 0) {
      const now = new Date();
      out.set(key, [{ year: now.getUTCFullYear(), month: now.getUTCMonth() + 1, count: Number(item.search_volume) }]);
    }
  }
  return out;
}

const DATAFORSEO_BAD_CHARACTERS = /[!@%^()={};~`<>?\\|,*]/;

/** @param {unknown} keyword */
export function dataForSeoKeywordOk(keyword) {
  const text = String(keyword || "").trim();
  return (
    text.length > 0 && text.length <= 80 && text.split(/\s+/).length <= 10 && !DATAFORSEO_BAD_CHARACTERS.test(text)
  );
}

/** @type {SeriesFetcher} */
async function fetchDataForSeo(env, market, keywords, fetcher, now, { charge } = {}) {
  const auth = btoa(`${String(env.DATAFORSEO_LOGIN).trim()}:${String(env.DATAFORSEO_PASSWORD).trim()}`);
  /** @type {KeywordSeries} */
  const out = new Map();
  const usable = keywords.filter(dataForSeoKeywordOk);
  for (let index = 0; index < usable.length; index += DATAFORSEO_BATCH) {
    const refund = await /** @type {VolumeCharge} DataForSEO is paid, so paidProviderVolumes always passes one */ (
      charge
    )(DATAFORSEO_VOLUME_COST_USD);
    /** @type {any} */
    let payload;
    try {
      payload = await requestJson(fetcher, DATAFORSEO_URL, {
        method: "POST",
        headers: { authorization: `Basic ${auth}`, "content-type": "application/json" },
        body: JSON.stringify([
          {
            keywords: usable.slice(index, index + DATAFORSEO_BATCH),
            location_code: MARKETS[market].googleGeo || 2840,
            language_code: languageCode(MARKETS[market].language)
          }
        ])
      });
      const status = Number(payload?.tasks?.[0]?.status_code);
      if (status !== 20000) throw new VolumeError(`answered ${status || "with no task"}`);
    } catch (error) {
      refund(error);
    }
    for (const [key, months] of parseDataForSeoVolumes(payload)) out.set(key, months);
  }
  return out;
}

/** @type {Record<string, SeriesFetcher>} */
const FETCHERS = { bing: fetchBing, google_ads: fetchGoogleAds, dataforseo: fetchDataForSeo };

/** @param {Env} env @param {string} provider @param {string} market @param {string[]} keywords @param {string} nowIso */
async function cachedSeries(env, provider, market, keywords, nowIso) {
  const fresh = new Date(Date.parse(nowIso) - CACHE_DAYS * DAY_MS).toISOString();
  /** @type {KeywordSeries} */
  const hits = new Map();
  for (let index = 0; index < keywords.length; index += 90) {
    const batch = keywords.slice(index, index + 90);
    /** @type {D1Result<{ keyword: string, payload_json: string }>} */
    const rows = await env.WAITLIST_DB.prepare(
      `SELECT keyword, payload_json FROM keyword_volume_cache WHERE provider = ? AND market = ? AND fetched_at >= ? AND
        keyword IN (${batch.map(() => "?").join(", ")})`
    )
      .bind(provider, market, fresh, ...batch)
      .all();
    for (const row of rows.results || []) hits.set(row.keyword, parseJson(row.payload_json, []));
  }
  return hits;
}

/** @param {Env} env @param {string} provider @param {string} market @param {string[]} keywords @param {KeywordSeries} fetched @param {string} nowIso */
async function keepMonths(env, provider, market, keywords, fetched, nowIso) {
  const statements = keywords.flatMap((keyword) =>
    monthPoints(fetched.get(keyword)).map(({ month, volume }) =>
      env.WAITLIST_DB.prepare(
        `INSERT INTO keyword_volume_months (provider, market, keyword, month, volume, updated_at) VALUES (?, ?, ?, ?, ?, ?)
          ON CONFLICT(provider, market, keyword, month) DO UPDATE SET volume = excluded.volume, updated_at =
          excluded.updated_at`
      ).bind(provider, market, keyword.toLowerCase(), month, volume, nowIso)
    )
  );
  try {
    for (let index = 0; index < statements.length; index += 100)
      await env.WAITLIST_DB.batch(statements.slice(index, index + 100));
  } catch (error) {
    console.error("Monthly keyword volumes could not be kept", error);
  }
}

/** @param {Env} env @param {string} provider @param {string} market @param {string[]} keywords @param {KeywordSeries} fetched @param {string} nowIso */
async function cacheSeries(env, provider, market, keywords, fetched, nowIso) {
  const statements = keywords.map((keyword) =>
    env.WAITLIST_DB.prepare(
      `INSERT INTO keyword_volume_cache (provider, market, keyword, payload_json, fetched_at) VALUES (?, ?, ?, ?, ?) ON
        CONFLICT(provider, market, keyword) DO UPDATE SET payload_json = excluded.payload_json, fetched_at =
        excluded.fetched_at`
    ).bind(provider, market, keyword, JSON.stringify(fetched.get(keyword) || []), nowIso)
  );
  for (let index = 0; index < statements.length; index += 50) {
    await env.WAITLIST_DB.batch(statements.slice(index, index + 50));
  }
  await keepMonths(env, provider, market, keywords, fetched, nowIso);
  await env.WAITLIST_DB.prepare(`DELETE FROM keyword_volume_cache WHERE fetched_at < ?`)
    .bind(new Date(Date.parse(nowIso) - 2 * CACHE_DAYS * DAY_MS).toISOString())
    .run();
}

/** @param {Env} env @param {string} provider @param {string} market @param {string[]} keywords @param {VolumeFetcher} fetcher @param {number} now @param {VolumeOptions} [options] */
async function providerVolumes(env, provider, market, keywords, fetcher, now, options = {}) {
  const nowIso = new Date(now).toISOString();
  const series = await cachedSeries(env, provider, market, keywords, nowIso);
  const missing = keywords.filter((keyword) => !series.has(keyword));
  if (missing.length) {
    const fetched = await FETCHERS[provider](env, market, missing, fetcher, now, options);
    await cacheSeries(env, provider, market, missing, fetched, nowIso);
    for (const keyword of missing) series.set(keyword, fetched.get(keyword) || []);
  }
  /** @type {Map<string, NonNullable<ReturnType<typeof summarizeSeries>>>} */
  const summaries = new Map();
  for (const [keyword, months] of series) {
    const summary = summarizeSeries(months);
    if (summary && summary.monthly > 0) summaries.set(keyword, summary);
  }
  return summaries;
}

/** @param {Env} env @param {VolumeJob} job @param {string} provider @param {string} market @param {string[]} keywords @param {VolumeFetcher} fetcher @param {number} now */
async function paidProviderVolumes(env, job, provider, market, keywords, fetcher, now) {
  const ownerEmail = String(job.owner_email || "");
  const plan = await paidPlanKey(env, ownerEmail, String(job.access_mode || ""), jobScope(job));
  if (!plan) throw new VolumeError("needs a paid plan");
  const allowance = await monthlyAllowance(env, ownerEmail, plan, now);
  /** @type {VolumeCharge} */
  const charge = async (cost) => {
    if (!(await allowance.take(cost))) throw new VolumeError("this month's data allowance is used up");
    return (error) => {
      if (!vendorCallBilled(error)) allowance.refund(cost);
      throw error;
    };
  };
  try {
    return await providerVolumes(env, provider, market, keywords, fetcher, now, { charge });
  } finally {
    await recordSpend(env, ownerEmail, `${provider}-volume`, allowance, now);
  }
}

/** @param {string} host */
async function hostHash(host) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`keyword-volume:${host}`));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

/** @param {Env} env @param {string} market @param {string} host @param {string} nowIso */
async function pooledLogRatios(env, market, host, nowIso) {
  const since = new Date(Date.parse(nowIso) - POOLED_DAYS * DAY_MS).toISOString();
  /** @type {D1Result<{ log_ratio: number }>} */
  const rows = await env.WAITLIST_DB.prepare(
    `SELECT log_ratio FROM keyword_volume_calibration WHERE market = ? AND host_hash != ? AND updated_at >= ? LIMIT 500`
  )
    .bind(market, await hostHash(host), since)
    .all();
  return (rows.results || []).map((row) => Number(row.log_ratio));
}

/** @param {Env} env @param {string} market @param {string} host @param {{ siteLogRatioMedian: number | null, calibration: { samples: number } }} volumes @param {string} nowIso */
async function saveSiteCalibration(env, market, host, volumes, nowIso) {
  if (volumes.siteLogRatioMedian === null || !volumes.calibration.samples) return;
  await env.WAITLIST_DB.prepare(
    `INSERT INTO keyword_volume_calibration (market, host_hash, log_ratio, samples, updated_at) VALUES (?, ?, ?, ?, ?)
      ON CONFLICT(market, host_hash) DO UPDATE SET log_ratio = excluded.log_ratio, samples = excluded.samples,
      updated_at = excluded.updated_at`
  )
    .bind(market, await hostHash(host), volumes.siteLogRatioMedian, volumes.calibration.samples, nowIso)
    .run();
}

/** @param {Env} env @param {VolumeJob} job @param {VolumeInputs} inputs */
export async function keywordVolumesForAudit(
  env,
  job,
  { keywordRows, searchConsoleRows, fetcher = safeFetch, now = Date.now() }
) {
  const providers = keywordVolumeProviders(env);
  if (!providers.length) return null;
  /** @type {string} */
  let host;
  try {
    host = hostKey(new URL(String(job?.target_url || "")).hostname);
  } catch {
    return null;
  }
  const rows = [...(keywordRows || []), ...(searchConsoleRows || [])];
  if (!host || !rows.length) return null;
  try {
    const cap = await keywordVolumeCap(
      env,
      String(job.owner_email || ""),
      String(job.access_mode || ""),
      jobScope(job)
    );
    const keywords = pickVolumeKeywords(rows, cap);
    if (!keywords.length) return null;
    const market = await siteMarket(env, String(job.owner_email || ""), host);
    const nowIso = new Date(now).toISOString();
    /** @type {string[]} */
    const warnings = [];
    /** @type {Record<string, Awaited<ReturnType<typeof providerVolumes>>>} */
    const results = {};
    for (const provider of providers) {
      if (provider !== "bing" && !MARKETS[market].googleGeo) continue;
      try {
        results[provider] = KEYWORD_VOLUME_PROVIDERS[provider].paid
          ? await paidProviderVolumes(env, job, provider, market, keywords, fetcher, now)
          : await providerVolumes(env, provider, market, keywords, fetcher, now);
      } catch (error) {
        warnings.push(
          `${KEYWORD_VOLUME_PROVIDERS[provider].label} search volumes could not be read: ${cleanText(/** @type {Error | undefined} */ (error)?.message || "error", 200)}.`
        );
      }
    }
    if (!results.bing && !results.google_ads && !results.dataforseo) return { status: "skipped", warnings };
    const volumes = buildKeywordVolumes({
      market,
      keywords,
      bing: results.bing,
      googleAds: results.google_ads,
      dataForSeo: results.dataforseo,
      searchConsoleRows: searchConsoleRows || [],
      pooledLogRatios: await pooledLogRatios(env, market, host, nowIso),
      cap,
      providers: Object.keys(results),
      warnings
    });
    await saveSiteCalibration(env, market, host, volumes, nowIso);
    return volumes;
  } catch (error) {
    return {
      status: "skipped",
      warnings: [
        `Search volumes could not be read: ${cleanText(/** @type {Error | undefined} */ (error)?.message || "error", 200)}.`
      ]
    };
  }
}

/** @param {Env} env @param {VolumeJob} job @param {VolumeInputs} inputs */
export async function keywordIdeasForAudit(env, job, { keywordRows, searchConsoleRows, fetcher = safeFetch }) {
  if (!providerOn(env, "google_ads")) return null;
  /** @type {string} */
  let host;
  try {
    host = hostKey(new URL(String(job?.target_url || "")).hostname);
  } catch {
    return null;
  }
  if (!host) return null;
  const market = await siteMarket(env, String(job?.owner_email || ""), host);
  if (!MARKETS[market].googleGeo) return null;
  try {
    const cap = await paidPlanCap(
      env,
      String(job.owner_email || ""),
      String(job.access_mode || ""),
      KEYWORD_IDEA_CAPS,
      jobScope(job)
    );
    if (!cap) return null;
    const rows = [...(keywordRows || []), ...(searchConsoleRows || [])];
    const known = pickVolumeKeywords(rows, 1000);
    const call = await googleAdsCaller(env, fetcher);
    const payload = await call("generateKeywordIdeas", {
      ...googleAdsTargeting(market),
      includeAdultKeywords: false,
      pageSize: Math.min(1000, cap * 5),
      ...(known.length
        ? { keywordAndUrlSeed: { url: String(job.target_url), keywords: known.slice(0, 10) } }
        : { urlSeed: { url: String(job.target_url) } })
    });
    const ideas = parseKeywordIdeas(payload, known, cap);
    return ideas.length
      ? { status: "ready", market, source: "Google Keyword Planner", seeds: known.slice(0, 10), ideas }
      : null;
  } catch (error) {
    return {
      status: "skipped",
      warnings: [
        `Keyword ideas could not be read: ${cleanText(/** @type {Error | undefined} */ (error)?.message || "error", 200)}.`
      ]
    };
  }
}
