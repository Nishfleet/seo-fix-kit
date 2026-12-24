import { GOOGLE_UPDATES, updateClickWindows } from "../../shared/google-updates.js";
import { loadGoogleUpdates } from "./site-notes.js";
import { base64UrlDecode, googleConfigured, sealingConfigured, tokenKeyBytes } from "./google-config.js";
import { cleanPlaceActions, linkAttributeValues } from "../../shared/profile-actions.js";
import { jobScope, paidDataCovers } from "./spend-budget.js";
import { AI_ASSISTANT_SOURCES } from "../../shared/ai-assistants.js";
import {
  buildSearchPerformance,
  hostKey,
  keywordRowsFromSearchConsole,
  pickAnalyticsProperty,
  pickSearchConsoleSite,
  pageKey,
  searchDataDateRanges
} from "../../shared/search-data.js";
import {
  SEARCH_CONSOLE_ROW_LIMIT,
  brandToken,
  buildSearchOpportunities,
  inspectionCandidates,
  isBrandQuery,
  propertyIsSubsection,
  vanishedPages
} from "../../shared/search-opportunities.js";
import { pickListing } from "../../shared/google-listing-rules.js";
import { listingStatus } from "../../shared/gbp-status.js";
import { aiSearchPages, GENERATIVE_AI_SCOPE, generativeAiRange } from "../../shared/ai-search-pages.js";
import { siteLocations } from "../../shared/multi-location.js";
import {
  keywordQuery,
  performanceQuery,
  performanceRanges,
  summarizePerformance
} from "../../shared/gbp-performance.js";
import { searchQualityPages } from "../../shared/quality-audit.js";
import {
  buildSearchPulse,
  buildSearchRanges,
  rangePageChanges,
  searchHistoryRanges,
  searchPulseRanges
} from "../../shared/search-pulse.js";
import { analyticsPagesFromTraffic, trafficSourceForAudit } from "./analytics-sources.js";
import { latestTrafficAlert, loadSearchHistory, saveSearchHistory } from "./search-history.js";
import { runBounded } from "./bounded.js";
import { cleanText, safeHostname } from "./text.js";
import { safeFetch } from "../../shared/url-safety.js";

export const GOOGLE_SCOPES = {
  searchConsole: "https://www.googleapis.com/auth/webmasters.readonly",
  analytics: "https://www.googleapis.com/auth/analytics.readonly",
  business: "https://www.googleapis.com/auth/business.manage",
  merchant: "https://www.googleapis.com/auth/content",
  ads: "https://www.googleapis.com/auth/adwords",
  indexing: "https://www.googleapis.com/auth/indexing",
  youtube: "https://www.googleapis.com/auth/youtube.readonly",
  youtubeAnalytics: "https://www.googleapis.com/auth/yt-analytics.readonly",
  sitemaps: "https://www.googleapis.com/auth/webmasters",
  docs: "https://www.googleapis.com/auth/drive.file"
};
export const OPTIONAL_GOOGLE_SCOPES = [
  "business",
  "merchant",
  "ads",
  "indexing",
  "youtube",
  "youtubeAnalytics",
  "sitemaps",
  "docs"
];
export const sitemapScopeReady = (env) => String(env?.GOOGLE_SITEMAP_SCOPE_READY || "").toLowerCase() === "true";
export const GOOGLE_CALLBACK_PATH = "/api/google/callback";
export const GOOGLE_STATE_COOKIE = "sfk_google_oauth";
export const GOOGLE_STATE_TTL_SECONDS = 600;

const AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth";
const TOKEN_URL = "https://oauth2.googleapis.com/token";
const REVOKE_URL = "https://oauth2.googleapis.com/revoke";
const SEARCH_CONSOLE_API = "https://searchconsole.googleapis.com/webmasters/v3";
const ANALYTICS_ADMIN_API = "https://analyticsadmin.googleapis.com/v1beta";
const ANALYTICS_DATA_API = "https://analyticsdata.googleapis.com/v1beta";
const REQUEST_TIMEOUT_MS = 15_000;
const ACCOUNT_SUMMARY_PAGE_SIZE = 200;
const MAX_ACCOUNT_SUMMARY_PAGES = 50;
const ANALYTICS_STREAM_CONCURRENCY = 5;
const BUSINESS_ACCOUNTS_API = "https://mybusinessaccountmanagement.googleapis.com/v1/accounts";
const BUSINESS_INFO_API = "https://mybusinessbusinessinformation.googleapis.com/v1";
const BUSINESS_READ_MASK =
  "name,title,phoneNumbers,storefrontAddress,websiteUri,regularHours,specialHours,categories,profile,metadata,serviceItems,serviceArea";
const BUSINESS_REVIEWS_API = "https://mybusiness.googleapis.com/v4";
const MERCHANT_API = "https://merchantapi.googleapis.com";
const BUSINESS_PERFORMANCE_API = "https://businessprofileperformance.googleapis.com/v1";
const BUSINESS_VERIFICATIONS_API = "https://mybusinessverifications.googleapis.com/v1";
const PLACE_ACTIONS_API = "https://mybusinessplaceactions.googleapis.com/v1";
const MAX_LISTING_ACCOUNTS = 5;
const MERCHANT_PAGE_SIZE = 1000;
const URL_INSPECTION_API = "https://searchconsole.googleapis.com/v1/urlInspection/index:inspect";
const LONG_WINDOW_DAYS = 90;
const KEY_INFO = new TextEncoder().encode("seofixkit google tokens v1");

export class GoogleApiError extends Error {
  constructor(message, { status = 0, code = "", cause } = {}) {
    super(message, cause === undefined ? undefined : { cause });
    this.name = "GoogleApiError";
    this.status = status;
    this.code = code;
  }
}

function base64Url(bytes) {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

const aesKeyCache = new Map();

async function aesKeyFrom(bytes) {
  const cacheKey = base64Url(bytes);
  if (!aesKeyCache.has(cacheKey)) {
    aesKeyCache.set(
      cacheKey,
      crypto.subtle
        .importKey("raw", bytes, "HKDF", false, ["deriveKey"])
        .then((base) =>
          crypto.subtle.deriveKey(
            { name: "HKDF", hash: "SHA-256", salt: new Uint8Array(32), info: KEY_INFO },
            base,
            { name: "AES-GCM", length: 256 },
            false,
            ["encrypt", "decrypt"]
          )
        )
    );
  }
  return aesKeyCache.get(cacheKey);
}

function aesKey(env) {
  return aesKeyFrom(tokenKeyBytes(env));
}

function previousAesKey(env) {
  const bytes = tokenKeyBytes(env, "GOOGLE_TOKEN_KEY_PREVIOUS");
  return bytes.length >= 32 ? aesKeyFrom(bytes) : null;
}

export async function sealSecret(env, plaintext, context) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const sealed = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv, additionalData: new TextEncoder().encode(context) },
    await aesKey(env),
    new TextEncoder().encode(String(plaintext))
  );
  return `v1.${base64Url(iv)}.${base64Url(new Uint8Array(sealed))}`;
}

async function openWith(key, parts, context) {
  try {
    const plain = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv: base64UrlDecode(parts[1]), additionalData: new TextEncoder().encode(context) },
      await key,
      base64UrlDecode(parts[2])
    );
    return new TextDecoder().decode(plain);
  } catch {
    return null;
  }
}

export async function openSecretWithKey(env, sealed, context) {
  const parts = String(sealed || "").split(".");
  if (parts.length !== 3 || parts[0] !== "v1") return { plain: null, previousKey: false };
  const plain = await openWith(aesKey(env), parts, context);
  if (plain !== null) return { plain, previousKey: false };
  const previous = previousAesKey(env);
  const old = previous ? await openWith(previous, parts, context) : null;
  return { plain: old, previousKey: old !== null };
}

export async function openSecret(env, sealed, context) {
  return (await openSecretWithKey(env, sealed, context)).plain;
}

export const tokenContext = (ownerEmail) => `google-refresh-token:${ownerEmail.toLowerCase()}`;

export function stateContext() {
  return "google-oauth-state";
}

export async function pkcePair() {
  const verifier = base64Url(crypto.getRandomValues(new Uint8Array(32)));
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier));
  return { verifier, challenge: base64Url(new Uint8Array(digest)) };
}

export function randomState() {
  return base64Url(crypto.getRandomValues(new Uint8Array(24)));
}

export function authorizationUrl(env, { redirectUri, state, challenge, loginHint = "", extras = [] }) {
  const url = new URL(AUTH_URL);
  url.search = new URLSearchParams({
    client_id: String(env.GOOGLE_OAUTH_CLIENT_ID || ""),
    redirect_uri: redirectUri,
    response_type: "code",
    scope: [
      "openid",
      "email",
      GOOGLE_SCOPES.searchConsole,
      GOOGLE_SCOPES.analytics,
      ...extras.filter((key) => OPTIONAL_GOOGLE_SCOPES.includes(key)).map((key) => GOOGLE_SCOPES[key])
    ].join(" "),
    access_type: "offline",
    prompt: "consent",
    include_granted_scopes: "true",
    state,
    code_challenge: challenge,
    code_challenge_method: "S256",
    ...(loginHint ? { login_hint: loginHint } : {})
  }).toString();
  return url.toString();
}

const RETRY_STATUSES = new Set([429, 500, 502, 503, 504]);
const RETRY_DELAYS_MS = [300, 900];
const MAX_RETRY_AFTER_MS = 3_000;
const MAX_CONCURRENT_REQUESTS = 6;
const READ_ONLY_POST =
  /^https:\/\/(?:oauth2\.googleapis\.com\/token|analyticsdata\.googleapis\.com\/v1beta\/properties\/\d+:run(?:Report|RealtimeReport)|searchconsole\.googleapis\.com\/(?:webmasters\/v3\/sites\/[^/]+\/searchAnalytics\/query|v1\/urlInspection\/index:inspect))$/;

let activeRequests = 0;
const waitingRequests = [];

async function withRequestSlot(run) {
  if (activeRequests >= MAX_CONCURRENT_REQUESTS) await new Promise((resolve) => waitingRequests.push(resolve));
  activeRequests += 1;
  try {
    return await run();
  } finally {
    activeRequests -= 1;
    waitingRequests.shift()?.();
  }
}

export function retryAfterMs(response, now = Date.now()) {
  const value = response.headers.get("retry-after");
  if (!value) return null;
  const seconds = Number(value);
  if (Number.isFinite(seconds)) return Math.max(0, seconds * 1000);
  const at = Date.parse(value);
  return Number.isNaN(at) ? null : Math.max(0, at - now);
}

export function canRetryGoogleRequest(url, method = "GET") {
  return method === "GET" || READ_ONLY_POST.test(String(url));
}

