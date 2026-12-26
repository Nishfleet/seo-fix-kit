import { analyzeBingAiPerformance, MAX_BING_EXPORT_BYTES } from "../../shared/bing-ai-performance.js";
import { paidDataCovers } from "../lib/spend-budget.js";
import {
  bingCrawlIssues,
  bingCrawlSummary,
  bingDailyRows,
  bingKeyRows,
  parseBingDate
} from "../../shared/bing-organic.js";
import { withApiAccess } from "../lib/auth.js";
import {
  BingApiError,
  bingConfigured,
  bingGet,
  bingPost,
  listBingSites,
  markNeedsNewKey,
  openBingKey,
  pickBingSite
} from "../lib/bing-webmaster.js";
import { jsonNoStore } from "../lib/http.js";
import { DATA_CONNECTION_MESSAGE } from "../lib/paid-features.js";
import { checkQuotaSet } from "../lib/security.js";
import { hourWindow } from "../lib/text.js";
import { body, parseJsonBody, z } from "../lib/validation.js";

/** @typedef {import("../lib/bing-webmaster.js").BingSite} BingSite */
/** @typedef {{ ownerEmail: string, accessMode?: string }} BingAccess The signed-in API caller */
/** @typedef {{ access: BingAccess, apiKey: string, sites: BingSite[], siteUrl?: string, response?: undefined }} BingGateOpen */

export const BING_API_LIMITS = { callsHour: 300, submitBatch: 100, rows: 1000 };
/** @type {Record<string, number>} */
export const BING_PERIODS = { "7d": 7, "28d": 28, "90d": 90, "6m": 182 };

const SiteField = z.string().max(300).optional();
const UrlInfoBody = body({ site: SiteField, url: z.string().min(8).max(2048) });
const SubmitBody = body({
  site: SiteField,
  urls: z.array(z.string().max(2048)).min(1).max(BING_API_LIMITS.submitBatch)
});
const SitemapBody = body({ site: SiteField, sitemap: z.string().min(8).max(2048) });
const CitationsBody = body({ site: SiteField, csv: z.string().min(1).max(MAX_BING_EXPORT_BYTES) });

/** @param {string} error @param {string} code @param {number} status @param {Record<string, unknown>} [extra] */
const fail = (error, code, status, extra = {}) => jsonNoStore({ error, code, ...extra }, status);

