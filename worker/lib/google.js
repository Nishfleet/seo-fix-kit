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
  buildSearchOpportunities,
  inspectionCandidates,
  vanishedPages
} from "../../shared/search-opportunities.js";
import { runBounded } from "./bounded.js";
import { hasPaidFixPack } from "./paid-features.js";
import { cleanText } from "./text.js";

export const GOOGLE_SCOPES = {
  searchConsole: "https://www.googleapis.com/auth/webmasters.readonly",
  analytics: "https://www.googleapis.com/auth/analytics.readonly"
};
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
const MAX_ANALYTICS_PROPERTIES = 25;
const URL_INSPECTION_API = "https://searchconsole.googleapis.com/v1/urlInspection/index:inspect";
const LONG_WINDOW_DAYS = 90;
const KEY_INFO = new TextEncoder().encode("seofixkit google tokens v1");

export class GoogleApiError extends Error {
  /** @param {string} message
   * @param {{ status?: number, code?: string, cause?: unknown }} [details]
   */
  constructor(message, { status = 0, code = "", cause } = {}) {
    super(message, cause === undefined ? undefined : { cause });
    this.name = "GoogleApiError";
    this.status = status;
    this.code = code;
  }
}

/** @param {Partial<Env>} env */
export function googleConfigured(env) {
  return Boolean(
    env?.WAITLIST_DB && env.GOOGLE_OAUTH_CLIENT_ID && env.GOOGLE_OAUTH_CLIENT_SECRET && tokenKeyBytes(env).length >= 32
  );
}

/** @param {Partial<Env>} env */
export function sealingConfigured(env) {
  return Boolean(env?.WAITLIST_DB) && tokenKeyBytes(env).length >= 32;
}

/** @param {Partial<Env>} env */
function tokenKeyBytes(env) {
  try {
    return base64UrlDecode(String(env?.GOOGLE_TOKEN_KEY || ""));
  } catch {
    return new Uint8Array();
  }
}

/** @param {Uint8Array} bytes */
function base64Url(bytes) {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/** @param {string} value */
function base64UrlDecode(value) {
  const padded = String(value || "")
    .trim()
    .replace(/-/g, "+")
    .replace(/_/g, "/");
  const binary = atob(padded + "=".repeat((4 - (padded.length % 4)) % 4));
  return Uint8Array.from(binary, (char) => char.charCodeAt(0));
}

/** @param {Partial<Env>} env */
async function aesKey(env) {
  const base = await crypto.subtle.importKey("raw", tokenKeyBytes(env), "HKDF", false, ["deriveKey"]);
  return crypto.subtle.deriveKey(
    { name: "HKDF", hash: "SHA-256", salt: new Uint8Array(32), info: KEY_INFO },
    base,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"]
  );
}

/** @param {Partial<Env>} env
 * @param {string} plaintext
 * @param {string} context
 */
export async function sealSecret(env, plaintext, context) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const sealed = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv, additionalData: new TextEncoder().encode(context) },
    await aesKey(env),
    new TextEncoder().encode(String(plaintext))
  );
  return `v1.${base64Url(iv)}.${base64Url(new Uint8Array(sealed))}`;
}

/** @param {Partial<Env>} env
 * @param {string} sealed
 * @param {string} context
 * @returns {Promise<string|null>}
 */
export async function openSecret(env, sealed, context) {
  const parts = String(sealed || "").split(".");
  if (parts.length !== 3 || parts[0] !== "v1") return null;
  try {
    const plain = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv: base64UrlDecode(parts[1]), additionalData: new TextEncoder().encode(context) },
      await aesKey(env),
      base64UrlDecode(parts[2])
    );
    return new TextDecoder().decode(plain);
  } catch {
    return null;
  }
}

/** @param {string} ownerEmail */
export function tokenContext(ownerEmail) {
  return `google-refresh-token:${String(ownerEmail || "").toLowerCase()}`;
}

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

/** @param {Partial<Env>} env
 * @param {{ redirectUri: string, state: string, challenge: string, loginHint?: string }} options
 */