const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function googleFetch(url, init = {}) {
  const retries = canRetryGoogleRequest(url, init.method || "GET") ? RETRY_DELAYS_MS.length : 0;
  for (let attempt = 0; ; attempt += 1) {
    let response;
    try {
      response = await withRequestSlot(() =>
        safeFetch(url, { ...init, redirect: "manual", signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) })
      );
    } catch (error) {
      if (attempt < retries && error?.name !== "TimeoutError") {
        await pause(RETRY_DELAYS_MS[attempt]);
        continue;
      }
      throw new GoogleApiError("Google did not answer in time. Try again.", { code: "network", cause: error });
    }
    if (attempt >= retries || !RETRY_STATUSES.has(response.status)) return response;
    const asked = retryAfterMs(response);
    if (asked !== null && asked > MAX_RETRY_AFTER_MS) return response;
    response.body?.cancel().catch(() => {});
    await pause(Math.max(asked ?? 0, RETRY_DELAYS_MS[attempt] + Math.floor(Math.random() * 100)));
  }
}

async function googleError(response) {
  const payload = await response.json().catch(() => ({}));
  const code = String(payload?.error?.status || payload?.error || "");
  const message = cleanText(payload?.error?.message || payload?.error_description || "", 240);
  return new GoogleApiError(message || `Google answered ${response.status}.`, { status: response.status, code });
}

async function tokenRequest(env, params) {
  const response = await googleFetch(TOKEN_URL, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: String(env.GOOGLE_OAUTH_CLIENT_ID || ""),
      client_secret: String(env.GOOGLE_OAUTH_CLIENT_SECRET || ""),
      ...params
    }).toString()
  });
  if (!response.ok) throw await googleError(response);
  return response.json();
}

function idTokenEmail(idToken) {
  try {
    const payload = JSON.parse(new TextDecoder().decode(base64UrlDecode(String(idToken || "").split(".")[1] || "")));
    return payload?.email_verified === false ? "" : cleanText(payload?.email || "", 200);
  } catch {
    return "";
  }
}

export async function exchangeCode(env, { code, verifier, redirectUri }) {
  const payload = await tokenRequest(env, {
    grant_type: "authorization_code",
    code,
    code_verifier: verifier,
    redirect_uri: redirectUri
  });
  return {
    accessToken: String(payload.access_token || ""),
    refreshToken: String(payload.refresh_token || ""),
    scope: String(payload.scope || ""),
    googleEmail: idTokenEmail(payload.id_token)
  };
}

async function googleApi(accessToken, url, body) {
  const response = await googleFetch(url, {
    method: body === undefined ? "GET" : "POST",
    headers: {
      authorization: `Bearer ${accessToken}`,
      ...(body === undefined ? {} : { "content-type": "application/json" })
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) })
  });
  if (!response.ok) throw await googleError(response);
  return response.json();
}

export function grantedScopes(scope) {
  const granted = new Set(String(scope || "").split(/\s+/));
  return Object.fromEntries(Object.entries(GOOGLE_SCOPES).map(([key, scope]) => [key, granted.has(scope)]));
}

export async function listSearchConsoleSites(accessToken) {
  const payload = await googleApi(accessToken, `${SEARCH_CONSOLE_API}/sites`);
  return (Array.isArray(payload?.siteEntry) ? payload.siteEntry : [])
    .filter((site) => site?.siteUrl && site.permissionLevel !== "siteUnverifiedUser")
    .map((site) => ({ siteUrl: String(site.siteUrl), permissionLevel: String(site.permissionLevel || "") }));
}

export async function listAnalyticsProperties(accessToken) {
  const properties = [];
  const seen = new Set();
  const tokens = new Set();
  let pageToken = "";
  for (let page = 0; page < MAX_ACCOUNT_SUMMARY_PAGES; page += 1) {
    const query = `pageSize=${ACCOUNT_SUMMARY_PAGE_SIZE}${pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : ""}`;
    const payload = await googleApi(accessToken, `${ANALYTICS_ADMIN_API}/accountSummaries?${query}`);
    for (const account of payload?.accountSummaries || []) {
      for (const property of account?.propertySummaries || []) {
        const id = String(property?.property || "");
        if (!/^properties\/\d+$/.test(id) || seen.has(id)) continue;
        seen.add(id);
        properties.push({
          property: id,
          displayName: cleanText(property.displayName || id, 120),
          account: cleanText(account.displayName || "", 120),
          hosts: []
        });
      }
    }
    pageToken = String(payload?.nextPageToken || "");
    if (!pageToken || tokens.has(pageToken)) break;
    tokens.add(pageToken);
  }
  return properties;
}

async function analyticsPropertyHosts(accessToken, propertyId) {
  try {
    const streams = await googleApi(accessToken, `${ANALYTICS_ADMIN_API}/${propertyId}/dataStreams`);
    return (streams?.dataStreams || [])
      .map((stream) => {
        try {
          return hostKey(new URL(stream?.webStreamData?.defaultUri || "").hostname);
        } catch {
          return "";
        }
      })
      .filter(Boolean);
  } catch {
    return [];
  }
}

export async function findAnalyticsProperty(accessToken, properties, host) {
  const wanted = hostKey(host);
  if (!wanted || !properties.length) return null;
  const brand = brandToken(wanted);
  const named = (property) => {
    const text = `${property.displayName} ${property.account}`.toLowerCase().replace(/[^a-z0-9.]/g, "");
    return text.includes(wanted) || (brand && text.includes(brand));
  };
  const candidates = [...properties.filter(named), ...properties.filter((property) => !named(property))];
  let found = false;
  const looked = await runBounded(candidates, ANALYTICS_STREAM_CONCURRENCY, async (property) => {
    if (found) return null;
    const hosts = await analyticsPropertyHosts(accessToken, property.property);
    property.hosts = hosts;
    if (pickAnalyticsProperty([property], wanted)) found = true;
    return property;
  });
  return pickAnalyticsProperty(looked.filter(Boolean), wanted);
}

export async function readAnalyticsProperty(accessToken, propertyId) {
  if (!/^properties\/\d+$/.test(String(propertyId || ""))) return null;
  try {
    const property = await googleApi(accessToken, `${ANALYTICS_ADMIN_API}/${propertyId}`);
    if (String(property?.name || "") !== propertyId) return null;
    return { property: propertyId, displayName: cleanText(property.displayName || propertyId, 120) };
  } catch (error) {
    if (error instanceof GoogleApiError && [400, 403, 404].includes(error.status)) return null;
    throw error;
  }
}

function searchAnalytics(accessToken, siteUrl, range, dimensions) {
  return querySearchAnalytics(accessToken, siteUrl, {
    ...range,
    dimensions,
    type: "web",
    rowLimit: SEARCH_CONSOLE_ROW_LIMIT,
    dataState: "final"
  });
}

function freshSearchAnalytics(accessToken, siteUrl, range, dimensions, dataState) {
  return querySearchAnalytics(accessToken, siteUrl, {
    ...range,
    dimensions,
    type: "web",
    rowLimit: SEARCH_CONSOLE_ROW_LIMIT,
    dataState
  }).catch(() => null);
}

const AI_PAGE_ROWS = 1000;

function generativeAiPageRows(accessToken, siteUrl, range) {
  const covered = generativeAiRange(range);
  if (!covered) return Promise.resolve(null);
  return querySearchAnalytics(accessToken, siteUrl, {
    ...covered,
    dimensions: ["page"],
    type: "web",
    scope: GENERATIVE_AI_SCOPE,
    rowLimit: AI_PAGE_ROWS,
    dataState: "final"
  }).catch(() => null);
}

const DISCOVER_NEWS_ROWS = 250;

function surfaceRows(accessToken, siteUrl, range, type) {
  return querySearchAnalytics(accessToken, siteUrl, {
    ...range,
    dimensions: ["page"],
    type,
    rowLimit: DISCOVER_NEWS_ROWS,
    dataState: "all"
  })
    .then((rows) =>
      rows.map((row) => ({
        keys: [String(row?.keys?.[0] || "")],
        clicks: Number(row?.clicks || 0),
        impressions: Number(row?.impressions || 0)
      }))
    )
    .catch(() => []);
}

export async function discoverNewsRows(accessToken, siteUrl, ranges) {
  const [discover, discoverBefore, googleNews, googleNewsBefore] = await Promise.all([
    surfaceRows(accessToken, siteUrl, ranges.current, "discover"),
    surfaceRows(accessToken, siteUrl, ranges.previous, "discover"),
    surfaceRows(accessToken, siteUrl, ranges.current, "googleNews"),
    surfaceRows(accessToken, siteUrl, ranges.previous, "googleNews")
  ]);
  if (!discover.length && !googleNews.length) return null;
  return {
    range: ranges.current,
    discover: { current: discover, previous: discoverBefore },
    googleNews: { current: googleNews, previous: googleNewsBefore }
  };
}

export async function visualSearchRows(accessToken, siteUrl, ranges) {
  const [current, previous] = await Promise.all([
    surfaceRows(accessToken, siteUrl, ranges.current, "webMultimodal"),
    surfaceRows(accessToken, siteUrl, ranges.previous, "webMultimodal")
  ]);
  return { range: ranges.current, current, previous };
}

export async function publishUrlNotification(accessToken, url, type = "URL_UPDATED") {
  return googleApi(accessToken, "https://indexing.googleapis.com/v3/urlNotifications:publish", { url, type });
}

export async function querySearchAnalytics(accessToken, siteUrl, request) {
  const payload = await googleApi(
    accessToken,
    `${SEARCH_CONSOLE_API}/sites/${encodeURIComponent(siteUrl)}/searchAnalytics/query`,
    request
  );
  return Array.isArray(payload?.rows) ? payload.rows : [];
}

export async function inspectUrl(accessToken, siteUrl, url) {
  const payload = await googleApi(accessToken, URL_INSPECTION_API, { inspectionUrl: url, siteUrl });
  return payload?.inspectionResult || null;
}

export async function listSitemaps(accessToken, siteUrl) {
  const payload = await googleApi(accessToken, `${SEARCH_CONSOLE_API}/sites/${encodeURIComponent(siteUrl)}/sitemaps`);
  return Array.isArray(payload?.sitemap) ? payload.sitemap : [];
}

export async function submitSitemap(accessToken, siteUrl, feedpath) {
  const response = await googleFetch(
    `${SEARCH_CONSOLE_API}/sites/${encodeURIComponent(siteUrl)}/sitemaps/${encodeURIComponent(feedpath)}`,
    { method: "PUT", headers: { authorization: `Bearer ${accessToken}` } }
  );
  if (!response.ok) throw await googleError(response);
}

async function inspectUrls(accessToken, siteUrl, urls) {
  const results = await runBounded(urls, 5, async (url) => {
    try {
      const result = await inspectUrl(accessToken, siteUrl, url);
      return result ? { url, result } : null;
    } catch {
      return null;
    }
  });
  const done = results.filter(Boolean);
  return done.length ? done : null;
}