/** @param {unknown} value */
function hostOf(value) {
  const raw = String(value || "").trim();
  if (!raw) return "";
  try {
    return new URL(/^[a-z]+:\/\//i.test(raw) ? raw : `https://${raw}`).hostname.toLowerCase();
  } catch {
    return "";
  }
}

/** @param {unknown} url @param {unknown} siteUrl */
const sameSite = (url, siteUrl) => {
  const root = hostOf(siteUrl).replace(/^www\./, "");
  const host = hostOf(url).replace(/^www\./, "");
  return Boolean(root) && /^https?:\/\//i.test(String(url)) && (host === root || host.endsWith(`.${root}`));
};

/** @param {BingSite[]} sites @param {string} site */
export function resolveBingSite(sites, site) {
  if (!site) return sites.length === 1 ? sites[0].siteUrl : "";
  const exact = sites.find((entry) => entry.siteUrl === site);
  if (exact) return exact.siteUrl;
  const host = hostOf(site);
  return host ? pickBingSite(sites, host) : "";
}

/** @param {Request} request @param {Env} env @param {string | null} site null lists the sites without picking one @param {BingAccess} access
 * @returns {Promise<{ response: Response } | BingGateOpen>} */
async function bingGate(request, env, site, access) {
  const origin = new URL(request.url).origin;
  if (!(await paidDataCovers(env, access.ownerEmail, access, { host: hostOf(site || "") })))
    return { response: fail(DATA_CONNECTION_MESSAGE, "PLAN_REQUIRED", 402, { upgrade_url: `${origin}/pricing` }) };
  if (!bingConfigured(env))
    return { response: fail("Bing Webmaster connections are not switched on yet.", "BING_NOT_CONFIGURED", 503) };
  const connectUrl = `${origin}/beta/sites`;
  const { connection, apiKey } = await openBingKey(env, access.ownerEmail);
  if (!apiKey) {
    const reconnect = connection && connection.status !== "active";
    return {
      response: fail(
        reconnect
          ? `Bing rejected the saved API key. Paste a new one at ${connectUrl}.`
          : `Connect Bing Webmaster Tools first: open ${connectUrl} and paste your Bing API key. It takes a minute.`,
        reconnect ? "BING_RECONNECT" : "BING_NOT_CONNECTED",
        409,
        { connect_url: connectUrl }
      )
    };
  }
  const hour = hourWindow(new Date());
  const limited = await checkQuotaSet(env, [
    {
      bucket: `bing:api:${hour.key}:${access.ownerEmail}`,
      limit: BING_API_LIMITS.callsHour,
      windowStart: hour.key,
      resetAt: hour.resetAt,
      error: `You have reached this hour's Bing limit (${BING_API_LIMITS.callsHour} calls). Try again after ${hour.resetAt.toISOString()}.`
    }
  ]);
  if (!limited.ok) return { response: fail(limited.error, "RATE_LIMITED", 429, { reset_at: limited.resetAt }) };
  /** @type {BingSite[]} */
  let sites;
  try {
    sites = await listBingSites(apiKey);
  } catch (error) {
    return { response: await bingFailure(env, access, error) };
  }
  if (site === null) return { access, apiKey, sites };
  const siteUrl = resolveBingSite(sites, site);
  if (!siteUrl) {
    return {
      response: fail(
        site
          ? `No verified Bing Webmaster site covers ${site}. Call bing_list_sites for the list.`
          : "Pass site: a site from bing_list_sites, or the site's domain.",
        "SITE_NOT_FOUND",
        404,
        { sites: sites.map((entry) => entry.siteUrl) }
      )
    };
  }
  return { access, apiKey, sites, siteUrl };
}

/** @param {Env} env @param {BingAccess} access @param {unknown} error */
async function bingFailure(env, access, error) {
  if (error instanceof BingApiError && error.invalidKey) {
    await markNeedsNewKey(env, access.ownerEmail, error.message).catch(() => {});
    return fail(error.message, "BING_RECONNECT", 409);
  }
  return fail(
    /** @type {{ message?: string } | null} */ (error)?.message || "Bing Webmaster Tools did not answer.",
    "BING_ERROR",
    502
  );
}

/** @param {Env} env @param {BingGateOpen} gate @param {() => Promise<Record<string, unknown>>} work */
async function run(env, gate, work) {
  try {
    return jsonNoStore({ ok: true, siteUrl: gate.siteUrl, ...(await work()) });
  } catch (error) {
    return bingFailure(env, gate.access, error);
  }
}

/** @param {URLSearchParams} params @returns {{ error: `period must be one of ${string}.`, days?: undefined, startDay?: undefined, endDay?: undefined } | { error?: undefined, days: number, startDay: string, endDay: string }} */
function periodRange(params) {
  const days = BING_PERIODS[params.get("period") || "28d"];
  if (!days) return { error: `period must be one of ${Object.keys(BING_PERIODS).join(", ")}.` };
  const end = new Date();
  const start = new Date(end.getTime() - days * 86_400_000);
  return { days, startDay: start.toISOString().slice(0, 10), endDay: end.toISOString().slice(0, 10) };
}

/** @param {URLSearchParams} params */
function rowLimit(params) {
  const limit = Number(params.get("limit") || 100);
  return Number.isInteger(limit) && limit > 0 ? Math.min(limit, BING_API_LIMITS.rows) : 100;
}

export const apiBingSites = withApiAccess(async function apiBingSites(request, env, access) {
  const gate = await bingGate(request, env, null, access);
  if (gate.response) return gate.response;
  return jsonNoStore({ ok: true, sites: gate.sites });
});

/** @param {string} method @param {string} field */
function keyedRows(method, field) {
  return withApiAccess(async (request, env, access) => {
    const params = new URL(request.url).searchParams;
    const range = periodRange(params);
    if (range.error) return fail(range.error, "BAD_REQUEST", 400);
    const gate = await bingGate(request, env, params.get("site") || "", access);
    if (gate.response) return gate.response;
    return run(env, gate, async () => {
      const raw = await bingGet(method, { siteUrl: gate.siteUrl }, gate.apiKey);
      const rows = bingKeyRows(raw, { startDay: range.startDay, endDay: range.endDay, limit: rowLimit(params) });
      return {
        period: `${range.days}d`,
        startDate: range.startDay,
        endDate: range.endDay,
        rows: rows.map(({ key, ...row }) => ({ [field]: key, ...row }))
      };
    });
  });
}

export const apiBingQueries = keyedRows("GetQueryStats", "query");
export const apiBingPages = keyedRows("GetPageStats", "url");

export const apiBingTraffic = withApiAccess(async function apiBingTraffic(request, env, access) {
  const params = new URL(request.url).searchParams;
  const range = periodRange(params);
  if (range.error) return fail(range.error, "BAD_REQUEST", 400);
  const gate = await bingGate(request, env, params.get("site") || "", access);
  if (gate.response) return gate.response;
  return run(env, gate, async () => {
    const daily = bingDailyRows(await bingGet("GetRankAndTrafficStats", { siteUrl: gate.siteUrl }, gate.apiKey));
    const rows = daily.filter((row) => row.day >= range.startDay && row.day <= range.endDay);
    return {
      period: `${range.days}d`,
      clicks: rows.reduce((sum, row) => sum + row.clicks, 0),
      impressions: rows.reduce((sum, row) => sum + row.impressions, 0),
      daily: rows
    };
  });
});

export const apiBingCrawlIssues = withApiAccess(async function apiBingCrawlIssues(request, env, access) {
  const params = new URL(request.url).searchParams;
  const gate = await bingGate(request, env, params.get("site") || "", access);
  if (gate.response) return gate.response;
  return run(env, gate, async () => {
    const [issues, stats] = await Promise.all([
      bingGet("GetCrawlIssues", { siteUrl: gate.siteUrl }, gate.apiKey),
      bingGet("GetCrawlStats", { siteUrl: gate.siteUrl }, gate.apiKey).catch(() => null)
    ]);
    return { crawl: bingCrawlSummary(stats), issues: bingCrawlIssues(issues, rowLimit(params)) };
  });
});

/** @param {any} info Bing's GetUrlInfo answer (vendor JSON) */
export function urlInfoResponse(info) {
  if (!info) return null;
  return {
    url: String(info.Url || ""),
    httpStatus: Number(info.HttpStatus || 0) || null,
    lastCrawled: parseBingDate(info.LastCrawledDate),
    discovered: parseBingDate(info.DiscoveryDate),
    documentSize: Number(info.DocumentSize || 0),
    anchorCount: Number(info.AnchorCount || 0),
    childUrls: Number(info.TotalChildUrlCount || 0),
    isPage: info.IsPage !== false
  };
}

export const apiBingUrlInfo = withApiAccess(async function apiBingUrlInfo(request, env, access) {
  const parsed = await parseJsonBody(request, UrlInfoBody);
  if (parsed.error) return jsonNoStore(parsed.error, 400);
  const gate = await bingGate(request, env, parsed.data.site || hostOf(parsed.data.url), access);
  if (gate.response) return gate.response;
  if (!sameSite(parsed.data.url, gate.siteUrl)) return fail(`That URL is not on ${gate.siteUrl}.`, "BAD_REQUEST", 400);
  return run(env, gate, async () => ({
    info: urlInfoResponse(await bingGet("GetUrlInfo", { siteUrl: gate.siteUrl, url: parsed.data.url }, gate.apiKey))
  }));
});

export const apiBingSubmitUrls = withApiAccess(async function apiBingSubmitUrls(request, env, access) {
  const parsed = await parseJsonBody(request, SubmitBody);
  if (parsed.error) return jsonNoStore(parsed.error, 400);
  const gate = await bingGate(request, env, parsed.data.site || hostOf(parsed.data.urls[0]), access);
  if (gate.response) return gate.response;
  const urls = [...new Set(parsed.data.urls.map((url) => url.trim()))];
  const foreign = urls.filter((url) => !sameSite(url, gate.siteUrl));
  if (foreign.length) return fail(`These URLs are not on ${gate.siteUrl}.`, "BAD_REQUEST", 400, { urls: foreign });
  return run(env, gate, async () => {
    const quota = await bingGet("GetUrlSubmissionQuota", { siteUrl: gate.siteUrl }, gate.apiKey).catch(() => null);
    const daily = quota ? Number(quota.DailyQuota ?? 0) : null;
    if (daily !== null && daily < urls.length) {
      throw new BingApiError(`Bing allows ${daily} more URL submissions today for this site. Send fewer URLs.`, {
        status: 429
      });
    }
    await bingPost("SubmitUrlBatch", { siteUrl: gate.siteUrl, urlList: urls }, gate.apiKey);
    return { submitted: urls.length, quotaLeftToday: daily === null ? null : daily - urls.length };
  });
});

export const apiBingSitemaps = withApiAccess(async function apiBingSitemaps(request, env, access) {
  const gate = await bingGate(request, env, new URL(request.url).searchParams.get("site") || "", access);
  if (gate.response) return gate.response;
  return run(env, gate, async () => {
    const feeds = await bingGet("GetFeeds", { siteUrl: gate.siteUrl }, gate.apiKey);
    return {
      sitemaps: (Array.isArray(feeds) ? feeds : []).map((/** @type {any} */ feed) => ({
        url: String(feed?.Url || ""),
        status: String(feed?.Status || ""),
        type: String(feed?.Type || ""),
        submitted: parseBingDate(feed?.Submitted),
        lastCrawled: parseBingDate(feed?.LastCrawled),
        urlCount: Number(feed?.UrlCount || 0)
      }))
    };
  });
});

export const apiBingSubmitSitemap = withApiAccess(async function apiBingSubmitSitemap(request, env, access) {
  const parsed = await parseJsonBody(request, SitemapBody);
  if (parsed.error) return jsonNoStore(parsed.error, 400);
  const gate = await bingGate(request, env, parsed.data.site || hostOf(parsed.data.sitemap), access);
  if (gate.response) return gate.response;
  if (!sameSite(parsed.data.sitemap, gate.siteUrl))
    return fail(`The sitemap must be on ${gate.siteUrl}.`, "BAD_REQUEST", 400);
  return run(env, gate, async () => {
    await bingPost("SubmitFeed", { siteUrl: gate.siteUrl, feedUrl: parsed.data.sitemap }, gate.apiKey);
    return { submitted: parsed.data.sitemap };
  });
});

export const apiBingAiCitations = withApiAccess(async function apiBingAiCitations(request, env, access) {
  const parsed = await parseJsonBody(request, CitationsBody);
  if (parsed.error) return jsonNoStore(parsed.error, 400);
  const host = hostOf(parsed.data.site || "");
  if (!(await paidDataCovers(env, access.ownerEmail, access, { host })))
    return fail(DATA_CONNECTION_MESSAGE, "PLAN_REQUIRED", 402);
  const analysis = analyzeBingAiPerformance(parsed.data.csv, { host });
  if (analysis.status !== "ready")
    return fail(
      analysis.status === "unrecognized"
        ? "That file has no citations column. In Bing Webmaster Tools, open AI Performance and export the grounding queries or pages as CSV."
        : "That export has no citations in it.",
      "BAD_REQUEST",
      422
    );
  return jsonNoStore({ ok: true, analysis });
});
