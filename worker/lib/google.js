import { AI_ASSISTANT_SOURCES } from "../../shared/ai-assistants.js";
import { GENERATIVE_AI_SCOPE, aiSearchPages, generativeAiRange } from "../../shared/ai-search-pages.js";
import { GOOGLE_UPDATES, updateClickWindows } from "../../shared/google-updates.js";
import { searchQualityPages } from "../../shared/quality-audit.js";
import {
  buildSearchPerformance,
  hostKey,
  keywordRowsFromSearchConsole,
  pageKey,
  pickAnalyticsProperty,
  pickSearchConsoleSite,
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
import {
  buildSearchPulse,
  buildSearchRanges,
  rangePageChanges,
  searchHistoryRanges,
  searchPulseRanges
} from "../../shared/search-pulse.js";
import { analyticsPagesFromTraffic, trafficSourceForAudit } from "./analytics-sources.js";
import { runBounded } from "./bounded.js";
import { bingAiCitedPages, citedSiteUrls } from "./own-ai-citations.js";
import { googleConfigured, sealingConfigured } from "./google-config.js";
import { latestTrafficAlert, loadSearchHistory, saveSearchHistory } from "./search-history.js";
import { loadGoogleUpdates } from "./site-notes.js";
import { jobScope, paidDataCovers } from "./spend-budget.js";
import { cleanText } from "./text.js";
import { accessTokenFor, loadGoogleConnection } from "./google-connection.js";
import { GoogleApiError, googleApi, googleError, googleFetch } from "./google-http.js";
import { grantedScopes } from "./google-oauth.js";

/** @typedef {import("../../shared/search-data.js").SearchConsoleRow} SearchConsoleRow */
/** @typedef {import("../../shared/search-data.js").AnalyticsProperty} AnalyticsProperty */
/** @typedef {import("../../shared/search-data.js").DateRange} DateRange */
/** @typedef {{ dimensionValues?: ({ value?: string } | null)[], metricValues?: ({ value?: string } | null)[] } | null} AnalyticsRow A GA4 Data API report row (vendor JSON) */
/** @typedef {{ property: string, displayName: string, account: string, hosts: string[] }} ListedProperty */
/** @typedef {{ path: string, sessions: number, keyEvents: number, revenue: number }} LandingPage */
/** @typedef {{ source: string, sessions: number, keyEvents: number }} AiSourceCount */
/** @typedef {{ sessions: number, keyEvents: number, sources?: AiSourceCount[], pages?: { path: string, sessions: number }[] }} AiReferralSummary */
/** @typedef {{ searchConsole?: boolean, analytics?: boolean }} GoogleScopes */
/** @typedef {{ gscSiteUrl: string, ga4PropertyId: string, ga4PropertyName: string, host?: string, auto?: boolean, listFailed?: boolean }} SiteLink */
/** @typedef {{ host: string, gscSiteUrl?: string, ga4PropertyId?: string, ga4PropertyName?: string, auto?: boolean }} SiteLinkInput */
/** @typedef {{ owner_email?: string | null, target_url?: string | null, access_mode?: string, gsc_site_url?: string | null }} SearchDataJob The audit job fields the Google data step reads */
/** @typedef {ReturnType<typeof buildSearchPerformance> & { aiReferrals?: unknown, brandSplit?: unknown, aiPages?: unknown, pulse?: unknown, ranges?: unknown, updateClicks?: unknown, trafficAlert?: unknown }} AuditSearchPerformance */
/** @typedef {{ provider: string, label: string, traffic: { daily?: unknown[], pages?: { path: string, sessions: number }[], aiReferrals?: { sessions?: number } | null } }} PrivacySource */

const SEARCH_CONSOLE_API = "https://searchconsole.googleapis.com/webmasters/v3";
const ANALYTICS_ADMIN_API = "https://analyticsadmin.googleapis.com/v1beta";
const ANALYTICS_DATA_API = "https://analyticsdata.googleapis.com/v1beta";
const ACCOUNT_SUMMARY_PAGE_SIZE = 200;
const MAX_ACCOUNT_SUMMARY_PAGES = 50;
const ANALYTICS_STREAM_CONCURRENCY = 5;
const URL_INSPECTION_API = "https://searchconsole.googleapis.com/v1/urlInspection/index:inspect";
const LONG_WINDOW_DAYS = 90;

/** @param {string | undefined} accessToken @returns {Promise<{ siteUrl: string, permissionLevel: string }[]>} */
export async function listSearchConsoleSites(accessToken) {
  const payload = await googleApi(accessToken, `${SEARCH_CONSOLE_API}/sites`);
  return (Array.isArray(payload?.siteEntry) ? payload.siteEntry : [])
    .filter((/** @type {any} */ site) => site?.siteUrl && site.permissionLevel !== "siteUnverifiedUser")
    .map((/** @type {any} */ site) => ({
      siteUrl: String(site.siteUrl),
      permissionLevel: String(site.permissionLevel || "")
    }));
}

/** @param {string | undefined} accessToken @returns {Promise<ListedProperty[]>} */
export async function listAnalyticsProperties(accessToken) {
  /** @type {ListedProperty[]} */
  const properties = [];
  /** @type {Set<string>} */
  const seen = new Set();
  /** @type {Set<string>} */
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

/** @param {string | undefined} accessToken @param {string} propertyId @returns {Promise<string[]>} */
async function analyticsPropertyHosts(accessToken, propertyId) {
  try {
    const streams = await googleApi(accessToken, `${ANALYTICS_ADMIN_API}/${propertyId}/dataStreams`);
    return (streams?.dataStreams || [])
      .map((/** @type {any} */ stream) => {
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

/** @param {string | undefined} accessToken @param {ListedProperty[]} properties @param {string} host */
export async function findAnalyticsProperty(accessToken, properties, host) {
  const wanted = hostKey(host);
  if (!wanted || !properties.length) return null;
  const brand = brandToken(wanted);
  /** @param {ListedProperty} property */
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
  return pickAnalyticsProperty(/** @type {ListedProperty[]} */ (looked.filter(Boolean)), wanted);
}

/** @param {string | undefined} accessToken @param {unknown} propertyId */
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

/** @param {string | undefined} accessToken @param {string} siteUrl @param {DateRange} range @param {string[]} dimensions */
function searchAnalytics(accessToken, siteUrl, range, dimensions) {
  return querySearchAnalytics(accessToken, siteUrl, {
    ...range,
    dimensions,
    type: "web",
    rowLimit: SEARCH_CONSOLE_ROW_LIMIT,
    dataState: "final"
  });
}

/** @param {string | undefined} accessToken @param {string} siteUrl @param {DateRange} range @param {string[]} dimensions @param {string} dataState */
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

/** @param {string | undefined} accessToken @param {string} siteUrl @param {DateRange} range */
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

/** @param {string | undefined} accessToken @param {string} siteUrl @param {DateRange} range @param {string} type */
function surfaceRows(accessToken, siteUrl, range, type) {
  return querySearchAnalytics(accessToken, siteUrl, {
    ...range,
    dimensions: ["page"],
    type,
    rowLimit: DISCOVER_NEWS_ROWS,
    dataState: "all"
  })
    .then((rows) =>
      rows.map((/** @type {SearchConsoleRow | null} */ row) => ({
        keys: [String(row?.keys?.[0] || "")],
        clicks: Number(row?.clicks || 0),
        impressions: Number(row?.impressions || 0)
      }))
    )
    .catch(() => []);
}

/** @param {string | undefined} accessToken @param {string} siteUrl @param {{ current: DateRange, previous: DateRange }} ranges */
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

/** @param {string | undefined} accessToken @param {string} siteUrl @param {{ current: DateRange, previous: DateRange }} ranges */
export async function visualSearchRows(accessToken, siteUrl, ranges) {
  const [current, previous] = await Promise.all([
    surfaceRows(accessToken, siteUrl, ranges.current, "webMultimodal"),
    surfaceRows(accessToken, siteUrl, ranges.previous, "webMultimodal")
  ]);
  return { range: ranges.current, current, previous };
}

/** @param {string | undefined} accessToken @param {unknown} url the page to notify about, sent as is in the JSON body @param {string} [type] @returns {Promise<any>} Google's answer (vendor JSON) */
export async function publishUrlNotification(accessToken, url, type = "URL_UPDATED") {
  return googleApi(accessToken, "https://indexing.googleapis.com/v3/urlNotifications:publish", { url, type });
}

/** @param {string | undefined} accessToken @param {string} siteUrl @param {Record<string, unknown>} request @returns {Promise<any[]>} Search Console rows (vendor JSON) */
export async function querySearchAnalytics(accessToken, siteUrl, request) {
  const payload = await googleApi(
    accessToken,
    `${SEARCH_CONSOLE_API}/sites/${encodeURIComponent(siteUrl)}/searchAnalytics/query`,
    request
  );
  return Array.isArray(payload?.rows) ? payload.rows : [];
}

/** @param {string | undefined} accessToken @param {string} siteUrl @param {string} url @returns {Promise<any>} the URL Inspection result (vendor JSON), or null */
export async function inspectUrl(accessToken, siteUrl, url) {
  const payload = await googleApi(accessToken, URL_INSPECTION_API, { inspectionUrl: url, siteUrl });
  return payload?.inspectionResult || null;
}

/** @param {string | undefined} accessToken @param {string} siteUrl @returns {Promise<any[]>} Search Console sitemap entries (vendor JSON) */
export async function listSitemaps(accessToken, siteUrl) {
  const payload = await googleApi(accessToken, `${SEARCH_CONSOLE_API}/sites/${encodeURIComponent(siteUrl)}/sitemaps`);
  return Array.isArray(payload?.sitemap) ? payload.sitemap : [];
}

/** @param {string | undefined} accessToken @param {string} siteUrl @param {string} feedpath */
export async function submitSitemap(accessToken, siteUrl, feedpath) {
  const response = await googleFetch(
    `${SEARCH_CONSOLE_API}/sites/${encodeURIComponent(siteUrl)}/sitemaps/${encodeURIComponent(feedpath)}`,
    { method: "PUT", headers: { authorization: `Bearer ${accessToken}` } }
  );
  if (!response.ok) throw await googleError(response);
}

/** @param {string | undefined} accessToken @param {string} siteUrl @param {string[]} urls */
async function inspectUrls(accessToken, siteUrl, urls) {
  const results = await runBounded(urls, 5, async (url) => {
    try {
      const result = await inspectUrl(accessToken, siteUrl, url);
      return result ? { url, result } : null;
    } catch {
      return null;
    }
  });
  const done = results.filter((entry) => entry != null);
  return done.length ? done : null;
}

/** @param {string | undefined} accessToken @param {string} property @param {DateRange} range @param {string} host */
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
  /** @type {LandingPage[]} */
  const pages = [];
  for (const row of /** @type {AnalyticsRow[]} */ (payload?.rows || [])) {
    const [hostName, landingPage] = (row?.dimensionValues || []).map((value) => String(value?.value || ""));
    if (hostKey(hostName) !== wanted || !landingPage.startsWith("/")) continue;
    const [sessions, keyEvents, revenue] = (row?.metricValues || []).map((value) => Number(value?.value || 0));
    pages.push({ path: landingPage.split("?")[0], sessions, keyEvents, revenue });
  }
  return { pages, currencyCode: String(payload?.metadata?.currencyCode || "") };
}

/** @param {AnalyticsRow[]} [rows] @param {string} [host] */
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

/** @param {string | undefined} accessToken @param {string} property @param {DateRange} range @param {string} host */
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
    daily: (daily?.rows || []).map((/** @type {AnalyticsRow} */ row) => ({
      date: String(row?.dimensionValues?.[0]?.value || ""),
      activeUsers: Number(row?.metricValues?.[0]?.value || 0) || 0,
      eventCount: Number(row?.metricValues?.[1]?.value || 0) || 0
    }))
  };
}

export { AI_ASSISTANT_SOURCES };
const AI_SOURCE_REGEX =
  ".*(chatgpt\\.com|openai\\.com|perplexity\\.ai|gemini\\.google\\.com|bard\\.google\\.com|copilot\\.microsoft\\.com|copilot\\.cloud\\.microsoft|claude\\.ai|chat\\.deepseek\\.com|grok\\.com|meta\\.ai|you\\.com).*";

export const GA4_AI_CHANNEL = "AI Assistant";

/** @description GA4 filter for sessions from AI assistants: the sources we name, or GA4's own AI Assistant channel, which also files assistants that Google recognises and we don't list. */
export const GA4_AI_FILTER = {
  orGroup: {
    expressions: [
      { filter: { fieldName: "sessionSource", stringFilter: { matchType: "FULL_REGEXP", value: AI_SOURCE_REGEX } } },
      {
        filter: {
          fieldName: "sessionDefaultChannelGroup",
          stringFilter: { matchType: "EXACT", value: GA4_AI_CHANNEL }
        }
      }
    ]
  }
};

const GA4_AI_DIMENSIONS = [
  { name: "hostName" },
  { name: "sessionSource" },
  { name: "landingPage" },
  { name: "sessionDefaultChannelGroup" }
];

/** @param {AnalyticsRow[]} [rows] @param {string} [host] */
export function aiReferralSummary(rows = [], host = "") {
  const wanted = hostKey(host);
  /** @type {Map<string, AiSourceCount>} */
  const bySource = new Map();
  /** @type {Map<string, number>} */
  const byPage = new Map();
  let sessions = 0;
  let keyEvents = 0;
  for (const row of rows) {
    const [hostName, source, landingPage, channel] = (row?.dimensionValues || []).map((value) =>
      String(value?.value || "")
    );
    if (wanted && hostKey(hostName) !== wanted) continue;
    const name =
      AI_ASSISTANT_SOURCES.find(([, pattern]) => pattern.test(source.toLowerCase()))?.[0] ||
      (channel === GA4_AI_CHANNEL ? source.toLowerCase() || "Other AI assistant" : "");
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

/** @param {string | undefined} accessToken @param {string} property @param {DateRange} range @param {string} host */
async function analyticsAiReferrals(accessToken, property, range, host) {
  const payload = await googleApi(accessToken, `${ANALYTICS_DATA_API}/${property}:runReport`, {
    dateRanges: [range],
    dimensions: GA4_AI_DIMENSIONS,
    metrics: [{ name: "sessions" }, { name: "keyEvents" }],
    dimensionFilter: GA4_AI_FILTER,
    orderBys: [{ metric: { metricName: "sessions" }, desc: true }],
    limit: 500
  });
  return aiReferralSummary(payload?.rows || [], host);
}

/** @param {number} events @param {number} sessions */
const perSession = (events, sessions) => (sessions > 0 ? Math.round((events / sessions) * 1000) / 1000 : null);

/** @param {{ pages: { path: string, sessions: number, keyEvents: number }[] }} [organic] @param {AiReferralSummary} [ai] @param {string[]} [aiPaths] */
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

/** @param {string | undefined} accessToken @param {string} property @param {DateRange} range @param {string} host */
export async function ga4AiReferralReport(accessToken, property, range, host) {
  const [organic, aiRows] = await Promise.all([
    analyticsLandingPages(accessToken, property, range, host),
    googleApi(accessToken, `${ANALYTICS_DATA_API}/${property}:runReport`, {
      dateRanges: [range],
      dimensions: GA4_AI_DIMENSIONS,
      metrics: [{ name: "sessions" }, { name: "keyEvents" }],
      dimensionFilter: GA4_AI_FILTER,
      orderBys: [{ metric: { metricName: "sessions" }, desc: true }],
      limit: 1000
    })
  ]);
  /** @type {AnalyticsRow[]} */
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

/** @param {Env} env @param {string} ownerEmail */
export async function siteLinksFor(env, ownerEmail) {
  const rows = await env.WAITLIST_DB.prepare(
    `SELECT target_host, gsc_site_url, ga4_property_id, ga4_property_name, auto, updated_at FROM google_site_links
      WHERE owner_email = ? ORDER BY target_host LIMIT 200`
  )
    .bind(ownerEmail)
    .all();
  return rows.results;
}

/** @param {Env} env @param {string} ownerEmail @param {SiteLinkInput} link */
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

/** @param {Env} env @param {string} ownerEmail @param {string} host @param {string | undefined} accessToken @param {GoogleScopes} scopes @returns {Promise<SiteLink>} */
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
  /** @returns {never[]} */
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

/** @param {unknown} current @param {unknown} previous */
export function brandSplitFromSearchConsole(current, previous) {
  /** @param {unknown} rows */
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

/** @param {unknown} current @param {unknown} previous @param {string} host */
export function brandSplitFromQueries(current, previous, host) {
  const brand = brandToken(host);
  if (!brand) return null;
  /** @param {unknown} rows */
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
/** @param {string} day */
const shiftDay = (day) => new Date(Date.parse(`${day}T00:00:00Z`) - YEAR_MS).toISOString().slice(0, 10);

/** @param {DateRange} range */
export function yearAgoRange(range) {
  return { startDate: shiftDay(range.startDate), endDate: shiftDay(range.endDate) };
}

/** @param {{ provider: string, label: string }} source */
const privacyAnalyticsSource = (source) => ({
  property: source.provider,
  displayName: source.label,
  provider: source.provider,
  label: source.label
});

const COMPARISON_MISSING_WARNING =
  "Search Console didn't return the previous 28 days, so this report shows no change figures. The next audit tries again.";

/** @param {Env} env @param {SearchDataJob} job */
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
  /** @type {string} */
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
  let privacy = /** @type {PrivacySource | null} */ (chosen?.traffic ? chosen : null);
  /** @param {string[]} [warnings] */
  const privacyOnly = (warnings = []) => {
    const all = [...warnings, ...(chosen?.warning ? [chosen.warning] : [])];
    if (!privacy) return { ...none, warnings: all };
    const searchPerformance = /** @type {AuditSearchPerformance} */ (
      buildSearchPerformance({
        host,
        ranges,
        analyticsProperty: privacyAnalyticsSource(privacy),
        ga4Pages: analyticsPagesFromTraffic(privacy.traffic),
        analyticsDaily: privacy.traffic.daily
      })
    );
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
    /** @template T @param {Promise<T>} promise @param {string} label */
    const settle = (promise, label) =>
      promise.catch((/** @type {{ message?: string } | null} */ error) => {
        warnings.push(`${label} data could not be read: ${cleanText(error?.message || "Google error.", 200)}`);
        return null;
      });
    let comparisonMissing = false;
    /** @template T @param {Promise<T>} promise */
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
    /** @param {DateRange} range */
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
    const searchPerformance = /** @type {AuditSearchPerformance} */ (
      buildSearchPerformance({
        host,
        ranges,
        comparison: !comparisonMissing,
        searchConsoleSite: gscPages ? link.gscSiteUrl : "",
        analyticsProperty:
          /** @type {AnalyticsProperty | undefined} null means none, and buildSearchPerformance reads it with ?. */ (
            privacy
              ? privacyAnalyticsSource(privacy)
              : analytics
                ? { property: link.ga4PropertyId, displayName: link.ga4PropertyName }
                : null
          ),
        gscPages: gscPages || [],
        gscPagesPrevious: gscPagesPrevious || [],
        ga4Pages: privacy ? analyticsPagesFromTraffic(privacy.traffic) : analytics?.pages || [],
        analyticsDaily: privacy?.traffic.daily,
        currencyCode: analytics?.currencyCode || ""
      })
    );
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
          range: /** @type {DateRange} aiPages is only set when generativeAiPageRows found a covered range */ (
            generativeAiRange(ranges.current)
          )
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
    /** @type {ReturnType<typeof buildSearchOpportunities> | null} */
    let searchOpportunities = null;
    /** @type {Set<string>} */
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
      const [inspections, aiCitedUrls, bingAiPages] = await Promise.all([
        inspectUrls(accessToken, link.gscSiteUrl, candidates),
        citedSiteUrls(env, ownerEmail, host).catch(() => null),
        bingAiCitedPages(env, ownerEmail, host).catch(() => [])
      ]);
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
        aiPages,
        aiCitedUrls,
        bingAiPages,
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
    return privacyOnly([
      cleanText(/** @type {{ message?: string } | null} */ (error)?.message || "Google data could not be read.", 240)
    ]);
  }
}

const PROOF_PAGE_LIMIT = 100;
const PROOF_ROW_LIMIT = 25000;
/** @param {unknown} value */
const regexText = (value) => String(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
/** @param {string} value */
const gaDay = (value) => `${value.slice(0, 4)}-${value.slice(4, 6)}-${value.slice(6, 8)}`;

/** @param {Env} env @param {string} ownerEmail @param {string} host @param {{ pages?: string[], startDate?: string, endDate?: string }} [options] */
export async function proofSearchData(env, ownerEmail, host, { pages = [], startDate, endDate } = {}) {
  const none = {
    connected: false,
    searchConsole: false,
    hasAnalytics: false,
    daily: [],
    analytics: [],
    history: []
  };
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
  /** @type {Map<string, { day: string, page: string, clicks: number, impressions: number, keyEvents: number }>} */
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
  for (const row of /** @type {NonNullable<AnalyticsRow>[]} */ (analyticsPages?.rows || [])) {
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
    analytics: (analyticsDays?.rows || []).map((/** @type {NonNullable<AnalyticsRow>} */ row) => ({
      day: gaDay(String(row.dimensionValues?.[0]?.value || "")),
      keyEvents: Number(row.metricValues?.[0]?.value || 0),
      revenue: Number(row.metricValues?.[1]?.value || 0)
    })),
    hasAnalytics: Boolean(ga4),
    daily: [...rows.values()],
    history: history || []
  };
}

/** @param {number} ms */
const isoDay = (ms) => new Date(ms).toISOString().slice(0, 10);

/** @template K
 * @param {SearchConsoleRow[]} recent @param {SearchConsoleRow[]} before @param {K[]} keywords @param {number} threshold */
export function searchConsoleMoves(recent, before, keywords, threshold) {
  /** @param {SearchConsoleRow[]} rows */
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

/** @template K
 * @param {Env} env @param {string} ownerEmail @param {string} host @param {K[]} keywords @param {{ threshold: number, now?: number }} options */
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
  /** @param {string} startDate @param {string} endDate */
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

export {
  addBusinessPhoto,
  businessAttributeOptions,
  businessProfileAddress,
  businessProfileStatuses,
  businessReviewTexts,
  businessSiteListings,
  createPlaceActionLink,
  deleteBusinessPhoto,
  deleteBusinessReviewReply,
  deletePlaceActionLink,
  googleUpdatedBusinessLocation,
  listPlaceActionLinks,
  patchBusinessLocation,
  patchPlaceActionLink,
  publishBusinessPost,
  readBusinessAttributes,
  readBusinessLocation,
  replyToBusinessReview,
  reviewReplyStatus,
  searchBusinessCategories,
  unansweredBusinessReviews,
  updateBusinessAttributes
} from "./google-business.js";
export {
  accessTokenFor,
  disconnectGoogle,
  googleTokenOutcomes,
  loadGoogleConnection,
  retryPendingGoogleRevokes,
  saveGoogleConnection
} from "./google-connection.js";
export { GoogleApiError, canRetryGoogleRequest, retryAfterMs } from "./google-http.js";
export { FREE_LISTING_DAYS, googleListingsForAudit } from "./google-merchant.js";
export {
  GOOGLE_CALLBACK_PATH,
  GOOGLE_SCOPES,
  GOOGLE_STATE_COOKIE,
  GOOGLE_STATE_TTL_SECONDS,
  OPTIONAL_GOOGLE_SCOPES,
  authorizationUrl,
  exchangeCode,
  grantedScopes,
  sitemapScopeReady
} from "./google-oauth.js";
export {
  openSecret,
  openSecretWithKey,
  pkcePair,
  randomState,
  sealSecret,
  sealingKeyMatches,
  stateContext,
  tokenContext
} from "./google-secrets.js";