async function analyticsLandingPages(accessToken, property, range, host) {
  const payload = await googleApi(accessToken, `${ANALYTICS_DATA_API}/${property}:runReport`, {
    dateRanges: [range],
    dimensions: [{ name: "hostName" }, { name: "landingPage" }],
    metrics: [{ name: "sessions" }, { name: "keyEvents" }, { name: "totalRevenue" }],
    dimensionFilter: {
      filter: { fieldName: "sessionDefaultChannelGroup", stringFilter: { matchType: "EXACT", value: "Organic Search" } }
    },
    orderBys: [{ metric: { metricName: "sessions" }, desc: true }],
    limit: 1000
  });
  const wanted = hostKey(host);
  const pages = [];
  for (const row of payload?.rows || []) {
    const [hostName, landingPage] = (row?.dimensionValues || []).map((value) => String(value?.value || ""));
    if (hostKey(hostName) !== wanted || !landingPage.startsWith("/")) continue;
    const [sessions, keyEvents, revenue] = (row?.metricValues || []).map((value) => Number(value?.value || 0));
    pages.push({ path: landingPage.split("?")[0], sessions, keyEvents, revenue });
  }
  return { pages, currencyCode: String(payload?.metadata?.currencyCode || "") };
}

export function organicGoogleSessions(rows = [], host = "") {
  const wanted = hostKey(host);
  let sessions = 0;
  for (const row of rows) {
    const hostName = String(row?.dimensionValues?.[0]?.value || "");
    if (wanted && hostKey(hostName) !== wanted) continue;
    sessions += Number(row?.metricValues?.[0]?.value || 0) || 0;
  }
  return sessions;
}

async function analyticsConsentGap(accessToken, property, range, host) {
  const [organic, daily] = await Promise.all([
    googleApi(accessToken, `${ANALYTICS_DATA_API}/${property}:runReport`, {
      dateRanges: [range],
      dimensions: [{ name: "hostName" }],
      metrics: [{ name: "sessions" }],
      dimensionFilter: {
        andGroup: {
          expressions: [
            {
              filter: {
                fieldName: "sessionDefaultChannelGroup",
                stringFilter: { matchType: "EXACT", value: "Organic Search" }
              }
            },
            { filter: { fieldName: "sessionSource", stringFilter: { matchType: "EXACT", value: "google" } } }
          ]
        }
      },
      limit: 100
    }),
    googleApi(accessToken, `${ANALYTICS_DATA_API}/${property}:runReport`, {
      dateRanges: [range],
      dimensions: [{ name: "date" }],
      metrics: [{ name: "activeUsers" }, { name: "eventCount" }],
      limit: 100
    })
  ]);
  return {
    organicGoogleSessions: organicGoogleSessions(organic?.rows || [], host),
    daily: (daily?.rows || []).map((row) => ({
      date: String(row?.dimensionValues?.[0]?.value || ""),
      activeUsers: Number(row?.metricValues?.[0]?.value || 0) || 0,
      eventCount: Number(row?.metricValues?.[1]?.value || 0) || 0
    }))
  };
}

export { AI_ASSISTANT_SOURCES };
const AI_SOURCE_REGEX =
  ".*(chatgpt\\.com|openai\\.com|perplexity\\.ai|gemini\\.google\\.com|bard\\.google\\.com|copilot\\.microsoft\\.com|copilot\\.cloud\\.microsoft|claude\\.ai|chat\\.deepseek\\.com|meta\\.ai|you\\.com).*";

export function aiReferralSummary(rows = [], host = "") {
  const wanted = hostKey(host);
  const bySource = new Map();
  const byPage = new Map();
  let sessions = 0;
  let keyEvents = 0;
  for (const row of rows) {
    const [hostName, source, landingPage] = (row?.dimensionValues || []).map((value) => String(value?.value || ""));
    if (wanted && hostKey(hostName) !== wanted) continue;
    const name = AI_ASSISTANT_SOURCES.find(([, pattern]) => pattern.test(source.toLowerCase()))?.[0];
    if (!name) continue;
    const [rowSessions, rowEvents] = (row?.metricValues || []).map((value) => Number(value?.value || 0));
    sessions += rowSessions;
    keyEvents += rowEvents;
    const entry = bySource.get(name) || { source: name, sessions: 0, keyEvents: 0 };
    entry.sessions += rowSessions;
    entry.keyEvents += rowEvents;
    bySource.set(name, entry);
    const path = landingPage.split("?")[0] || "/";
    byPage.set(path, (byPage.get(path) || 0) + rowSessions);
  }
  return {
    sessions,
    keyEvents,
    sources: [...bySource.values()].sort((a, b) => b.sessions - a.sessions),
    pages: [...byPage]
      .map(([path, count]) => ({ path, sessions: count }))
      .sort((a, b) => b.sessions - a.sessions)
      .slice(0, 10)
  };
}

async function analyticsAiReferrals(accessToken, property, range, host) {
  const payload = await googleApi(accessToken, `${ANALYTICS_DATA_API}/${property}:runReport`, {
    dateRanges: [range],
    dimensions: [{ name: "hostName" }, { name: "sessionSource" }, { name: "landingPage" }],
    metrics: [{ name: "sessions" }, { name: "keyEvents" }],
    dimensionFilter: {
      filter: { fieldName: "sessionSource", stringFilter: { matchType: "FULL_REGEXP", value: AI_SOURCE_REGEX } }
    },
    orderBys: [{ metric: { metricName: "sessions" }, desc: true }],
    limit: 500
  });
  return aiReferralSummary(payload?.rows || [], host);
}

const perSession = (events, sessions) => (sessions > 0 ? Math.round((events / sessions) * 1000) / 1000 : null);

export function aiReferralReport(organic = { pages: [] }, ai = { sessions: 0, keyEvents: 0, pages: [] }, aiPaths = []) {
  const organicSessions = organic.pages.reduce((sum, page) => sum + page.sessions, 0);
  const organicEvents = organic.pages.reduce((sum, page) => sum + page.keyEvents, 0);
  const visited = new Set(aiPaths);
  return {
    ai: {
      sessions: ai.sessions,
      keyEvents: ai.keyEvents,
      keyEventsPerSession: perSession(ai.keyEvents, ai.sessions),
      sources: ai.sources || [],
      pages: ai.pages || []
    },
    organic: {
      sessions: organicSessions,
      keyEvents: organicEvents,
      keyEventsPerSession: perSession(organicEvents, organicSessions)
    },
    strongInGoogleNoAi: organic.pages
      .filter((page) => page.sessions > 0 && !visited.has(page.path))
      .slice(0, 20)
      .map((page) => ({ path: page.path, organicSessions: page.sessions, keyEvents: page.keyEvents }))
  };
}

export async function ga4AiReferralReport(accessToken, property, range, host) {
  const [organic, aiRows] = await Promise.all([
    analyticsLandingPages(accessToken, property, range, host),
    googleApi(accessToken, `${ANALYTICS_DATA_API}/${property}:runReport`, {
      dateRanges: [range],
      dimensions: [{ name: "hostName" }, { name: "sessionSource" }, { name: "landingPage" }],
      metrics: [{ name: "sessions" }, { name: "keyEvents" }],
      dimensionFilter: {
        filter: { fieldName: "sessionSource", stringFilter: { matchType: "FULL_REGEXP", value: AI_SOURCE_REGEX } }
      },
      orderBys: [{ metric: { metricName: "sessions" }, desc: true }],
      limit: 1000
    })
  ]);
  const rows = aiRows?.rows || [];
  const wanted = hostKey(host);
  const aiPaths = rows
    .filter((row) => !wanted || hostKey(String(row?.dimensionValues?.[0]?.value || "")) === wanted)
    .map((row) => String(row?.dimensionValues?.[2]?.value || "").split("?")[0] || "/");
  return {
    ...aiReferralReport(organic, aiReferralSummary(rows, host), aiPaths),
    currencyCode: organic.currencyCode
  };
}

async function businessLocations(accessToken) {
  const accounts = await googleApi(accessToken, `${BUSINESS_ACCOUNTS_API}?pageSize=20`);
  const names = (accounts?.accounts || [])
    .map((account) => String(account?.name || ""))
    .filter((name) => /^accounts\/\d+$/.test(name))
    .slice(0, MAX_LISTING_ACCOUNTS);
  const pages = await Promise.all(
    names.map((name) =>
      googleApi(
        accessToken,
        `${BUSINESS_INFO_API}/${name}/locations?pageSize=100&readMask=${encodeURIComponent(BUSINESS_READ_MASK)}`
      ).then(
        (payload) => (payload?.locations || []).map((location) => ({ ...location, account: name })),
        () => []
      )
    )
  );
  return { checked: true, locations: pages.flat() };
}

const listingPathOk = (listing) =>
  /^accounts\/\d+$/.test(listing?.account || "") && /^locations\/\d+$/.test(listing?.name || "");

const MAX_LOCATION_REVIEWS = 25;

async function locationStatus(accessToken, location) {
  if (!/^locations\/\d+$/.test(location?.name || "")) return null;
  const voice = await googleApi(
    accessToken,
    `${BUSINESS_VERIFICATIONS_API}/${location.name}:getVoiceOfMerchantState`
  ).catch(() => null);
  return {
    name: location.name,
    title: cleanText(location.title || "", 120),
    ...listingStatus(voice, location.metadata)
  };
}

export async function businessProfileStatuses(env, ownerEmail, host) {
  const found = await businessSiteListings(env, ownerEmail, host).catch(() => ({ error: "unreadable" }));
  if (found.error) return { connected: false, statuses: [] };
  const statuses = await Promise.all(
    found.listings.slice(0, MAX_LOCATION_REVIEWS).map((listing) => locationStatus(found.accessToken, listing))
  );
  return { connected: true, statuses: statuses.filter(Boolean) };
}

async function businessPerformance(accessToken, listing, now = Date.now()) {
  if (!/^locations\/\d+$/.test(listing?.name || "")) return null;
  const ranges = performanceRanges(now);
  const [series, keywords] = await Promise.all([
    googleApi(
      accessToken,
      `${BUSINESS_PERFORMANCE_API}/${listing.name}:fetchMultiDailyMetricsTimeSeries?${performanceQuery(ranges)}`
    ).catch(() => null),
    googleApi(
      accessToken,
      `${BUSINESS_PERFORMANCE_API}/${listing.name}/searchkeywords/impressions/monthly?${keywordQuery(ranges)}`
    ).catch(() => null)
  ]);
  return summarizePerformance(series, keywords, ranges);
}

export function reviewReplyStatus(reply) {
  const state = String(reply?.reviewReplyState || reply?.state || "").toUpperCase();
  const violation = reply?.policyViolation;
  const reason = typeof violation === "string" ? violation : violation?.type || violation?.reason || "";
  const rejected = Boolean(reply?.comment) && state === "REJECTED";
  return {
    replied: Boolean(reply?.comment) && !rejected,
    ...(state === "PENDING" ? { replyState: "pending" } : {}),
    ...(rejected
      ? {
          replyState: "rejected",
          rejectedReason: cleanText(String(reason).replace(/_/g, " ").toLowerCase(), 120)
        }
      : {})
  };
}

