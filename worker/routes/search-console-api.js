// upstream: https://github.com/Illyism/seo-skills/blob/main/seo/google-search-console/SKILL.md (MIT) - tool shapes and workflows.
import {
  GENERATIVE_AI_FIRST_DAY,
  GENERATIVE_AI_SEARCH_TYPES,
  pickSearchConsoleSite,
  platformProperty
} from "../../shared/search-data.js";
import { paidDataCovers } from "../lib/spend-budget.js";
import { withApiAccess } from "../lib/auth.js";
import {
  GoogleApiError,
  accessTokenFor,
  googleConfigured,
  grantedScopes,
  inspectUrl,
  listSearchConsoleSites,
  listSitemaps,
  loadGoogleConnection,
  querySearchAnalytics,
  searchDataForAudit,
  sitemapScopeReady,
  submitSitemap
} from "../lib/google.js";
import { jsonNoStore } from "../lib/http.js";
import { DATA_CONNECTION_MESSAGE } from "../lib/paid-features.js";
import { runBounded } from "../lib/bounded.js";
import { checkQuotaSet } from "../lib/security.js";
import { dayWindow, hourWindow } from "../lib/text.js";
import {
  COMPARISON_QUERY,
  QUESTION_QUERY,
  brandToken,
  classifyInspection,
  comparisonQueries,
  queryPageRows,
  questionQueries
} from "../../shared/search-opportunities.js";
import { body, parseJsonBody, z } from "../lib/validation.js";
import { pacificDate } from "../../shared/search-pulse.js";

export const GSC_DIMENSIONS = [
  "query",
  "page",
  "date",
  "country",
  "device",
  "searchAppearance",
  "brandedClassification"
];
export const GSC_SEARCH_TYPES = ["web", "image", "video", "news", "discover", "googleNews", "webMultimodal"];
export const GSC_SCOPES = ["overall", "generativeAi"];
export const GSC_PERIODS = { "7d": 7, "28d": 28, "90d": 90, "12m": 365, "16m": 486 };
export const GSC_QUERY_PERIODS = ["24h", ...Object.keys(GSC_PERIODS)];
const HOUR_MS = 3_600_000;
export const GSC_MAX_ROWS = 5000;
export const GSC_MAX_INSPECT = 25;
export const GSC_LIMITS = { queryHour: 300, inspectDay: 500, opportunitiesDay: 40 };
const REPORTING_LAG_DAYS = 2;

/** @param {number} offset @param {number} now */
const day = (offset, now) => new Date(now - offset * 86400000).toISOString().slice(0, 10);

/** @param {{ period?: string, startDate?: string, endDate?: string }} [input] @param {number} [now]
 * @returns {{ error: `${string}.`, startDate?: undefined, endDate?: undefined } | { error?: undefined, startDate: string, endDate: string }} */
export function gscDateRange({ period, startDate, endDate } = {}, now = Date.now()) {
  const iso = /^\d{4}-\d{2}-\d{2}$/;
  if (startDate || endDate) {
    if (!iso.test(String(startDate || "")) || !iso.test(String(endDate || ""))) {
      return { error: "Pass both startDate and endDate as YYYY-MM-DD." };
    }
    if (
      /** @type {string} matched YYYY-MM-DD above */ (startDate) >
      /** @type {string} matched YYYY-MM-DD above */ (endDate)
    )
      return { error: "startDate must be on or before endDate." };
    return {
      startDate: /** @type {string} matched YYYY-MM-DD above */ (startDate),
      endDate: /** @type {string} matched YYYY-MM-DD above */ (endDate)
    };
  }
  const days = /** @type {Record<string, number | undefined>} */ (GSC_PERIODS)[period || "28d"];
  if (!days) return { error: `period must be one of ${Object.keys(GSC_PERIODS).join(", ")}.` };
  return { startDate: day(REPORTING_LAG_DAYS + days - 1, now), endDate: day(REPORTING_LAG_DAYS, now) };
}