export function authorizationUrl(env, { redirectUri, state, challenge, loginHint = "" }) {
  const url = new URL(AUTH_URL);
  url.search = new URLSearchParams({
    client_id: String(env.GOOGLE_OAUTH_CLIENT_ID || ""),
    redirect_uri: redirectUri,
    response_type: "code",
    scope: ["openid", "email", GOOGLE_SCOPES.searchConsole, GOOGLE_SCOPES.analytics].join(" "),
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

/** @param {string} url
 * @param {RequestInit} [init]
 */
async function googleFetch(url, init = {}) {
  try {
    // eslint-disable-next-line no-restricted-globals -- fixed Google OAuth and API hosts, never a customer URL
    return await fetch(url, { ...init, redirect: "manual", signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
  } catch (error) {
    throw new GoogleApiError("Google did not answer in time. Try again.", { code: "network", cause: error });
  }
}

/** @param {Response} response */
async function googleError(response) {
  const payload = await response.json().catch(() => ({}));
  const code = String(payload?.error?.status || payload?.error || "");
  const message = cleanText(payload?.error?.message || payload?.error_description || "", 240);
  return new GoogleApiError(message || `Google answered ${response.status}.`, { status: response.status, code });
}

/** @param {Partial<Env>} env
 * @param {Record<string, string>} params
 */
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

/** @param {string} idToken */
function idTokenEmail(idToken) {
  try {
    const payload = JSON.parse(new TextDecoder().decode(base64UrlDecode(String(idToken || "").split(".")[1] || "")));
    return payload?.email_verified === false ? "" : cleanText(payload?.email || "", 200);
  } catch {
    return "";
  }
}

/** @param {Partial<Env>} env
 * @param {{ code: string, verifier: string, redirectUri: string }} options
 */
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

/** @param {Partial<Env>} env
 * @param {string} refreshToken
 */
export async function refreshAccessToken(env, refreshToken) {
  const payload = await tokenRequest(env, { grant_type: "refresh_token", refresh_token: refreshToken });
  return { accessToken: String(payload.access_token || ""), scope: String(payload.scope || "") };
}

/** @param {string} token */
export async function revokeToken(token) {
  if (!token) return false;
  const response = await googleFetch(REVOKE_URL, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ token }).toString()
  });
  return response.ok || response.status === 400;
}

/** @param {string} accessToken
 * @param {string} url
 * @param {unknown} [body]
 */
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

/** @param {string} scope */
export function grantedScopes(scope = "") {
  const granted = new Set(String(scope || "").split(/\s+/));
  return { searchConsole: granted.has(GOOGLE_SCOPES.searchConsole), analytics: granted.has(GOOGLE_SCOPES.analytics) };
}

/** @param {string} accessToken */
export async function listSearchConsoleSites(accessToken) {
  const payload = await googleApi(accessToken, `${SEARCH_CONSOLE_API}/sites`);
  return (Array.isArray(payload?.siteEntry) ? payload.siteEntry : [])
    .filter((site) => site?.siteUrl && site.permissionLevel !== "siteUnverifiedUser")
    .map((site) => ({ siteUrl: String(site.siteUrl), permissionLevel: String(site.permissionLevel || "") }));
}

/** @param {string} accessToken */
export async function listAnalyticsProperties(accessToken) {
  const payload = await googleApi(accessToken, `${ANALYTICS_ADMIN_API}/accountSummaries?pageSize=200`);
  const properties = [];
  for (const account of payload?.accountSummaries || []) {
    for (const property of account?.propertySummaries || []) {
      if (!/^properties\/\d+$/.test(String(property?.property || ""))) continue;
      properties.push({
        property: String(property.property),
        displayName: cleanText(property.displayName || property.property, 120),
        account: cleanText(account.displayName || "", 120),
        hosts: /** @type {string[]} */ ([])
      });
    }
  }
  const listed = properties.slice(0, MAX_ANALYTICS_PROPERTIES);
  await Promise.all(
    listed.map(async (property) => {
      try {
        const streams = await googleApi(accessToken, `${ANALYTICS_ADMIN_API}/${property.property}/dataStreams`);
        property.hosts = (streams?.dataStreams || [])
          .map((stream) => {
            try {
              return hostKey(new URL(stream?.webStreamData?.defaultUri || "").hostname);
            } catch {
              return "";
            }
          })
          .filter(Boolean);
      } catch {
        property.hosts = [];
      }
    })
  );
  return listed;
}

/** @param {string} accessToken
 * @param {string} siteUrl
 * @param {{ startDate: string, endDate: string }} range
 * @param {string[]} dimensions
 */
async function searchAnalytics(accessToken, siteUrl, range, dimensions) {
  const payload = await googleApi(
    accessToken,
    `${SEARCH_CONSOLE_API}/sites/${encodeURIComponent(siteUrl)}/searchAnalytics/query`,
    { ...range, dimensions, type: "web", rowLimit: SEARCH_CONSOLE_ROW_LIMIT, dataState: "final" }
  );
  return Array.isArray(payload?.rows) ? payload.rows : [];
}

/** @param {string} accessToken
 * @param {string} siteUrl
 */
async function listSitemaps(accessToken, siteUrl) {
  const payload = await googleApi(accessToken, `${SEARCH_CONSOLE_API}/sites/${encodeURIComponent(siteUrl)}/sitemaps`);
  return Array.isArray(payload?.sitemap) ? payload.sitemap : [];
}

/** @param {string} accessToken
 * @param {string} siteUrl
 * @param {string[]} urls
 */
async function inspectUrls(accessToken, siteUrl, urls) {
  const results = await runBounded(urls, 5, async (url) => {
    try {
      const payload = await googleApi(accessToken, URL_INSPECTION_API, { inspectionUrl: url, siteUrl });
      return payload?.inspectionResult ? { url, result: payload.inspectionResult } : null;
    } catch {
      return null;
    }
  });
  const done = results.filter(Boolean);
  return done.length ? done : null;
}

/** @param {string} accessToken
 * @param {string} property
 * @param {{ startDate: string, endDate: string }} range
 * @param {string} host
 */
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

/** @param {Env} env
 * @param {string} ownerEmail
 */
export async function loadGoogleConnection(env, ownerEmail) {
  if (!env.WAITLIST_DB || !ownerEmail) return null;
  return env.WAITLIST_DB.prepare(`SELECT * FROM google_connections WHERE owner_email = ? LIMIT 1`)
    .bind(ownerEmail)
    .first();
}

/** @param {Env} env
 * @param {string} ownerEmail
 * @param {{ refreshToken: string, scope: string, googleEmail: string }} grant
 */
export async function saveGoogleConnection(env, ownerEmail, { refreshToken, scope, googleEmail }) {
  const now = new Date().toISOString();
  const sealed = await sealSecret(env, refreshToken, tokenContext(ownerEmail));
  await env.WAITLIST_DB.prepare(
    `INSERT INTO google_connections
       (owner_email, google_email, scopes, refresh_token_enc, status, last_error, created_at, updated_at)
     VALUES (?, ?, ?, ?, 'active', NULL, ?, ?)
     ON CONFLICT(owner_email) DO UPDATE SET
       google_email = excluded.google_email,
       scopes = excluded.scopes,
       refresh_token_enc = excluded.refresh_token_enc,
       status = 'active',
       last_error = NULL,
       updated_at = excluded.updated_at`
  )
    .bind(ownerEmail, googleEmail, scope, sealed, now, now)
    .run();
}

/** @param {Env} env
 * @param {string} ownerEmail
 * @param {string} message
 */
async function markNeedsReconnect(env, ownerEmail, message) {
  await env.WAITLIST_DB.prepare(
    `UPDATE google_connections SET status = 'needs_reconnect', last_error = ?, updated_at = ? WHERE owner_email = ?`
  )
    .bind(cleanText(message, 240), new Date().toISOString(), ownerEmail)
    .run();
}

/** @param {Env} env
 * @param {Record<string, any>} connection
 */
export async function accessTokenFor(env, connection) {
  const refreshToken = await openSecret(env, connection.refresh_token_enc, tokenContext(connection.owner_email));
  if (!refreshToken) {
    await markNeedsReconnect(env, connection.owner_email, "The saved Google sign-in can no longer be read. Reconnect.");
    throw new GoogleApiError("Reconnect Google to keep pulling Search Console and GA4 data.", {
      code: "needs_reconnect"
    });
  }
  try {
    const { accessToken } = await refreshAccessToken(env, refreshToken);
    await env.WAITLIST_DB.prepare(`UPDATE google_connections SET last_used_at = ? WHERE owner_email = ?`)
      .bind(new Date().toISOString(), connection.owner_email)
      .run();
    return accessToken;
  } catch (error) {
    if (error instanceof GoogleApiError && error.code === "invalid_grant") {
      await markNeedsReconnect(env, connection.owner_email, "Google access was revoked or expired. Reconnect.");
      throw new GoogleApiError("Reconnect Google to keep pulling Search Console and GA4 data.", {
        code: "needs_reconnect"
      });
    }
    throw error;
  }
}

/** @param {Env} env
 * @param {string} ownerEmail
 * @returns {Promise<{ revokedAtGoogle: boolean }>}
 */
export async function disconnectGoogle(env, ownerEmail) {
  const connection = await loadGoogleConnection(env, ownerEmail);
  let revokedAtGoogle = false;
  if (connection?.refresh_token_enc) {
    const refreshToken = await openSecret(env, connection.refresh_token_enc, tokenContext(ownerEmail));
    try {
      revokedAtGoogle = refreshToken ? await revokeToken(refreshToken) : false;
    } catch {
      revokedAtGoogle = false;
    }
  }
  await env.WAITLIST_DB.batch([
    env.WAITLIST_DB.prepare(`DELETE FROM google_site_links WHERE owner_email = ?`).bind(ownerEmail),
    env.WAITLIST_DB.prepare(`DELETE FROM google_connections WHERE owner_email = ?`).bind(ownerEmail)
  ]);
  return { revokedAtGoogle };
}

/** @param {Env} env
 * @param {string} ownerEmail
 */
export async function siteLinksFor(env, ownerEmail) {
  const rows = await env.WAITLIST_DB.prepare(
    `SELECT target_host, gsc_site_url, ga4_property_id, ga4_property_name, auto, updated_at
     FROM google_site_links WHERE owner_email = ? ORDER BY target_host LIMIT 200`
  )
    .bind(ownerEmail)
    .all();
  return rows.results || [];
}

/** @param {Env} env
 * @param {string} ownerEmail
 * @param {{ host: string, gscSiteUrl: string, ga4PropertyId: string, ga4PropertyName: string, auto: boolean }} link
 */
export async function saveSiteLink(env, ownerEmail, link) {
  await env.WAITLIST_DB.prepare(
    `INSERT INTO google_site_links
       (owner_email, target_host, gsc_site_url, ga4_property_id, ga4_property_name, auto, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(owner_email, target_host) DO UPDATE SET
       gsc_site_url = excluded.gsc_site_url,
       ga4_property_id = excluded.ga4_property_id,
       ga4_property_name = excluded.ga4_property_name,
       auto = excluded.auto,
       updated_at = excluded.updated_at`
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

/** @param {Env} env
 * @param {string} ownerEmail
 * @param {string} host
 * @param {string} accessToken
 * @param {{ searchConsole: boolean, analytics: boolean }} scopes
 */
async function siteLinkFor(env, ownerEmail, host, accessToken, scopes) {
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
  const [sites, properties] = await Promise.all([
    scopes.searchConsole ? listSearchConsoleSites(accessToken).catch(() => []) : [],
    scopes.analytics ? listAnalyticsProperties(accessToken).catch(() => []) : []
  ]);
  const property = pickAnalyticsProperty(properties, host);
  const link = {
    host,
    gscSiteUrl: pickSearchConsoleSite(sites, host),
    ga4PropertyId: property?.property || "",
    ga4PropertyName: property?.displayName || "",
    auto: true
  };
  if (link.gscSiteUrl || link.ga4PropertyId) await saveSiteLink(env, ownerEmail, link);
  return link;
}

/** @param {Env} env
 * @param {{ owner_email?: string, access_mode?: string, target_url?: string }} job
 * @param {{ now?: number }} [options]
 * @returns {Promise<{ keywordRows: Record<string, unknown>[], searchPerformance: ReturnType<typeof buildSearchPerformance> | null, searchOpportunities: ReturnType<typeof buildSearchOpportunities> | null, searchConsolePageKeys: Set<string> | null, warnings: string[] }>}
 */
export async function searchDataForAudit(env, job, { now = Date.now() } = {}) {
  /** @type {{ keywordRows: Record<string, unknown>[], searchPerformance: ReturnType<typeof buildSearchPerformance> | null, searchOpportunities: ReturnType<typeof buildSearchOpportunities> | null, searchConsolePageKeys: Set<string> | null, warnings: string[] }} */
  const none = {
    keywordRows: [],
    searchPerformance: null,
    searchOpportunities: null,
    searchConsolePageKeys: null,
    warnings: []
  };
  const ownerEmail = String(job?.owner_email || "");
  if (!googleConfigured(env) || !ownerEmail) return none;
  const connection = await loadGoogleConnection(env, ownerEmail).catch(() => null);
  if (!connection || connection.status !== "active") return none;
  if (!(await hasPaidFixPack(env, ownerEmail, { accessMode: job.access_mode }))) return none;
  let host;
  try {
    host = new URL(String(job.target_url || "")).hostname;
  } catch {
    return none;
  }
  try {
    const accessToken = await accessTokenFor(env, connection);
    const scopes = grantedScopes(connection.scopes);
    const link = await siteLinkFor(env, ownerEmail, host, accessToken, scopes);
    if (!link.gscSiteUrl && !link.ga4PropertyId) {
      return {
        ...none,
        warnings: [
          `No Search Console property or GA4 property in ${connection.google_email || "your Google account"} matches ${hostKey(host)}. Pick one on the Sites page.`
        ]
      };
    }
    const ranges = searchDataDateRanges(now);
    const warnings = [];
    const settle = (promise, label) =>
      promise.catch((error) => {
        warnings.push(`${label} data could not be read: ${cleanText(error?.message || "Google error.", 200)}`);
        return null;
      });
    const gsc = link.gscSiteUrl && scopes.searchConsole;
    const ga4 = link.ga4PropertyId && scopes.analytics;
    const longRange = searchDataDateRanges(now, LONG_WINDOW_DAYS).current;
    const [queries, previousQueries, gscPages, gscPagesPrevious, analytics, longQueries, sitemaps] = await Promise.all([
      gsc
        ? settle(searchAnalytics(accessToken, link.gscSiteUrl, ranges.current, ["query", "page"]), "Search Console")
        : null,
      gsc ? searchAnalytics(accessToken, link.gscSiteUrl, ranges.previous, ["query", "page"]).catch(() => []) : null,
      gsc ? settle(searchAnalytics(accessToken, link.gscSiteUrl, ranges.current, ["page"]), "Search Console") : null,
      gsc ? searchAnalytics(accessToken, link.gscSiteUrl, ranges.previous, ["page"]).catch(() => []) : null,
      ga4 ? settle(analyticsLandingPages(accessToken, link.ga4PropertyId, ranges.current, host), "GA4") : null,
      gsc ? searchAnalytics(accessToken, link.gscSiteUrl, longRange, ["query", "page"]).catch(() => []) : null,
      gsc ? listSitemaps(accessToken, link.gscSiteUrl).catch(() => null) : null
    ]);
    const searchPerformance = buildSearchPerformance({
      host,
      ranges,
      searchConsoleSite: gscPages ? link.gscSiteUrl : "",
      analyticsProperty: analytics ? { property: link.ga4PropertyId, displayName: link.ga4PropertyName } : null,
      gscPages: gscPages || [],
      gscPagesPrevious: gscPagesPrevious || [],
      ga4Pages: analytics?.pages || [],
      currencyCode: analytics?.currencyCode || ""
    });
    let searchOpportunities = null;
    /** @type {Set<string>} */
    const searchConsolePageKeys = new Set();
    if (gsc && queries && gscPages) {
      for (const row of gscPages) if (Number(row?.impressions) > 0) searchConsolePageKeys.add(pageKey(row?.keys?.[0]));
      const candidates = inspectionCandidates({
        siteUrl: link.gscSiteUrl,
        targetUrl: String(job.target_url || ""),
        host,
        vanished: vanishedPages(gscPages, gscPagesPrevious || [], host),
        ga4Pages: analytics?.pages || [],
        gscPages
      });
      const inspections = await inspectUrls(accessToken, link.gscSiteUrl, candidates).catch(() => null);
      searchOpportunities = buildSearchOpportunities({
        host,
        range: ranges.current,
        queries,
        previousQueries: previousQueries || [],
        longQueries: longQueries || [],
        gscPages,
        gscPagesPrevious: gscPagesPrevious || [],
        inspections,
        sitemaps,
        now
      });
    }
    return {
      keywordRows: keywordRowsFromSearchConsole(queries || [], previousQueries || [], host),
      searchPerformance: searchPerformance.status === "ready" ? searchPerformance : null,
      searchOpportunities: searchOpportunities?.status === "ready" ? searchOpportunities : null,
      searchConsolePageKeys: gscPages && gscPages.length < SEARCH_CONSOLE_ROW_LIMIT ? searchConsolePageKeys : null,
      warnings: [...new Set(warnings)]
    };
  } catch (error) {
    return { ...none, warnings: [cleanText(error?.message || "Google data could not be read.", 240)] };
  }
}