async function businessReviews(accessToken, listing, withText = false) {
  if (!listingPathOk(listing)) return null;
  const payload = await googleApi(
    accessToken,
    `${BUSINESS_REVIEWS_API}/${listing.account}/${listing.name}/reviews?pageSize=50&orderBy=updateTime%20desc`
  );
  return {
    averageRating: Number(payload?.averageRating || 0),
    totalReviewCount: Number(payload?.totalReviewCount || 0),
    reviews: (payload?.reviews || []).map((review) => ({
      id: String(review?.reviewId || ""),
      starRating: String(review?.starRating || ""),
      createTime: String(review?.createTime || ""),
      ...reviewReplyStatus(review?.reviewReply),
      ...(withText
        ? {
            reviewer: cleanText(review?.reviewer?.displayName || "", 80),
            comment: cleanText(review?.comment || "", 2000)
          }
        : {})
    }))
  };
}

const newest = (items, field) =>
  items
    .map((item) => String(item?.[field] || ""))
    .filter(Boolean)
    .sort()
    .at(-1) || "";

async function listingExtras(accessToken, listing) {
  const base = `${BUSINESS_REVIEWS_API}/${listing.account}/${listing.name}`;
  const [attributes, media, posts, updated, placeActions] = await Promise.all([
    googleApi(accessToken, `${BUSINESS_INFO_API}/${listing.name}/attributes`).catch(() => null),
    googleApi(accessToken, `${base}/media?pageSize=100`).catch(() => null),
    googleApi(accessToken, `${base}/localPosts?pageSize=10`).catch(() => null),
    listing.metadata?.hasGoogleUpdated
      ? googleApi(
          accessToken,
          `${BUSINESS_INFO_API}/${listing.name}:getGoogleUpdated?readMask=${encodeURIComponent("title,phoneNumbers,storefrontAddress,websiteUri,regularHours,categories")}`
        ).catch(() => null)
      : null,
    listPlaceActionLinks(accessToken, listing.name).catch(() => null)
  ]);
  return {
    attributeCount: attributes ? (attributes.attributes || []).length : null,
    links: attributes ? linkAttributeValues(attributes.attributes || []) : null,
    placeActions,
    media: media
      ? {
          count: Number(media.totalMediaItemCount || (media.mediaItems || []).length),
          latest: newest(media.mediaItems || [], "createTime")
        }
      : null,
    posts: posts ? { latest: newest(posts.localPosts || [], "createTime") } : null,
    googleUpdated: String(updated?.diffMask || "")
      .split(",")
      .map((field) => field.trim())
      .filter(Boolean)
  };
}

async function businessListingFor(env, ownerEmail, host) {
  if (!googleConfigured(env) || !ownerEmail) return { error: "Connect Google Business Profile first." };
  const connection = await loadGoogleConnection(env, ownerEmail);
  if (!connection || connection.status !== "active" || !grantedScopes(connection.scopes).business) {
    return { error: "Connect Google Business Profile first." };
  }
  const accessToken = await accessTokenFor(env, connection);
  const business = await businessLocations(accessToken);
  const { listing } = pickListing(business.locations || [], host);
  if (!listing || !listingPathOk(listing)) return { error: "No Business Profile for this site was found." };
  return { accessToken, listing };
}

export async function businessProfileAddress(env, ownerEmail, host) {
  const found = await businessListingFor(env, ownerEmail, host).catch(() => ({ error: "unreadable" }));
  if (found.error) return null;
  const address = found.listing.storefrontAddress || {};
  const locality = String(address.locality || "").trim();
  const postalCode = String(address.postalCode || "").trim();
  return locality || postalCode
    ? { locality, postalCode, regionCode: String(address.regionCode || "").toUpperCase() }
    : null;
}

export async function businessSiteListings(env, ownerEmail, host) {
  const found = await businessListingFor(env, ownerEmail, host);
  if (found.error) return { error: found.error, listings: [] };
  const business = await businessLocations(found.accessToken);
  const others = siteLocations(business.locations || [], host).filter(
    (location) => location.name !== found.listing.name && listingPathOk(location)
  );
  return { accessToken: found.accessToken, listings: [found.listing, ...others].slice(0, 50) };
}

const locationPathOk = (name) => /^locations\/\d+$/.test(String(name || ""));

export async function readBusinessLocation(accessToken, name, readMask) {
  if (!locationPathOk(name)) throw new GoogleApiError("Unknown location.", { status: 400 });
  return googleApi(accessToken, `${BUSINESS_INFO_API}/${name}?readMask=${encodeURIComponent(readMask)}`);
}

export async function googleUpdatedBusinessLocation(accessToken, name, readMask) {
  if (!locationPathOk(name)) throw new GoogleApiError("Unknown location.", { status: 400 });
  return googleApi(
    accessToken,
    `${BUSINESS_INFO_API}/${name}:getGoogleUpdated?readMask=${encodeURIComponent(readMask)}`
  );
}

export async function patchBusinessLocation(accessToken, name, body, updateMask) {
  if (!locationPathOk(name)) throw new GoogleApiError("Unknown location.", { status: 400 });
  const response = await googleFetch(`${BUSINESS_INFO_API}/${name}?updateMask=${encodeURIComponent(updateMask)}`, {
    method: "PATCH",
    headers: { authorization: `Bearer ${accessToken}`, "content-type": "application/json" },
    body: JSON.stringify(body)
  });
  if (!response.ok) throw await googleError(response);
  return response.json();
}

export async function readBusinessAttributes(accessToken, name) {
  if (!locationPathOk(name)) throw new GoogleApiError("Unknown location.", { status: 400 });
  const payload = await googleApi(accessToken, `${BUSINESS_INFO_API}/${name}/attributes`);
  return Array.isArray(payload?.attributes) ? payload.attributes : [];
}

export async function updateBusinessAttributes(accessToken, name, attributes, attributeMask) {
  if (!locationPathOk(name)) throw new GoogleApiError("Unknown location.", { status: 400 });
  const response = await googleFetch(
    `${BUSINESS_INFO_API}/${name}/attributes?attributeMask=${encodeURIComponent(attributeMask)}`,
    {
      method: "PATCH",
      headers: { authorization: `Bearer ${accessToken}`, "content-type": "application/json" },
      body: JSON.stringify({ name: `${name}/attributes`, attributes })
    }
  );
  if (!response.ok) throw await googleError(response);
  return response.json();
}

export async function listPlaceActionLinks(accessToken, name) {
  if (!locationPathOk(name)) throw new GoogleApiError("Unknown location.", { status: 400 });
  const rows = [];
  let pageToken = "";
  for (let page = 0; page < 3; page += 1) {
    const params = new URLSearchParams({ pageSize: "50", ...(pageToken ? { pageToken } : {}) });
    const payload = await googleApi(accessToken, `${PLACE_ACTIONS_API}/${name}/placeActionLinks?${params}`);
    rows.push(...(payload?.placeActionLinks || []));
    pageToken = String(payload?.nextPageToken || "");
    if (!pageToken) break;
  }
  return cleanPlaceActions(rows);
}

const placeActionPathOk = (name) => /^locations\/\d+\/placeActionLinks\/[A-Za-z0-9_-]{1,200}$/.test(String(name || ""));

export async function createPlaceActionLink(accessToken, name, link) {
  if (!locationPathOk(name)) throw new GoogleApiError("Unknown location.", { status: 400 });
  const payload = await googleApi(accessToken, `${PLACE_ACTIONS_API}/${name}/placeActionLinks`, {
    uri: link.uri,
    placeActionType: link.type,
    isPreferred: Boolean(link.preferred)
  });
  return cleanPlaceActions([payload])[0] || null;
}

export async function patchPlaceActionLink(accessToken, linkName, link) {
  if (!placeActionPathOk(linkName)) throw new GoogleApiError("Unknown link.", { status: 400 });
  const response = await googleFetch(`${PLACE_ACTIONS_API}/${linkName}?updateMask=uri,isPreferred`, {
    method: "PATCH",
    headers: { authorization: `Bearer ${accessToken}`, "content-type": "application/json" },
    body: JSON.stringify({ uri: link.uri, isPreferred: Boolean(link.preferred) })
  });
  if (!response.ok) throw await googleError(response);
  return cleanPlaceActions([await response.json()])[0] || null;
}

export async function deletePlaceActionLink(accessToken, linkName) {
  if (!placeActionPathOk(linkName)) throw new GoogleApiError("Unknown link.", { status: 400 });
  const response = await googleFetch(`${PLACE_ACTIONS_API}/${linkName}`, {
    method: "DELETE",
    headers: { authorization: `Bearer ${accessToken}` }
  });
  if (!response.ok && response.status !== 404) throw await googleError(response);
  return true;
}

export async function businessAttributeOptions(accessToken, name) {
  if (!locationPathOk(name)) throw new GoogleApiError("Unknown location.", { status: 400 });
  const params = new URLSearchParams({ parent: name, languageCode: "en", pageSize: "200" });
  const payload = await googleApi(accessToken, `${BUSINESS_INFO_API}/attributes?${params}`);
  return (payload?.attributeMetadata || [])
    .filter(
      (row) => row?.valueType === "BOOL" && !row.deprecated && /^attributes\/[a-z0-9_]{2,100}$/.test(row.parent || "")
    )
    .map((row) => ({
      name: String(row.parent),
      label: cleanText(row.displayName || "", 120),
      group: cleanText(row.groupDisplayName || "", 80)
    }));
}

export async function addBusinessPhoto(accessToken, listing, sourceUrl) {
  if (!listingPathOk(listing)) throw new GoogleApiError("Unknown location.", { status: 400 });
  const payload = await googleApi(accessToken, `${BUSINESS_REVIEWS_API}/${listing.account}/${listing.name}/media`, {
    mediaFormat: "PHOTO",
    locationAssociation: { category: "ADDITIONAL" },
    sourceUrl
  });
  return String(payload?.name || "");
}

export async function deleteBusinessPhoto(accessToken, mediaName) {
  if (!/^accounts\/\d+\/locations\/\d+\/media\/[A-Za-z0-9_-]{4,200}$/.test(String(mediaName || "")))
    throw new GoogleApiError("Unknown photo.", { status: 400 });
  const response = await googleFetch(`${BUSINESS_REVIEWS_API}/${mediaName}`, {
    method: "DELETE",
    headers: { authorization: `Bearer ${accessToken}` }
  });
  if (!response.ok && response.status !== 404) throw await googleError(response);
  return true;
}

export async function searchBusinessCategories(accessToken, query, regionCode = "US") {
  const params = new URLSearchParams({
    regionCode: /^[A-Z]{2}$/.test(regionCode) ? regionCode : "US",
    languageCode: "en",
    view: "BASIC",
    pageSize: "20",
    filter: `displayName=${String(query)
      .replace(/[^\p{L}\p{N} &'-]/gu, "")
      .slice(0, 60)}`
  });
  const payload = await googleApi(accessToken, `${BUSINESS_INFO_API}/categories?${params}`);
  return (payload?.categories || []).map((row) => ({
    name: String(row?.name || ""),
    displayName: cleanText(row?.displayName || "", 120)
  }));
}