/** @param {{ siteUrl: string, permissionLevel?: string }[]} sites @param {unknown} site @returns {string} */
export function resolveGscSite(sites, site) {
  const wanted = String(site || "").trim();
  if (!wanted) return sites.length === 1 ? sites[0].siteUrl : "";
  const exact = sites.find((entry) => entry.siteUrl === wanted);
  if (exact) return exact.siteUrl;
  let host = wanted.replace(/^sc-domain:/, "");
  try {
    host = new URL(/^[a-z]+:\/\//i.test(host) ? host : `https://${host}`).hostname;
  } catch {
    return "";
  }
  return pickSearchConsoleSite(sites, host);
}

export const GSC_FILTER_DIMENSIONS = [
  "query",
  "page",
  "country",
  "device",
  "searchAppearance",
  "brandedClassification"
];
export const GSC_FILTER_LIST_DIMENSIONS = ["country", "device"];
export const GSC_BRANDED_VALUES = ["BRANDED", "NON_BRANDED"];

const FilterSchema = z.object({
  dimension: z.enum(GSC_FILTER_DIMENSIONS),
  operator: z.enum(["contains", "equals", "notContains", "notEquals", "includingRegex", "excludingRegex"]).optional(),
  expression: z.string().min(1).max(4096)
});

const FilterListSchema = z.object({
  dimension: z.enum(GSC_FILTER_LIST_DIMENSIONS),
  expressions: z.array(z.string().min(1).max(64)).min(1).max(100)
});

/** @param {{ filters?: { dimension: string, operator?: string, expression: string }[], filterLists?: { dimension: string, expressions: string[] }[] }} [input] */
export function gscFilterError({ filters = [], filterLists = [] } = {}) {
  const branded = filters.filter((filter) => filter.dimension === "brandedClassification");
  for (const filter of branded) {
    if ((filter.operator || "equals") !== "equals") return "brandedClassification only takes operator equals.";
    if (!GSC_BRANDED_VALUES.includes(filter.expression)) {
      return "brandedClassification expression must be BRANDED or NON_BRANDED.";
    }
  }
  if (branded.length && filters.some((filter) => filter.dimension === "query")) {
    return "Google can't combine a brandedClassification filter with a query filter. Drop one of them.";
  }
  /** @type {Set<string>} */
  const listed = new Set();
  for (const list of filterLists) {
    if (listed.has(list.dimension)) return `Pass ${list.dimension} once in filterLists.`;
    listed.add(list.dimension);
    if (filters.some((filter) => filter.dimension === list.dimension)) {
      return `${list.dimension} can't be in both filters and filterLists.`;
    }
  }
  return "";
}

/** @param {{ filters?: { dimension: string, operator?: string, expression: string }[], filterLists?: { dimension: string, expressions: string[] }[] }} [input] */
export function gscFilterGroups({ filters = [], filterLists = [] } = {}) {
  if (!filters.length && !filterLists.length) return {};
  /** @type {{ filters?: { dimension: string, operator?: string, expression: string }[], filterLists?: { dimension: string, expressions: string[] }[] }} */
  const group = {};
  if (filters.length) {
    group.filters = filters.map((filter) => ({
      dimension: filter.dimension,
      operator: filter.operator || (filter.dimension === "brandedClassification" ? "equals" : "contains"),
      expression: filter.expression
    }));
  }
  if (filterLists.length) {
    group.filterLists = filterLists.map((list) => ({
      dimension: list.dimension,
      expressions: [
        ...new Set(
          list.expressions.map((value) => (list.dimension === "country" ? value.toLowerCase() : value.toUpperCase()))
        )
      ]
    }));
  }
  return { dimensionFilterGroups: [group] };
}

export const GscQueryShape = {
  site: z.string().max(300).optional(),
  period: z.enum(GSC_QUERY_PERIODS).optional(),
  startDate: z.string().max(10).optional(),
  endDate: z.string().max(10).optional(),
  dimensions: z.array(z.enum(GSC_DIMENSIONS)).max(4).optional(),
  filters: z.array(FilterSchema).max(10).optional(),
  filterLists: z.array(FilterListSchema).max(GSC_FILTER_LIST_DIMENSIONS.length).optional(),
  searchType: z.enum(GSC_SEARCH_TYPES).optional(),
  scope: z.enum(GSC_SCOPES).optional(),
  limit: z.number().int().min(1).max(GSC_MAX_ROWS).optional(),
  offset: z.number().int().min(0).max(100000).optional()
};
const GscQueryBody = body(GscQueryShape);
const GscInspectBody = body({
  site: z.string().max(300).optional(),
  urls: z.array(z.string().max(2048)).min(1).max(GSC_MAX_INSPECT)
});

/** @param {string} kind @param {string} ownerEmail @param {number} limit @param {{ key: string, resetAt: Date }} window */
function quota(kind, ownerEmail, limit, window) {
  return {
    bucket: `gsc:${kind}:${window.key}:${ownerEmail}`,
    limit,
    windowStart: window.key,
    resetAt: window.resetAt,
    error: `You have reached this ${kind === "query" ? "hour" : "day"}'s Search Console ${kind} limit (${limit}). Try again after ${window.resetAt.toISOString()}.`
  };
}

/** @param {Env} env @param {string} ownerEmail @param {"query" | "inspect" | "opportunities"} kind @param {number} [count] */
async function spend(env, ownerEmail, kind, count = 1) {
  const now = new Date();
  const checks = {
    query: () => quota("query", ownerEmail, GSC_LIMITS.queryHour, hourWindow(now)),
    inspect: () => quota("inspect", ownerEmail, GSC_LIMITS.inspectDay, dayWindow(now)),
    opportunities: () => quota("opportunities", ownerEmail, GSC_LIMITS.opportunitiesDay, dayWindow(now))
  };
  for (let index = 0; index < count; index += 1) {
    const result = await checkQuotaSet(env, [checks[kind]()]);
    if (!result.ok) return jsonNoStore({ error: result.error, code: "RATE_LIMITED", reset_at: result.resetAt }, 429);
  }
  return null;
}

/** @param {Request} request @param {Env} env @param {{ ownerEmail: string, accessMode?: string }} access */
async function searchConsoleAccess(request, env, access) {
  const origin = new URL(request.url).origin;
  if (!(await paidDataCovers(env, access.ownerEmail, access))) {
    return {
      response: jsonNoStore(
        { error: DATA_CONNECTION_MESSAGE, code: "PLAN_REQUIRED", upgrade_url: `${origin}/pricing` },
        402
      )
    };
  }
  if (!googleConfigured(env)) {
    return {
      response: jsonNoStore(
        { error: "Search Console connections are not switched on yet.", code: "GOOGLE_NOT_CONFIGURED" },
        503
      )
    };
  }
  const connection = await loadGoogleConnection(env, access.ownerEmail);
  const connectUrl = `${origin}/beta/sites`;
  if (!connection || !grantedScopes(connection.scopes).searchConsole) {
    return {
      response: jsonNoStore(
        {
          error: `Connect Search Console first: open ${connectUrl}, choose Connect Google, then try again. It takes about 30 seconds and is read-only.`,
          code: "GOOGLE_NOT_CONNECTED",
          connect_url: connectUrl
        },
        409
      )
    };
  }
  try {
    return { access, connection, connectUrl, accessToken: await accessTokenFor(env, connection) };
  } catch (error) {
    const reconnect = error instanceof GoogleApiError && error.code === "needs_reconnect";
    return {
      response: jsonNoStore(
        reconnect
          ? { error: error.message, code: "GOOGLE_RECONNECT", connect_url: connectUrl }
          : { error: "Google did not answer. Try again in a minute.", code: "GOOGLE_UNAVAILABLE" },
        reconnect ? 409 : 502
      )
    };
  }
}

/** @param {unknown} error */
function googleFailure(error) {
  const status = error instanceof GoogleApiError ? Number(error.status || 0) : 0;
  const message = error instanceof GoogleApiError && error.message ? error.message : "Google did not answer.";
  return jsonNoStore(
    { error: `Search Console said: ${message}`, code: status === 403 ? "GOOGLE_FORBIDDEN" : "GOOGLE_ERROR" },
    status === 400 || status === 403 || status === 404 ? 400 : 502
  );
}

/** @param {Request} request @param {Env} env @param {{ accessToken: string, connectUrl: string }} gate @param {string | undefined} site */
async function withSite(request, env, gate, site) {
  let sites;
  try {
    sites = await listSearchConsoleSites(gate.accessToken);
  } catch (error) {
    return { response: googleFailure(error) };
  }
  const siteUrl = resolveGscSite(sites, site);
  if (!siteUrl) {
    return {
      sites,
      response: jsonNoStore(
        {
          error: site
            ? `No Search Console property in your connected Google account covers ${site}. Call gsc_list_properties for the list.`
            : "Pass site: a property from gsc_list_properties, or the site's domain.",
          code: "SITE_NOT_FOUND",
          properties: sites.map((entry) => entry.siteUrl),
          connect_url: gate.connectUrl
        },
        404
      )
    };
  }
  return { sites, siteUrl };
}

export const apiGscProperties = withApiAccess(async function apiGscProperties(request, env, access) {
  const gate = await searchConsoleAccess(request, env, access);
  if (gate.response) return gate.response;
  try {
    const sites = await listSearchConsoleSites(gate.accessToken);
    return jsonNoStore({
      ok: true,
      google_email: gate.connection.google_email || "",
      properties: sites.map((site) => {
        const platform = platformProperty(site.siteUrl);
        return {
          siteUrl: site.siteUrl,
          permissionLevel: site.permissionLevel,
          kind: platform ? "platform" : "website",
          ...(platform ? { platform: platform.platform, handle: platform.handle } : {})
        };
      }),
      ...(sites.length ? {} : { connect_url: gate.connectUrl })
    });
  } catch (error) {
    return googleFailure(error);
  }
});

export const apiGscQuery = withApiAccess(async function apiGscQuery(request, env, access) {
  const parsed = await parseJsonBody(request, GscQueryBody);
  if (parsed.error) return jsonNoStore(parsed.error, 400);
  const input = parsed.data;
  const hourly = input.period === "24h" && !input.startDate && !input.endDate;
  const range = hourly
    ? { startDate: pacificDate(Date.now(), 1), endDate: pacificDate(Date.now()) }
    : gscDateRange(input.period === "24h" ? { ...input, period: undefined } : input);
  if (range.error) return jsonNoStore({ error: range.error }, 400);
  const generativeAi = input.scope === "generativeAi";
  if (generativeAi) {
    const scopeError = generativeAiScopeError(input, range);
    if (scopeError) return jsonNoStore({ error: scopeError.error, field: scopeError.field }, 400);
    if (range.startDate < GENERATIVE_AI_FIRST_DAY) range.startDate = GENERATIVE_AI_FIRST_DAY;
  }
  const filterError = gscFilterError(input);
  if (filterError) return jsonNoStore({ error: filterError, field: "filters" }, 400);
  const gate = await searchConsoleAccess(request, env, access);
  if (gate.response) return gate.response;
  const site = await withSite(request, env, gate, input.site);
  if (site.response) return site.response;
  const limited = await spend(env, gate.access.ownerEmail, "query");
  if (limited) return limited;
  const asked = input.dimensions?.length ? input.dimensions : [generativeAi ? "date" : "query"];
  const dimensions = hourly ? ["hour", ...asked] : asked;
  const limit = input.limit || 500;
  try {
    const fetched = await querySearchAnalytics(gate.accessToken, site.siteUrl, {
      startDate: range.startDate,
      endDate: range.endDate,
      dimensions,
      type: input.searchType || "web",
      rowLimit: limit,
      startRow: input.offset || 0,
      dataState: hourly ? "hourly_all" : "all",
      ...(generativeAi ? { scope: "GENERATIVE_AI" } : {}),
      ...gscFilterGroups(input)
    });
    const hours = hourly ? lastDayOfHours(fetched) : null;
    const rows = hours ? hours.rows : fetched;
    return jsonNoStore({
      ok: true,
      siteUrl: site.siteUrl,
      ...(hours
        ? {
            period: "24h",
            updatedThrough: hours.updatedThrough,
            note: "Hourly data from Google: the newest hours are still filling in."
          }
        : {}),
      startDate: range.startDate,
      endDate: range.endDate,
      ...(generativeAi
        ? {
            scope: "generativeAi",
            scopeNote:
              "Generative AI features only (AI Overviews and AI Mode together). Google gives no position or query text for them, and the data starts on 18 May 2026."
          }
        : {}),
      dimensions,
      rows: rows.map(
        (
          /** @type {{ keys?: unknown[], clicks?: unknown, impressions?: unknown, ctr?: unknown, position?: unknown }} */ row
        ) => ({
          keys: Object.fromEntries(dimensions.map((name, index) => [name, row.keys?.[index] ?? ""])),
          clicks: Number(row.clicks || 0),
          impressions: Number(row.impressions || 0),
          ctr: Math.round(Number(row.ctr || 0) * 10000) / 10000,
          ...(generativeAi ? {} : { position: Math.round(Number(row.position || 0) * 10) / 10 })
        })
      ),
      ...(fetched.length === limit
        ? { next_offset: (input.offset || 0) + limit, note: "More rows exist: call again with this offset." }
        : {})
    });
  } catch (error) {
    return googleFailure(error);
  }
});

/** @param {{ dimensions?: string[], filters?: Array<{ dimension: string }>, searchType?: string }} input a query
 * @param {{ endDate: string }} range its dates
 * @returns {{ error: string, field: string } | null} why Google's generative AI scope can't answer it: it has no query
 *   text, covers only web, webMultimodal and discover, and starts on 18 May 2026
 */
export function generativeAiScopeError(input, range) {
  if (input.dimensions?.includes("query") || input.filters?.some((filter) => filter.dimension === "query"))
    return {
      error: "The generative AI scope has no query text. Use page, date, country or device instead.",
      field: "dimensions"
    };
  if (input.searchType && !GENERATIVE_AI_SEARCH_TYPES.includes(input.searchType))
    return {
      error: `The generative AI scope covers only ${GENERATIVE_AI_SEARCH_TYPES.join(", ")} search.`,
      field: "searchType"
    };
  if (range.endDate < GENERATIVE_AI_FIRST_DAY)
    return { error: "Generative AI data starts on 18 May 2026.", field: "endDate" };
  return null;
}

/** @template {{ keys?: unknown[] }} R @param {R[]} rows */
export function lastDayOfHours(rows) {
  const at = (/** @type {R} */ row) => Date.parse(String(row?.keys?.[0] || ""));
  const latest = Math.max(...rows.map(at).filter(Number.isFinite));
  if (!Number.isFinite(latest)) return { rows: [], updatedThrough: null };
  return {
    rows: rows.filter((row) => at(row) > latest - 24 * HOUR_MS),
    updatedThrough: rows.find((row) => at(row) === latest)?.keys?.[0] || null
  };
}

export const apiGscInspect = withApiAccess(async function apiGscInspect(request, env, access) {
  const parsed = await parseJsonBody(request, GscInspectBody);
  if (parsed.error) return jsonNoStore(parsed.error, 400);
  const urls = [...new Set(parsed.data.urls.map((url) => url.trim()).filter((url) => /^https?:\/\//i.test(url)))];
  if (!urls.length) return jsonNoStore({ error: "Pass full URLs, like https://example.com/page." }, 400);
  const gate = await searchConsoleAccess(request, env, access);
  if (gate.response) return gate.response;
  const site = await withSite(request, env, gate, parsed.data.site || urls[0]);
  if (site.response) return site.response;
  const limited = await spend(env, gate.access.ownerEmail, "inspect", urls.length);
  if (limited) return limited;
  const results = await runBounded(urls, 5, async (url) => {
    try {
      const result = await inspectUrl(gate.accessToken, site.siteUrl, url);
      if (!result) return { url, error: "Search Console returned no result for this URL." };
      const index = result.indexStatusResult || {};
      const verdict = classifyInspection(url, result);
      return {
        url,
        indexed: verdict.indexed,
        problems: verdict.problems,
        verdict: index.verdict || "",
        coverageState: index.coverageState || "",
        robotsTxtState: index.robotsTxtState || "",
        indexingState: index.indexingState || "",
        pageFetchState: index.pageFetchState || "",
        userCanonical: index.userCanonical || "",
        googleCanonical: index.googleCanonical || "",
        lastCrawlTime: index.lastCrawlTime || "",
        sitemaps: index.sitemap || [],
        referringUrls: (index.referringUrls || []).slice(0, 5),
        richResults: (result.richResultsResult?.detectedItems || []).map(
          (/** @type {{ richResultType?: string, items?: { issues?: { issueMessage?: string }[] }[] }} */ item) => ({
            type: item.richResultType,
            issues: (item.items || []).flatMap((entry) => (entry.issues || []).map((issue) => issue.issueMessage))
          })
        ),
        mobileUsability: result.mobileUsabilityResult?.verdict || ""
      };
    } catch (error) {
      return { url, error: error instanceof GoogleApiError ? error.message : "Google did not answer." };
    }
  });
  return jsonNoStore({
    ok: true,
    siteUrl: site.siteUrl,
    inspected: results.length,
    notIndexed: results.filter((entry) => entry.indexed === false).map((entry) => entry.url),
    results
  });
});

export const apiGscSitemaps = withApiAccess(async function apiGscSitemaps(request, env, access) {
  const gate = await searchConsoleAccess(request, env, access);
  if (gate.response) return gate.response;
  const site = await withSite(request, env, gate, new URL(request.url).searchParams.get("site") || "");
  if (site.response) return site.response;
  try {
    const sitemaps = await listSitemaps(gate.accessToken, site.siteUrl);
    return jsonNoStore({
      ok: true,
      siteUrl: site.siteUrl,
      sitemaps: sitemaps.map((entry) => ({
        path: entry.path,
        lastSubmitted: entry.lastSubmitted || "",
        lastDownloaded: entry.lastDownloaded || "",
        isPending: Boolean(entry.isPending),
        warnings: Number(entry.warnings || 0),
        errors: Number(entry.errors || 0),
        contents: (entry.contents || []).map(
          (/** @type {{ type?: string, submitted?: unknown, indexed?: unknown }} */ content) => ({
            type: content.type,
            submitted: Number(content.submitted || 0),
            indexed: content.indexed == null ? null : Number(content.indexed)
          })
        )
      }))
    });
  } catch (error) {
    return googleFailure(error);
  }
});

const SitemapSubmitBody = body({ site: z.string().max(300).optional(), sitemap: z.string().min(8).max(2048) });

export const apiGscSubmitSitemap = withApiAccess(async function apiGscSubmitSitemap(request, env, access) {
  const parsed = await parseJsonBody(request, SitemapSubmitBody);
  if (parsed.error) return jsonNoStore(parsed.error, 400);
  const gate = await searchConsoleAccess(request, env, access);
  if (gate.response) return gate.response;
  if (!grantedScopes(gate.connection.scopes).sitemaps) {
    return jsonNoStore(
      {
        error: sitemapScopeReady(env)
          ? `Submitting sitemaps needs one more Google permission: open ${gate.connectUrl} and choose Allow sitemap submits.`
          : "Submitting sitemaps to Google isn't switched on yet. Submit it in Search Console, or use bing_submit_sitemap for Bing.",
        code: "GOOGLE_SITEMAP_SCOPE",
        connect_url: gate.connectUrl
      },
      409
    );
  }
  const site = await withSite(request, env, gate, parsed.data.site || "");
  if (site.response) return site.response;
  const sitemap = parsed.data.sitemap.trim();
  const host = site.siteUrl.startsWith("sc-domain:")
    ? site.siteUrl.slice("sc-domain:".length)
    : new URL(site.siteUrl).hostname.replace(/^www\./, "");
  const sitemapHost = (URL.parse(sitemap)?.hostname || "").replace(/^www\./, "");
  if (!/^https?:\/\//i.test(sitemap) || !(sitemapHost === host || sitemapHost.endsWith(`.${host}`)))
    return jsonNoStore({ error: `The sitemap must be on ${site.siteUrl}.`, code: "BAD_REQUEST" }, 400);
  try {
    await submitSitemap(gate.accessToken, site.siteUrl, sitemap);
    return jsonNoStore({ ok: true, siteUrl: site.siteUrl, submitted: sitemap });
  } catch (error) {
    return googleFailure(error);
  }
});

export const apiGscOpportunities = withApiAccess(async function apiGscOpportunities(request, env, access) {
  const gate = await searchConsoleAccess(request, env, access);
  if (gate.response) return gate.response;
  const site = await withSite(request, env, gate, new URL(request.url).searchParams.get("site") || "");
  if (site.response) return site.response;
  const limited = await spend(env, gate.access.ownerEmail, "opportunities");
  if (limited) return limited;
  const host = site.siteUrl.startsWith("sc-domain:")
    ? site.siteUrl.slice("sc-domain:".length)
    : new URL(site.siteUrl).hostname;
  const data = await searchDataForAudit(env, {
    owner_email: gate.access.ownerEmail,
    access_mode: gate.access.accessMode,
    target_url: `https://${host}/`,
    gsc_site_url: site.siteUrl
  });
  return jsonNoStore({
    ok: true,
    siteUrl: site.siteUrl,
    property_used: data.searchOpportunities ? site.siteUrl : null,
    opportunities: data.searchOpportunities,
    performance: data.searchPerformance,
    warnings: data.warnings,
    next_steps:
      "Map each URL to its file in the codebase, then: rewrite <title> and meta for goldenPages first (pages scored against this site's own click-through curve, already checked for indexing and canonicals; lead with each page's top queries) and then ctrLeaks, expand and interlink strikingDistance pages, answer breakouts and fanOut queries on the ranking page, merge or retarget cannibalization pairs (keep the page in each pair's keep field, which AI answers already cite, and retitle rather than merge when aiAdvice is retitle), and fix the blockers listed under index.notIndexed and sitemaps."
  });
});

const INTENTS = {
  comparison: {
    pattern: COMPARISON_QUERY,
    analyse: comparisonQueries,
    next_steps:
      "For action=update, add a side-by-side table, pricing, honest pros and cons, who each option suits and how to switch to the ranking page. For action=create, build a dedicated page at suggestedPath: your product vs the competitor, the competitor's alternatives, or competitor A vs B with you included. Find the ranking page's file in the codebase first."
  },
  question: {
    pattern: QUESTION_QUERY,
    analyse: questionQueries,
    next_steps:
      "Group by url, open each page's file in the codebase, and add each relevant heading as an H2 or FAQ entry with a direct 40 to 60 word answer underneath, then FAQPage JSON-LD for those entries. Skip questions the page shouldn't answer."
  }
};

export const apiGscIntent = withApiAccess(async function apiGscIntent(request, env, access) {
  const params = new URL(request.url).searchParams;
  const intent = /** @type {Record<string, (typeof INTENTS)[keyof typeof INTENTS] | undefined>} */ (INTENTS)[
    params.get("kind") || ""
  ];
  if (!intent) return jsonNoStore({ error: "Pass kind=comparison or kind=question." }, 400);
  const range = gscDateRange({ period: params.get("period") || "28d" });
  if (range.error) return jsonNoStore({ error: range.error }, 400);
  const gate = await searchConsoleAccess(request, env, access);
  if (gate.response) return gate.response;
  const site = await withSite(request, env, gate, params.get("site") || "");
  if (site.response) return site.response;
  const limited = await spend(env, gate.access.ownerEmail, "query");
  if (limited) return limited;
  const host = site.siteUrl.startsWith("sc-domain:")
    ? site.siteUrl.slice("sc-domain:".length)
    : new URL(site.siteUrl).hostname;
  try {
    const rows = await querySearchAnalytics(gate.accessToken, site.siteUrl, {
      startDate: range.startDate,
      endDate: range.endDate,
      dimensions: ["query", "page"],
      type: "web",
      rowLimit: GSC_MAX_ROWS,
      dataState: "all",
      dimensionFilterGroups: [
        {
          filters: [{ dimension: "query", operator: "includingRegex", expression: `(?i)${intent.pattern.source}` }]
        }
      ]
    });
    const root = host.replace(/^www\./, "");
    const pageHosts = new Set(
      rows
        .map((row) => (URL.parse(String(row.keys?.[1] || ""))?.hostname || "").replace(/^www\./, ""))
        .filter((pageHost) => pageHost === root || pageHost.endsWith(`.${root}`))
    );
    const merged = [...pageHosts].flatMap((pageHost) => queryPageRows(rows, pageHost));
    return jsonNoStore({
      ok: true,
      siteUrl: site.siteUrl,
      startDate: range.startDate,
      endDate: range.endDate,
      matched: rows.length,
      results: intent.analyse(merged, { brand: brandToken(host) }),
      next_steps: intent.next_steps
    });
  } catch (error) {
    return googleFailure(error);
  }
});