export async function unansweredBusinessReviews(env, ownerEmail, host) {
  const found = await businessListingFor(env, ownerEmail, host);
  if (found.error) return { connected: false, error: found.error, reviews: [] };
  const reviews = await businessReviews(found.accessToken, found.listing, true);
  return {
    connected: true,
    business: String(found.listing.title || ""),
    reviews: (reviews?.reviews || []).filter((review) => !review.replied && review.id),
    waiting: (reviews?.reviews || []).filter((review) => review.replyState === "pending").length
  };
}

export async function businessReviewTexts(env, ownerEmail, host, limit = 150) {
  const found = await businessListingFor(env, ownerEmail, host);
  if (found.error) return { connected: false, reviews: [] };
  const reviews = [];
  let pageToken = "";
  for (let page = 0; page < 4 && reviews.length < limit; page += 1) {
    const params = new URLSearchParams({
      pageSize: "50",
      orderBy: "updateTime desc",
      ...(pageToken ? { pageToken } : {})
    });
    const payload = await googleApi(
      found.accessToken,
      `${BUSINESS_REVIEWS_API}/${found.listing.account}/${found.listing.name}/reviews?${params}`
    );
    for (const review of payload?.reviews || [])
      reviews.push({
        id: String(review?.reviewId || ""),
        stars: { ONE: 1, TWO: 2, THREE: 3, FOUR: 4, FIVE: 5 }[review?.starRating] || 0,
        text: cleanText(review?.comment || "", 2000)
      });
    pageToken = String(payload?.nextPageToken || "");
    if (!pageToken) break;
  }
  return { connected: true, business: String(found.listing.title || ""), reviews: reviews.slice(0, limit) };
}

export async function deleteBusinessReviewReply(env, ownerEmail, host, reviewId) {
  if (!/^[A-Za-z0-9_-]{4,200}$/.test(reviewId)) return { ok: false, error: "Unknown review." };
  const found = await businessListingFor(env, ownerEmail, host);
  if (found.error) return { ok: false, error: found.error };
  const response = await googleFetch(
    `${BUSINESS_REVIEWS_API}/${found.listing.account}/${found.listing.name}/reviews/${reviewId}/reply`,
    { method: "DELETE", headers: { authorization: `Bearer ${found.accessToken}` } }
  );
  if (!response.ok && response.status !== 404) return { ok: false, error: (await googleError(response)).message };
  return { ok: true };
}

export async function replyToBusinessReview(env, ownerEmail, host, reviewId, comment) {
  if (!/^[A-Za-z0-9_-]{4,200}$/.test(reviewId)) return { ok: false, error: "Unknown review." };
  const found = await businessListingFor(env, ownerEmail, host);
  if (found.error) return { ok: false, error: found.error };
  const response = await googleFetch(
    `${BUSINESS_REVIEWS_API}/${found.listing.account}/${found.listing.name}/reviews/${reviewId}/reply`,
    {
      method: "PUT",
      headers: { authorization: `Bearer ${found.accessToken}`, "content-type": "application/json" },
      body: JSON.stringify({ comment })
    }
  );
  if (!response.ok) return { ok: false, error: (await googleError(response)).message };
  return { ok: true };
}

export async function publishBusinessPost(env, ownerEmail, host, body) {
  const found = await businessListingFor(env, ownerEmail, host);
  if (found.error) return { ok: false, error: found.error };
  const response = await googleFetch(
    `${BUSINESS_REVIEWS_API}/${found.listing.account}/${found.listing.name}/localPosts`,
    {
      method: "POST",
      headers: { authorization: `Bearer ${found.accessToken}`, "content-type": "application/json" },
      body: JSON.stringify(body)
    }
  );
  if (!response.ok)
    return { ok: false, error: (await googleError(response)).message || "Google didn't take the post." };
  const payload = await response.json().catch(() => ({}));
  return { ok: true, name: String(payload?.name || ""), url: String(payload?.searchUrl || "") };
}

async function merchantProducts(accessToken) {
  const accounts = await googleApi(accessToken, `${MERCHANT_API}/accounts/v1/accounts?pageSize=50`);
  const names = (accounts?.accounts || [])
    .map((account) => String(account?.name || ""))
    .filter((name) => /^accounts\/\d+$/.test(name))
    .slice(0, MAX_LISTING_ACCOUNTS);
  const pages = await Promise.all(
    names.map((name) =>
      googleApi(accessToken, `${MERCHANT_API}/products/v1/${name}/products?pageSize=${MERCHANT_PAGE_SIZE}`).then(
        (payload) =>
          (payload?.products || []).map((product) => ({
            name: String(product?.name || ""),
            offerId: String(product?.offerId || "").slice(0, 150),
            productAttributes: {
              link: String(product?.productAttributes?.link || ""),
              title: String(product?.productAttributes?.title || "").slice(0, 150),
              availability: String(product?.productAttributes?.availability || ""),
              adult: product?.productAttributes?.adult === true,
              price: {
                amountMicros: product?.productAttributes?.price?.amountMicros ?? null,
                currencyCode: String(product?.productAttributes?.price?.currencyCode || "")
              }
            },
            productStatus: { itemLevelIssues: product?.productStatus?.itemLevelIssues || [] }
          })),
        () => []
      )
    )
  );
  const products = pages.flat();
  const freeListings = await merchantFreeListingClicks(accessToken, names).catch(() => null);
  return { checked: true, products, ...(freeListings ? { freeListings } : {}) };
}

export const FREE_LISTING_DAYS = 28;
const FREE_LISTING_ROWS = 1000;

// upstream: https://developers.google.com/merchant/api/guides/reports/performance-reports — product_performance_view needs a date filter; marketing_method ORGANIC is free listings, ADS is Shopping ads. Needs the Performance and insights role.
async function merchantFreeListingClicks(accessToken, names, now = Date.now()) {
  const day = (offset) => new Date(now - offset * 86_400_000).toISOString().slice(0, 10);
  const query = `SELECT offer_id, title, marketing_method, clicks, impressions FROM product_performance_view WHERE date BETWEEN '${day(FREE_LISTING_DAYS)}' AND '${day(1)}'`;
  const byOffer = new Map();
  let reached = false;
  for (const name of names) {
    const payload = await googleApi(accessToken, `${MERCHANT_API}/reports/v1/${name}/reports:search`, {
      query,
      pageSize: FREE_LISTING_ROWS
    }).catch(() => null);
    if (!payload) continue;
    reached = true;
    for (const row of payload.results || []) {
      const view = row?.productPerformanceView || {};
      if (String(view.marketingMethod || "") !== "ORGANIC" || !view.offerId) continue;
      const key = String(view.offerId).slice(0, 150);
      const current = byOffer.get(key) || { offerId: key, title: "", clicks: 0, impressions: 0 };
      current.title ||= String(view.title || "").slice(0, 150);
      current.clicks += Number(view.clicks) || 0;
      current.impressions += Number(view.impressions) || 0;
      byOffer.set(key, current);
    }
  }
  if (!reached) return null;
  return {
    checked: true,
    days: FREE_LISTING_DAYS,
    products: [...byOffer.values()].sort((a, b) => b.clicks - a.clicks || b.impressions - a.impressions).slice(0, 500)
  };
}

export async function googleListingsForAudit(env, job) {
  const ownerEmail = String(job.owner_email || "");
  if (!googleConfigured(env) || !ownerEmail) return null;
  const connection = await loadGoogleConnection(env, ownerEmail);
  if (!connection || connection.status !== "active") return null;
  const scopes = grantedScopes(connection.scopes);
  if (!scopes.business && !scopes.merchant) return null;
  if (!(await paidDataCovers(env, ownerEmail, { accessMode: job.access_mode }, jobScope(job)))) return null;
  try {
    const accessToken = await accessTokenFor(env, connection);
    const [business, merchant] = await Promise.all([
      scopes.business ? businessLocations(accessToken).catch(() => null) : null,
      scopes.merchant ? merchantProducts(accessToken).catch(() => null) : null
    ]);
    const { listing } = pickListing(business?.locations || [], safeHostname(job.target_url));
    if (listing) {
      const [reviews, extras, performance] = await Promise.all([
        businessReviews(accessToken, listing).catch(() => null),
        listingPathOk(listing) ? listingExtras(accessToken, listing).catch(() => null) : null,
        businessPerformance(accessToken, listing).catch(() => null)
      ]);
      Object.assign(listing, { reviews, performance }, extras || {});
    }
    const watched = siteLocations(business?.locations || [], safeHostname(job.target_url)).slice(
      0,
      MAX_LOCATION_REVIEWS
    );
    if (listing && !watched.includes(listing)) watched.unshift(listing);
    await Promise.all(
      watched.map(async (location) => {
        const status = await locationStatus(accessToken, location).catch(() => null);
        if (status) location.profileStatus = status;
      })
    );
    const others = siteLocations(business?.locations || [], safeHostname(job.target_url))
      .filter((location) => location !== listing)
      .slice(0, MAX_LOCATION_REVIEWS);
    if (listing && others.length) {
      await Promise.all(
        others.map(async (location) => {
          location.reviews = await businessReviews(accessToken, location).catch(() => null);
        })
      );
    }
    return { business, merchant };
  } catch {
    return null;
  }
}

export async function loadGoogleConnection(env, ownerEmail) {
  return env.WAITLIST_DB.prepare(`SELECT * FROM google_connections WHERE owner_email = ? LIMIT 1`)
    .bind(ownerEmail)
    .first();
}

export async function saveGoogleConnection(env, ownerEmail, { refreshToken, scope, googleEmail }) {
  const now = new Date().toISOString();
  const sealed = await sealSecret(env, refreshToken, tokenContext(ownerEmail));
  const previous = await loadGoogleConnection(env, ownerEmail);
  if (previous?.google_email && googleEmail && previous.google_email.toLowerCase() !== googleEmail.toLowerCase()) {
    await env.WAITLIST_DB.prepare(`DELETE FROM google_site_links WHERE owner_email = ? AND auto = 1`)
      .bind(ownerEmail)
      .run();
  }
  await sealingKeyMatches(env);
  await env.WAITLIST_DB.prepare(
    `INSERT INTO google_connections (owner_email, google_email, scopes, refresh_token_enc, status, last_error,
      created_at, updated_at) VALUES (?, ?, ?, ?, 'active', NULL, ?, ?) ON CONFLICT(owner_email) DO UPDATE SET
      google_email = excluded.google_email, scopes = excluded.scopes, refresh_token_enc = excluded.refresh_token_enc,
      status = 'active', last_error = NULL, updated_at = excluded.updated_at`
  )
    .bind(ownerEmail, googleEmail, scope, sealed, now, now)
    .run();
}

async function markNeedsReconnect(env, ownerEmail, message) {
  await env.WAITLIST_DB.prepare(
    `UPDATE google_connections SET status = 'needs_reconnect', last_error = ?, updated_at = ? WHERE owner_email = ?
      AND status = 'active'`
  )
    .bind(cleanText(message, 240), new Date().toISOString(), ownerEmail)
    .run();
}

const CANARY_NAME = "google-token-key";
const CANARY_CONTEXT = "sealing-canary";
const CANARY_TEXT = "seo-fix-kit sealing canary";

export async function sealingKeyMatches(env) {
  const row = await env.WAITLIST_DB.prepare(`SELECT sealed FROM sealing_canaries WHERE name = ?`)
    .bind(CANARY_NAME)
    .first()
    .catch(() => null);
  if (row) {
    const { plain, previousKey } = await openSecretWithKey(env, row.sealed, CANARY_CONTEXT);
    if (plain !== CANARY_TEXT) return false;
    if (previousKey) {
      await env.WAITLIST_DB.prepare(`UPDATE sealing_canaries SET sealed = ? WHERE name = ?`)
        .bind(await sealSecret(env, CANARY_TEXT, CANARY_CONTEXT), CANARY_NAME)
        .run()
        .catch(() => {});
    }
    return true;
  }
  await env.WAITLIST_DB.prepare(`INSERT OR IGNORE INTO sealing_canaries (name, sealed, created_at) VALUES (?, ?, ?)`)
    .bind(CANARY_NAME, await sealSecret(env, CANARY_TEXT, CANARY_CONTEXT), new Date().toISOString())
    .run()
    .catch(() => {});
  return true;
}

async function recordTokenOutcome(env, outcome) {
  await env.WAITLIST_DB.prepare(
    `INSERT INTO google_token_outcomes (day, outcome, count) VALUES (?, ?, 1)
      ON CONFLICT (day, outcome) DO UPDATE SET count = count + 1`
  )
    .bind(new Date().toISOString().slice(0, 10), outcome)
    .run()
    .catch(() => {});
}

export async function googleTokenOutcomes(env, day = new Date().toISOString().slice(0, 10)) {
  const { results = [] } = await env.WAITLIST_DB.prepare(
    `SELECT outcome, count FROM google_token_outcomes WHERE day = ?`
  )
    .bind(day)
    .all();
  return Object.fromEntries(results.map((row) => [row.outcome, Number(row.count || 0)]));
}

export async function accessTokenFor(env, connection) {
  if (connection.status && connection.status !== "active") {
    throw new GoogleApiError("Reconnect Google to keep pulling Search Console and GA4 data.", {
      code: "needs_reconnect"
    });
  }
  const context = tokenContext(connection.owner_email);
  const { plain: refreshToken, previousKey } = await openSecretWithKey(env, connection.refresh_token_enc, context);
  if (previousKey) {
    await env.WAITLIST_DB.prepare(`UPDATE google_connections SET refresh_token_enc = ? WHERE owner_email = ?`)
      .bind(await sealSecret(env, refreshToken, context), connection.owner_email)
      .run()
      .catch((error) => console.error("Google token re-seal failed", error?.message));
  }
  let reason = "The saved Google sign-in can no longer be read. Reconnect.";
  if (refreshToken) {
    try {
      const payload = await tokenRequest(env, { grant_type: "refresh_token", refresh_token: refreshToken });
      await env.WAITLIST_DB.prepare(`UPDATE google_connections SET last_used_at = ? WHERE owner_email = ?`)
        .bind(new Date().toISOString(), connection.owner_email)
        .run();
      await recordTokenOutcome(env, "ok");
      await sealingKeyMatches(env);
      return String(payload.access_token || "");
    } catch (error) {
      const code = error instanceof GoogleApiError ? error.code : "";
      await recordTokenOutcome(env, ["invalid_grant", "invalid_client"].includes(code) ? code : "network");
      if (code !== "invalid_grant") throw error;
      reason = "Google access was revoked or expired. Reconnect.";
    }
  } else {
    await recordTokenOutcome(env, "unreadable");
    if (!(await sealingKeyMatches(env))) {
      throw new GoogleApiError("Google data is unavailable for a moment. Try again later.", {
        code: "sealing_key_changed"
      });
    }
  }
  await markNeedsReconnect(env, connection.owner_email, reason);
  throw new GoogleApiError("Reconnect Google to keep pulling Search Console and GA4 data.", {
    code: "needs_reconnect"
  });
}

const PENDING_REVOKE_CONTEXT = "google-pending-revoke";
const PENDING_REVOKE_MAX_ATTEMPTS = 6;
const PENDING_REVOKE_BATCH = 20;

function revokeAtGoogle(refreshToken) {
  return googleFetch(REVOKE_URL, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ token: refreshToken }).toString()
  }).then(
    (response) => response.ok || response.status === 400,
    () => false
  );
}

export async function disconnectGoogle(env, ownerEmail) {
  const connection = await loadGoogleConnection(env, ownerEmail);
  const refreshToken = connection && (await openSecret(env, connection.refresh_token_enc, tokenContext(ownerEmail)));
  const revokedAtGoogle = refreshToken ? await revokeAtGoogle(refreshToken) : false;
  const now = new Date();
  const pending =
    refreshToken && !revokedAtGoogle
      ? [
          env.WAITLIST_DB.prepare(
            `INSERT INTO google_pending_revokes (id, token_enc, attempts, next_attempt_at, created_at)
              VALUES (?, ?, 0, ?, ?)`
          ).bind(
            crypto.randomUUID(),
            await sealSecret(env, refreshToken, PENDING_REVOKE_CONTEXT),
            new Date(now.getTime() + 60 * 60 * 1000).toISOString(),
            now.toISOString()
          )
        ]
      : [];
  await env.WAITLIST_DB.batch([
    ...pending,
    env.WAITLIST_DB.prepare(`DELETE FROM google_site_links WHERE owner_email = ?`).bind(ownerEmail),
    env.WAITLIST_DB.prepare(`DELETE FROM google_connections WHERE owner_email = ?`).bind(ownerEmail)
  ]);
  return { revokedAtGoogle, revokeRetrying: pending.length > 0 };
}

export async function retryPendingGoogleRevokes(env, now = new Date()) {
  const { results = [] } = await env.WAITLIST_DB.prepare(
    `SELECT id, token_enc, attempts FROM google_pending_revokes WHERE next_attempt_at <= ? ORDER BY next_attempt_at
      LIMIT ${PENDING_REVOKE_BATCH}`
  )
    .bind(now.toISOString())
    .all();
  let revoked = 0;
  for (const row of results) {
    const refreshToken = await openSecret(env, row.token_enc, PENDING_REVOKE_CONTEXT);
    const done = refreshToken ? await revokeAtGoogle(refreshToken) : false;
    const attempts = Number(row.attempts || 0) + 1;
    if (done) revoked += 1;
    if (done || !refreshToken || attempts >= PENDING_REVOKE_MAX_ATTEMPTS) {
      await env.WAITLIST_DB.prepare(`DELETE FROM google_pending_revokes WHERE id = ?`).bind(row.id).run();
      continue;
    }
    await env.WAITLIST_DB.prepare(`UPDATE google_pending_revokes SET attempts = ?, next_attempt_at = ? WHERE id = ?`)
      .bind(attempts, new Date(now.getTime() + 2 ** attempts * 60 * 60 * 1000).toISOString(), row.id)
      .run();
  }
  return { checked: results.length, revoked };
}

export async function siteLinksFor(env, ownerEmail) {
  const rows = await env.WAITLIST_DB.prepare(
    `SELECT target_host, gsc_site_url, ga4_property_id, ga4_property_name, auto, updated_at FROM google_site_links
      WHERE owner_email = ? ORDER BY target_host LIMIT 200`
  )
    .bind(ownerEmail)
    .all();
  return rows.results;
}

export async function saveSiteLink(env, ownerEmail, link) {
  await env.WAITLIST_DB.prepare(
    `INSERT INTO google_site_links (owner_email, target_host, gsc_site_url, ga4_property_id, ga4_property_name, auto,
      updated_at) VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT(owner_email, target_host) DO UPDATE SET gsc_site_url =
      excluded.gsc_site_url, ga4_property_id = excluded.ga4_property_id, ga4_property_name =
      excluded.ga4_property_name, auto = excluded.auto, updated_at = excluded.updated_at`
  )
    .bind(
      ownerEmail,
      hostKey(link.host),
      link.gscSiteUrl || "",
      link.ga4PropertyId || "",
      cleanText(link.ga4PropertyName || "", 120),
      link.auto ? 1 : 0,
      new Date().toISOString()
    )
    .run();
}

export async function siteLinkFor(env, ownerEmail, host, accessToken, scopes) {
  const saved = await env.WAITLIST_DB.prepare(
    `SELECT * FROM google_site_links WHERE owner_email = ? AND target_host = ? LIMIT 1`
  )
    .bind(ownerEmail, hostKey(host))
    .first();
  if (saved) {
    return {
      gscSiteUrl: String(saved.gsc_site_url || ""),
      ga4PropertyId: String(saved.ga4_property_id || ""),
      ga4PropertyName: String(saved.ga4_property_name || "")
    };
  }
  let listFailed = false;
  const failedList = () => {
    listFailed = true;
    return [];
  };
  const [sites, properties] = await Promise.all([
    scopes.searchConsole ? listSearchConsoleSites(accessToken).catch(failedList) : [],
    scopes.analytics ? listAnalyticsProperties(accessToken).catch(failedList) : []
  ]);
  const property = await findAnalyticsProperty(accessToken, properties, host);
  const link = {
    host,
    gscSiteUrl: pickSearchConsoleSite(sites, host),
    ga4PropertyId: property?.property || "",
    ga4PropertyName: property?.displayName || "",
    auto: true
  };
  if (listFailed) return { ...link, listFailed: true };
  if (link.gscSiteUrl || link.ga4PropertyId) await saveSiteLink(env, ownerEmail, link);
  return link;
}

export function brandSplitFromSearchConsole(current, previous) {
  const sum = (rows) => {
    const split = { branded: { clicks: 0, impressions: 0 }, nonBranded: { clicks: 0, impressions: 0 } };
    for (const row of Array.isArray(rows) ? rows : []) {
      const key = String(row?.keys?.[0] || "").toUpperCase();
      const bucket = key === "BRANDED" ? split.branded : key === "NON_BRANDED" ? split.nonBranded : null;
      if (!bucket) continue;
      bucket.clicks += Number(row.clicks) || 0;
      bucket.impressions += Number(row.impressions) || 0;
    }
    return split;
  };
  const now = sum(current);
  if (!now.branded.impressions && !now.nonBranded.impressions) return null;
  const before = previous == null ? null : sum(previous);
  return {
    source: "search-console-branded-filter",
    branded: { ...now.branded, previousClicks: before ? before.branded.clicks : null },
    nonBranded: { ...now.nonBranded, previousClicks: before ? before.nonBranded.clicks : null }
  };
}

export function brandSplitFromQueries(current, previous, host) {
  const brand = brandToken(host);
  if (!brand) return null;
  const sum = (rows) => {
    const split = { branded: { clicks: 0, impressions: 0 }, nonBranded: { clicks: 0, impressions: 0 } };
    for (const row of Array.isArray(rows) ? rows : []) {
      const bucket = isBrandQuery(String(row?.keys?.[0] || ""), brand) ? split.branded : split.nonBranded;
      bucket.clicks += Number(row.clicks) || 0;
      bucket.impressions += Number(row.impressions) || 0;
    }
    return split;
  };
  const now = sum(current);
  if (!now.branded.impressions && !now.nonBranded.impressions) return null;
  const before = previous == null ? null : sum(previous);
  return {
    source: "brand-name-match",
    branded: { ...now.branded, previousClicks: before ? before.branded.clicks : null },
    nonBranded: { ...now.nonBranded, previousClicks: before ? before.nonBranded.clicks : null }
  };
}

const YEAR_MS = 364 * 24 * 60 * 60 * 1000;
const shiftDay = (day) => new Date(Date.parse(`${day}T00:00:00Z`) - YEAR_MS).toISOString().slice(0, 10);

export function yearAgoRange(range) {
  return { startDate: shiftDay(range.startDate), endDate: shiftDay(range.endDate) };
}

const privacyAnalyticsSource = (source) => ({
  property: source.provider,
  displayName: source.label,
  provider: source.provider,
  label: source.label
});

const COMPARISON_MISSING_WARNING =
  "Search Console didn't return the previous 28 days, so this report shows no change figures. The next audit tries again.";

export async function searchDataForAudit(env, job) {
  const now = Date.now();
  const none = {
    keywordRows: [],
    searchPerformance: null,
    searchOpportunities: null,
    searchConsolePageKeys: null,
    searchQualityPages: null,
    consentGapData: null,
    warnings: []
  };
  const ownerEmail = String(job.owner_email || "");
  if (!ownerEmail) return none;
  let host;
  try {
    host = new URL(String(job.target_url)).hostname;
  } catch {
    return none;
  }
  const ranges = searchDataDateRanges(now);
  const chosen = await trafficSourceForAudit(env, {
    ownerEmail,
    host,
    accessMode: job.access_mode,
    range: ranges.current
  }).catch(() => null);
  let privacy = chosen?.traffic ? chosen : null;
  const privacyOnly = (warnings = []) => {
    const all = [...warnings, ...(chosen?.warning ? [chosen.warning] : [])];
    if (!privacy) return { ...none, warnings: all };
    const searchPerformance = buildSearchPerformance({
      host,
      ranges,
      analyticsProperty: privacyAnalyticsSource(privacy),
      ga4Pages: analyticsPagesFromTraffic(privacy.traffic),
      analyticsDaily: privacy.traffic.daily
    });
    if (privacy.traffic.aiReferrals?.sessions)
      searchPerformance.aiReferrals = { ...privacy.traffic.aiReferrals, keyEvents: 0, previousSessions: null };
    return {
      ...none,
      searchPerformance: searchPerformance.status === "ready" ? searchPerformance : null,
      warnings: all
    };
  };
  if (!googleConfigured(env)) return privacyOnly();
  const connection = await loadGoogleConnection(env, ownerEmail);
  if (!connection) return privacyOnly();
  if (connection.status !== "active") {
    return privacyOnly([
      "Google needs reconnecting on the Sites page, so this audit has no Search Console or GA4 data."
    ]);
  }
  if (!(await paidDataCovers(env, ownerEmail, { accessMode: job.access_mode }, jobScope(job)))) return none;
  try {
    const accessToken = await accessTokenFor(env, connection);
    const scopes = grantedScopes(connection.scopes);
    const linked = await siteLinkFor(env, ownerEmail, host, accessToken, scopes);
    const wanted = String(job.gsc_site_url || "");
    const gscSiteUrl = wanted || linked.gscSiteUrl;
    const narrower = propertyIsSubsection(gscSiteUrl, host);
    const hostWideLeftOut = Boolean(narrower && (privacy || linked.ga4PropertyId));
    const link = narrower
      ? { ...linked, gscSiteUrl, ga4PropertyId: "", ga4PropertyName: "" }
      : { ...linked, gscSiteUrl };
    if (narrower) privacy = null;
    if (!link.gscSiteUrl && !link.ga4PropertyId) {
      if (privacy) return privacyOnly();
      return {
        ...none,
        warnings: [
          link.listFailed
            ? "Google didn't answer when we asked for your Search Console and GA4 properties, so this audit has no Google data. The next audit tries again."
            : `No Search Console property or GA4 property in ${connection.google_email || "your Google account"} matches ${hostKey(host)}. Pick one on the Sites page.`
        ]
      };
    }
    const warnings = chosen?.warning && !hostWideLeftOut ? [chosen.warning] : [];
    if (hostWideLeftOut)
      warnings.push(
        `Analytics is host-wide, so it's left out for ${link.gscSiteUrl}. The totals and pages come from Search Console only.`
      );
    if (link.listFailed)
      warnings.push(
        "Google didn't list all your properties just now, so some Google data may be missing. The next audit tries again."
      );
    const settle = (promise, label) =>
      promise.catch((error) => {
        warnings.push(`${label} data could not be read: ${cleanText(error?.message || "Google error.", 200)}`);
        return null;
      });
    let comparisonMissing = false;
    const comparison = (promise) =>
      promise.catch(() => {
        comparisonMissing = true;
        return null;
      });
    const gsc = link.gscSiteUrl && scopes.searchConsole;
    const ga4 = !privacy && link.ga4PropertyId && scopes.analytics;
    const longRange = searchDataDateRanges(now, LONG_WINDOW_DAYS).current;
    const pulseRanges = searchPulseRanges(now);
    const historyRanges = searchHistoryRanges(now);
    const discoverNewsPending = gsc
      ? discoverNewsRows(accessToken, link.gscSiteUrl, ranges).catch(() => null)
      : Promise.resolve(null);
    const visualSearchPending = gsc
      ? visualSearchRows(accessToken, link.gscSiteUrl, ranges).catch(() => null)
      : Promise.resolve(null);
    const pageRange = (range) =>
      gsc ? freshSearchAnalytics(accessToken, link.gscSiteUrl, range, ["page"], "all") : null;
    const [
      queries,
      previousQueries,
      gscPages,
      gscPagesPrevious,
      analytics,
      longQueries,
      sitemaps,
      aiCurrent,
      aiPrevious,
      brandedCurrent,
      brandedPrevious,
      pulseHours,
      pulseDay,
      pulseWeekBefore,
      dailyHistory,
      storedHistory,
      weekPages,
      weekPagesBefore,
      monthPages,
      monthPagesBefore,
      longPages,
      yearAgoPages,
      consentGap,
      aiPages,
      aiPagesBefore
    ] = await Promise.all([
      gsc
        ? settle(searchAnalytics(accessToken, link.gscSiteUrl, ranges.current, ["query", "page"]), "Search Console")
        : null,
      gsc ? comparison(searchAnalytics(accessToken, link.gscSiteUrl, ranges.previous, ["query", "page"])) : null,
      gsc ? settle(searchAnalytics(accessToken, link.gscSiteUrl, ranges.current, ["page"]), "Search Console") : null,
      gsc ? comparison(searchAnalytics(accessToken, link.gscSiteUrl, ranges.previous, ["page"])) : null,
      ga4 ? settle(analyticsLandingPages(accessToken, link.ga4PropertyId, ranges.current, host), "GA4") : null,
      gsc ? searchAnalytics(accessToken, link.gscSiteUrl, longRange, ["query", "page"]).catch(() => []) : null,
      gsc ? listSitemaps(accessToken, link.gscSiteUrl).catch(() => null) : null,
      ga4 ? analyticsAiReferrals(accessToken, link.ga4PropertyId, ranges.current, host).catch(() => null) : null,
      ga4 ? analyticsAiReferrals(accessToken, link.ga4PropertyId, ranges.previous, host).catch(() => null) : null,
      gsc
        ? searchAnalytics(accessToken, link.gscSiteUrl, ranges.current, ["brandedClassification"]).catch(() => null)
        : null,
      gsc
        ? searchAnalytics(accessToken, link.gscSiteUrl, ranges.previous, ["brandedClassification"]).catch(() => null)
        : null,
      gsc ? freshSearchAnalytics(accessToken, link.gscSiteUrl, pulseRanges.hours, ["hour"], "hourly_all") : null,
      gsc ? freshSearchAnalytics(accessToken, link.gscSiteUrl, pulseRanges.day, ["page"], "all") : null,
      gsc ? freshSearchAnalytics(accessToken, link.gscSiteUrl, pulseRanges.weekBefore, ["page"], "all") : null,
      gsc ? freshSearchAnalytics(accessToken, link.gscSiteUrl, historyRanges.daily, ["date"], "all") : null,
      gsc ? loadSearchHistory(env, ownerEmail, link.gscSiteUrl).catch(() => []) : null,
      pageRange(historyRanges.week.current),
      pageRange(historyRanges.week.previous),
      pageRange(historyRanges.month.current),
      pageRange(historyRanges.month.previous),
      gsc ? searchAnalytics(accessToken, link.gscSiteUrl, longRange, ["page"]).catch(() => null) : null,
      gsc
        ? searchAnalytics(accessToken, link.gscSiteUrl, yearAgoRange(ranges.current), ["page"]).catch(() => null)
        : null,
      ga4 && gsc ? analyticsConsentGap(accessToken, link.ga4PropertyId, ranges.current, host).catch(() => null) : null,
      gsc ? generativeAiPageRows(accessToken, link.gscSiteUrl, ranges.current) : null,
      gsc ? generativeAiPageRows(accessToken, link.gscSiteUrl, ranges.previous) : null
    ]);
    if (comparisonMissing) warnings.push(COMPARISON_MISSING_WARNING);
    const searchPerformance = buildSearchPerformance({
      host,
      ranges,
      comparison: !comparisonMissing,
      searchConsoleSite: gscPages ? link.gscSiteUrl : "",
      analyticsProperty: privacy
        ? privacyAnalyticsSource(privacy)
        : analytics
          ? { property: link.ga4PropertyId, displayName: link.ga4PropertyName }
          : null,
      gscPages: gscPages || [],
      gscPagesPrevious: gscPagesPrevious || [],
      ga4Pages: privacy ? analyticsPagesFromTraffic(privacy.traffic) : analytics?.pages || [],
      analyticsDaily: privacy?.traffic.daily,
      currencyCode: analytics?.currencyCode || ""
    });
    if (aiCurrent) searchPerformance.aiReferrals = { ...aiCurrent, previousSessions: aiPrevious?.sessions ?? null };
    else if (privacy?.traffic.aiReferrals?.sessions)
      searchPerformance.aiReferrals = { ...privacy.traffic.aiReferrals, keyEvents: 0, previousSessions: null };
    const brandSplit =
      brandSplitFromSearchConsole(brandedCurrent, brandedPrevious) ||
      brandSplitFromQueries(queries, comparisonMissing ? null : previousQueries, host);
    if (brandSplit) searchPerformance.brandSplit = brandSplit;
    const aiSearch = aiPages
      ? aiSearchPages({
          current: aiPages,
          previous: aiPagesBefore,
          allPages: gscPages,
          range: generativeAiRange(ranges.current)
        })
      : null;
    if (aiSearch) searchPerformance.aiPages = aiSearch;
    const pulse = buildSearchPulse({
      hours: pulseHours,
      day: pulseDay,
      weekBefore: pulseWeekBefore,
      ranges: pulseRanges
    });
    if (pulse) searchPerformance.pulse = pulse;
    const history = dailyHistory
      ? await saveSearchHistory(env, ownerEmail, link.gscSiteUrl, storedHistory || [], dailyHistory, historyRanges)
      : storedHistory || [];
    const searchRanges = buildSearchRanges({
      history,
      endDay: historyRanges.daily.endDate,
      pulse,
      pages: rangePageChanges({
        week: { current: weekPages, previous: weekPagesBefore },
        month: { current: monthPages, previous: monthPagesBefore }
      })
    });
    if (searchRanges) searchPerformance.ranges = searchRanges;
    if (history.length) {
      searchPerformance.updateClicks = updateClickWindows(
        await loadGoogleUpdates(env).catch(() => GOOGLE_UPDATES),
        history,
        historyRanges.daily.endDate
      );
    }
    const trafficAlert = gsc ? await latestTrafficAlert(env, ownerEmail, link.gscSiteUrl).catch(() => null) : null;
    if (trafficAlert) searchPerformance.trafficAlert = trafficAlert;
    let searchOpportunities = null;
    const searchConsolePageKeys = new Set();
    if (queries && gscPages) {
      for (const row of gscPages) if (Number(row?.impressions) > 0) searchConsolePageKeys.add(pageKey(row?.keys?.[0]));
      const candidates = inspectionCandidates({
        siteUrl: link.gscSiteUrl,
        targetUrl: String(job.target_url),
        host,
        vanished: vanishedPages(gscPages, gscPagesPrevious || [], host),
        ga4Pages: privacy ? analyticsPagesFromTraffic(privacy.traffic) : analytics?.pages || [],
        gscPages
      });
      const inspections = await inspectUrls(accessToken, link.gscSiteUrl, candidates);
      searchOpportunities = buildSearchOpportunities({
        host,
        range: ranges.current,
        queries,
        previousQueries: comparisonMissing ? null : previousQueries || [],
        longQueries: longQueries || [],
        gscPages,
        gscPagesPrevious: comparisonMissing ? null : gscPagesPrevious || [],
        inspections,
        sitemaps,
        now
      });
    }
    const searchQuality = gscPages
      ? searchQualityPages({
          current: gscPages,
          previous: gscPagesPrevious || [],
          long: longPages || [],
          yearAgo: yearAgoPages || [],
          host,
          rowLimit: SEARCH_CONSOLE_ROW_LIMIT
        })
      : null;
    return {
      discoverNews: await discoverNewsPending,
      visualSearch: await visualSearchPending,
      searchQualityPages: longPages ? searchQuality : null,
      keywordRows: keywordRowsFromSearchConsole(queries || [], comparisonMissing ? null : previousQueries || [], host),
      searchPerformance: searchPerformance.status === "ready" ? searchPerformance : null,
      searchOpportunities: searchOpportunities?.status === "ready" ? searchOpportunities : null,
      searchConsolePageKeys: gscPages && gscPages.length < SEARCH_CONSOLE_ROW_LIMIT ? searchConsolePageKeys : null,
      consentGapData:
        consentGap && gscPages && analytics
          ? {
              ...consentGap,
              range: ranges.current,
              gscClicks: searchPerformance.totals.clicks,
              gscPages,
              ga4Pages: analytics.pages
            }
          : null,
      warnings: [...new Set(warnings)]
    };
  } catch (error) {
    return privacyOnly([cleanText(error?.message || "Google data could not be read.", 240)]);
  }
}

const PROOF_PAGE_LIMIT = 100;
const PROOF_ROW_LIMIT = 25000;
const regexText = (value) => String(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const gaDay = (value) => `${value.slice(0, 4)}-${value.slice(4, 6)}-${value.slice(6, 8)}`;

export async function proofSearchData(env, ownerEmail, host, { pages = [], startDate, endDate } = {}) {
  const none = { connected: false, daily: [], analytics: [], history: [] };
  if (!googleConfigured(env) || !ownerEmail) return none;
  const connection = await loadGoogleConnection(env, ownerEmail);
  if (!connection || connection.status !== "active") return none;
  if (!(await paidDataCovers(env, ownerEmail, null, { host }))) return none;
  const accessToken = await accessTokenFor(env, connection);
  const scopes = grantedScopes(connection.scopes);
  const link = await siteLinkFor(env, ownerEmail, host, accessToken, scopes);
  const gsc = link.gscSiteUrl && scopes.searchConsole;
  const ga4 = link.ga4PropertyId && scopes.analytics;
  const paths = [
    ...new Set(
      pages
        .map((url) => {
          try {
            return new URL(url).pathname.replace(/\/+$/, "") || "/";
          } catch {
            return "";
          }
        })
        .filter(Boolean)
    )
  ].slice(0, PROOF_PAGE_LIMIT);
  const range = { startDate, endDate };
  const [daily, analyticsPages, analyticsDays, history] = await Promise.all([
    gsc && paths.length
      ? querySearchAnalytics(accessToken, link.gscSiteUrl, {
          ...range,
          dimensions: ["date", "page"],
          type: "web",
          rowLimit: PROOF_ROW_LIMIT,
          dimensionFilterGroups: [
            {
              filters: [
                {
                  dimension: "page",
                  operator: "includingRegex",
                  expression: `^https?://[^/]+(${paths.map((path) => (path === "/" ? "" : regexText(path))).join("|")})/?(\\?.*)?$`
                }
              ]
            }
          ]
        }).catch(() => [])
      : [],
    ga4 && paths.length
      ? googleApi(accessToken, `${ANALYTICS_DATA_API}/${link.ga4PropertyId}:runReport`, {
          dateRanges: [range],
          dimensions: [{ name: "date" }, { name: "landingPage" }],
          metrics: [{ name: "keyEvents" }, { name: "totalRevenue" }],
          dimensionFilter: {
            filter: {
              fieldName: "sessionDefaultChannelGroup",
              stringFilter: { matchType: "EXACT", value: "Organic Search" }
            }
          },
          limit: PROOF_ROW_LIMIT
        }).catch(() => null)
      : null,
    ga4
      ? googleApi(accessToken, `${ANALYTICS_DATA_API}/${link.ga4PropertyId}:runReport`, {
          dateRanges: [range],
          dimensions: [{ name: "date" }],
          metrics: [{ name: "keyEvents" }, { name: "totalRevenue" }],
          dimensionFilter: {
            filter: {
              fieldName: "sessionDefaultChannelGroup",
              stringFilter: { matchType: "EXACT", value: "Organic Search" }
            }
          },
          limit: 1000
        }).catch(() => null)
      : null,
    gsc ? loadSearchHistory(env, ownerEmail, link.gscSiteUrl).catch(() => []) : []
  ]);
  const rows = new Map();
  for (const row of daily || []) {
    const [date, page] = row.keys || [];
    rows.set(`${date} ${page}`, {
      day: date,
      page,
      clicks: Number(row.clicks || 0),
      impressions: Number(row.impressions || 0),
      keyEvents: 0
    });
  }
  const wanted = paths.length ? new Set(paths) : null;
  for (const row of analyticsPages?.rows || []) {
    const [date, landing] = (row.dimensionValues || []).map((value) => String(value?.value || ""));
    const path = landing.split("?")[0].replace(/\/+$/, "") || "/";
    if (!wanted?.has(path)) continue;
    const page = `https://${hostKey(host)}${path}`;
    const key = `${gaDay(date)} ${page}`;
    const entry = rows.get(key) || { day: gaDay(date), page, clicks: 0, impressions: 0, keyEvents: 0 };
    entry.keyEvents += Number(row.metricValues?.[0]?.value || 0);
    rows.set(key, entry);
  }
  return {
    connected: Boolean(gsc || ga4),
    searchConsole: Boolean(gsc),
    analytics: (analyticsDays?.rows || []).map((row) => ({
      day: gaDay(String(row.dimensionValues?.[0]?.value || "")),
      keyEvents: Number(row.metricValues?.[0]?.value || 0),
      revenue: Number(row.metricValues?.[1]?.value || 0)
    })),
    hasAnalytics: Boolean(ga4),
    daily: [...rows.values()],
    history: history || []
  };
}

const isoDay = (ms) => new Date(ms).toISOString().slice(0, 10);

export function searchConsoleMoves(recent, before, keywords, threshold) {
  const position = (rows) =>
    new Map(rows.map((row) => [String(row?.keys?.[0] || "").toLowerCase(), Number(row?.position) || 0]));
  const now = position(recent);
  const then = position(before);
  return keywords
    .map((keyword) => {
      const key = String(keyword).toLowerCase();
      const from = then.get(key) || 0;
      const to = now.get(key) || 0;
      return { keyword, from, to, move: from && to ? Math.abs(to - from) : 0 };
    })
    .filter((row) => row.move >= threshold)
    .sort((a, b) => b.move - a.move);
}

export async function searchConsoleKeywordMoves(env, ownerEmail, host, keywords, { threshold, now = Date.now() }) {
  if (!keywords.length || !googleConfigured(env) || !ownerEmail) return [];
  const connection = await loadGoogleConnection(env, ownerEmail);
  if (!connection || connection.status !== "active") return [];
  const scopes = grantedScopes(connection.scopes);
  if (!scopes.searchConsole) return [];
  const accessToken = await accessTokenFor(env, connection);
  const link = await siteLinkFor(env, ownerEmail, host, accessToken, scopes);
  if (!link.gscSiteUrl) return [];
  const day = 86_400_000;
  const ask = (startDate, endDate) =>
    querySearchAnalytics(accessToken, link.gscSiteUrl, {
      startDate,
      endDate,
      dimensions: ["query"],
      type: "web",
      rowLimit: 5000
    });
  const [recent, before] = await Promise.all([
    ask(isoDay(now - 5 * day), isoDay(now - 3 * day)),
    ask(isoDay(now - 12 * day), isoDay(now - 6 * day))
  ]);
  return searchConsoleMoves(recent, before, keywords, threshold);
}

export { googleConfigured, sealingConfigured };
