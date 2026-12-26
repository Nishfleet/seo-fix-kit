import { siteMarket } from "../lib/site-market.js";
import { KEYWORD_MARKETS } from "../../shared/keyword-volume.js";
import { markTrackedRows, trackedKeywordSet } from "../../shared/keyword-table.js";
import { saveBrokenProspects } from "../lib/broken-backlinks.js";
import { registrableDomain } from "../../shared/link-graph.js";
import {
  BACKLINK_REPORTS,
  BULK_MAX_TARGETS,
  GAP_MAX_COMPETITORS,
  INTERSECT_MAX_RIVALS,
  KEYWORD_MODES,
  METRICS_MAX_KEYWORDS,
  SEED_MODES,
  keywordGap
} from "../../shared/research-data.js";
import { discoveredCompetitors, latestByKeyword } from "../../shared/serp-insights.js";
import { adCopyHistory, adLibraryLinks, adRivals } from "../../shared/competitor-ads.js";
import { CHATGPT_ADS_KEYWORDS } from "../../shared/ad-libraries.js";
import { libraryAds, metaAdsOn, tiktokAdsOn } from "../lib/ad-libraries.js";
import { publicUrlStatus } from "../../shared/url-safety.js";
import { apiAccessResponse, apiAccessStatus, betaAccessResponse, betaAccessStatus } from "../lib/auth.js";
import { json, jsonNoStore } from "../lib/http.js";
import {
  ResearchError,
  engineKeywords,
  globalVolumes,
  backlinkDepth,
  backlinkReport,
  bulkDomains,
  contentExplorer,
  chatgptAdSightings,
  competitorAds,
  competitorDomains,
  keywordGapResearch,
  keywordLibrary,
  keywordMetrics,
  keywordResearch,
  researchOn,
  serpResults
} from "../lib/paid-research.js";
import { savedRankKeywords } from "../lib/rank-keywords.js";
import { trafficEstimate } from "../lib/traffic-estimate.js";
import { APP_MODES, ENGINE_MODES, appIdFrom } from "../../shared/engine-keywords.js";
import { TRAFFIC_COMPARE_MAX, measuredTraffic } from "../../shared/traffic-estimate.js";
import { readSerpSnapshots } from "../lib/serp-snapshots.js";
import { readOwnedReport } from "../lib/report-store.js";
import { apiAuditIdFromPath, resolveApiAuditReport, teaserLock } from "./developer-api.js";

/** @typedef {import("../lib/paid-research.js").ResearchWho} ResearchWho */
/** @typedef {import("../lib/paid-research.js").ResearchOptions & { privateAddressResolver?: (hostname: string) => Promise<boolean> }} RunOptions */
/** @typedef {{ url?: string, backlinks?: { links?: { source?: string }[] }, searchPerformance?: unknown } | null | undefined} ResearchReport The parts of the audit report a lookup reads */
/** @typedef {{ mode?: string, seed?: string, target?: string, app?: string, compare?: string | string[], competitors?: string | string[], country?: string, source?: string, competitor?: string, chatgpt?: boolean, keywords?: string | string[], global?: boolean | string, keyword?: string, report?: string, targets?: string | string[], rivals?: string | string[] } | null | undefined} ResearchBody A research request body */
/** @typedef {(env: Env, who: ResearchWho, report: ResearchReport, input: ResearchBody, options: RunOptions) => Promise<Response>} ResearchRun */

/** @param {unknown} value */
function domainFrom(value) {
  const text = String(value || "").trim();
  if (!text) return "";
  const status = publicUrlStatus(/^https?:\/\//i.test(text) ? text : `https://${text}/`);
  return status.ok ? registrableDomain(status.url) : "";
}

/** @param {unknown} value */
const cleanSeed = (value) =>
  String(value || "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 80);

/** @param {unknown} error */
function failure(error) {
  if (error instanceof ResearchError) return jsonNoStore({ error: error.message }, error.status);
  console.error("Research call failed", error);
  return jsonNoStore({ error: "The data provider didn't answer. Try again in a minute." }, 502);
}

/** @param {Env} env @param {ResearchWho} who @param {string} own @param {Record<string, unknown>} research */
async function withTracked(env, who, own, research) {
  const lists = ["keywords", "gap"].filter((key) => Array.isArray(research?.[key]));
  if (!own || !lists.length) return research;
  const saved = await savedRankKeywords(env, who.ownerEmail, own).catch(() => []);
  const tracked = trackedKeywordSet(saved);
  const out = { ...research };
  for (const key of lists) out[key] = markTrackedRows(/** @type {unknown[]} */ (research[key]), tracked);
  return out;
}

/** @type {ResearchRun} */
async function runKeywords(env, who, report, input, options) {
  const own = registrableDomain(report?.url || "");
  const mode = /** @type {string} */ (
    KEYWORD_MODES.includes(/** @type {string} */ (input?.mode)) ? input?.mode : "ranked"
  );
  const market = await marketOf(env, who, own, input);
  try {
    if (mode === "library") {
      const seed = cleanSeed(input?.seed);
      if (seed.length < 2) return jsonNoStore({ error: "Enter at least 2 letters to search the library." }, 400);
      const research = await keywordLibrary(env, who, { seed, market }, options);
      return jsonNoStore({ ok: true, research: await withTracked(env, who, own, research) });
    }
    if (mode === "content") {
      const seed = cleanSeed(input?.seed);
      if (seed.length < 2) return jsonNoStore({ error: "Enter a topic, like standing desks." }, 400);
      const linkingDomains = /** @type {string[]} */ (
        (report?.backlinks?.links || []).map((link) => link?.source).filter(Boolean)
      );
      return jsonNoStore({
        ok: true,
        research: await contentExplorer(env, who, { seed, own, linkingDomains }, options)
      });
    }
    if (ENGINE_MODES.includes(mode)) {
      if (APP_MODES.includes(mode)) {
        const appId = appIdFrom(mode, input?.app || input?.target || input?.seed);
        if (!appId)
          return jsonNoStore(
            {
              error:
                mode === "app_store"
                  ? "Enter the app's App Store link or its number, like 835599320."
                  : "Enter the app's Google Play link or its id, like com.example.app."
            },
            400
          );
        return jsonNoStore({
          ok: true,
          research: await engineKeywords(env, who, { mode, query: appId, market }, options)
        });
      }
      const seed = cleanSeed(input?.seed);
      if (!seed) return jsonNoStore({ error: "Enter a seed keyword." }, 400);
      return jsonNoStore({
        ok: true,
        research: await engineKeywords(env, who, { mode, query: seed, market }, options)
      });
    }
    if (SEED_MODES.includes(mode)) {
      const seed = cleanSeed(input?.seed);
      if (!seed) return jsonNoStore({ error: "Enter a seed keyword." }, 400);
      const research = await keywordResearch(env, who, { mode, seed, market }, options);
      return jsonNoStore({ ok: true, research: await withTracked(env, who, own, research) });
    }
    const target = input?.target ? domainFrom(input.target) : own;
    if (!target) return jsonNoStore({ error: "Enter a domain, like rival.com." }, 400);
    if (mode === "traffic") {
      const measured = measuredTraffic(
        /** @type {Parameters<typeof measuredTraffic>[0]} @description the saved report's search data */ (
          report?.searchPerformance
        )
      );
      const listed = Array.isArray(input?.compare) ? input.compare : String(input?.compare || "").split(/[\s,]+/);
      const compare = [...new Set(listed.map(domainFrom).filter(Boolean))];
      if (compare.length > TRAFFIC_COMPARE_MAX)
        return jsonNoStore({ error: `Compare up to ${TRAFFIC_COMPARE_MAX} domains at a time.` }, 400);
      return jsonNoStore({
        ok: true,
        research: await trafficEstimate(env, who, { target, own, market, measured, compare }, options)
      });
    }
    const research = await keywordResearch(env, who, { mode, target, market }, options);
    if (mode !== "ranked" || target === own || !own)
      return jsonNoStore({ ok: true, research: await withTracked(env, who, own, research) });
    const mine = await keywordResearch(env, who, { mode, target: own, market }, options);
    const withGap = {
      ...research,
      gap: keywordGap(
        /** @type {Parameters<typeof keywordGap>[0]} @description ranked lookups always carry keywords */ (
          "keywords" in mine ? mine.keywords : undefined
        ),
        /** @type {Parameters<typeof keywordGap>[0]} @description ranked lookups always carry keywords */ (
          "keywords" in research ? research.keywords : undefined
        )
      )
    };
    return jsonNoStore({ ok: true, research: await withTracked(env, who, own, withGap) });
  } catch (error) {
    return failure(error);
  }
}

/** @param {Env} env @param {ResearchWho} who @param {string} own @param {ResearchBody} input @returns {Promise<string>} */
async function marketOf(env, who, own, input) {
  const asked = String(input?.country || "").toUpperCase();
  return /** @type {Record<string, unknown>} */ (KEYWORD_MARKETS)[asked]
    ? asked
    : siteMarket(env, who?.ownerEmail, own);
}

/** @type {ResearchRun} */
async function runGap(env, who, report, input, options) {
  const own = registrableDomain(report?.url || "");
  const listed = Array.isArray(input?.competitors) ? input.competitors : String(input?.competitors || "").split(",");
  const competitors = [...new Set(listed.map(domainFrom).filter((domain) => domain && domain !== own))];
  if (!own) return jsonNoStore({ error: "This audit has no site to compare." }, 400);
  if (!competitors.length) return jsonNoStore({ error: "Add at least one competitor domain, like rival.com." }, 400);
  if (competitors.length > GAP_MAX_COMPETITORS)
    return jsonNoStore({ error: `Compare up to ${GAP_MAX_COMPETITORS} competitors at a time.` }, 400);
  try {
    const gap = await keywordGapResearch(
      env,
      who,
      { own, competitors, market: await marketOf(env, who, own, input) },
      options
    );
    return jsonNoStore({ ok: true, gap });
  } catch (error) {
    return failure(error);
  }
}

/** @type {ResearchRun} */
async function runCompetitors(env, who, report, input, options) {
  const own = registrableDomain(report?.url || "");
  if (!own) return jsonNoStore({ error: "This audit has no site to compare." }, 400);
  const stored = await readSerpSnapshots(env, who.ownerEmail, own, { now: options.now ?? Date.now() });
  const latest = latestByKeyword(stored);
  const fromResults = discoveredCompetitors(latest, { domain: own, limit: 12 });
  if (fromResults.length >= 3 || input?.source === "stored" || !researchOn(env))
    return jsonNoStore({
      ok: true,
      competitors: {
        site: own,
        source: "stored-results",
        keywordsChecked: latest.length,
        checkedAt:
          latest.reduce((newest, row) => (String(row.checkedAt) > newest ? String(row.checkedAt) : newest), "") || null,
        domains: fromResults
      }
    });
  try {
    const found = await competitorDomains(
      env,
      who,
      { target: own, market: await marketOf(env, who, own, input) },
      options
    );
    return jsonNoStore({
      ok: true,
      competitors: {
        site: own,
        source: "keyword-overlap",
        ...found,
        domains: found.competitors
      }
    });
  } catch (error) {
    return failure(error);
  }
}

/** @type {ResearchRun} */
async function runCompetitorAds(env, who, report, input, options) {
  const own = registrableDomain(report?.url || "");
  if (!own) return jsonNoStore({ error: "This audit has no site to compare." }, 400);
  const now = options.now ?? Date.now();
  const stored = await readSerpSnapshots(env, who.ownerEmail, own, { now });
  const rivals = adRivals(stored, own).map((rival) => ({ ...rival, links: adLibraryLinks(rival.domain) }));
  const competitor = domainFrom(input?.competitor);
  const base = {
    site: own,
    keywordsChecked: latestByKeyword(stored).length,
    rivals,
    transparencyAvailable: researchOn(env),
    libraries: { meta: metaAdsOn(env), tiktok: tiktokAdsOn(env) }
  };
  if (input?.chatgpt === true) return runChatgptAds(env, who, own, stored, input, options, base);
  if (!competitor) return jsonNoStore({ ok: true, competitorAds: base });
  if (competitor === own) return jsonNoStore({ error: "Enter a competitor's domain, not your own." }, 400);
  /** @type {{ domain: string, links: unknown, serpCopy: unknown, transparency: Awaited<ReturnType<typeof competitorAds>> | null, transparencyNote: string, libraries?: unknown }} */
  const detail = {
    domain: competitor,
    links: adLibraryLinks(competitor),
    serpCopy: adCopyHistory(stored, competitor),
    transparency: null,
    transparencyNote: ""
  };
  if (researchOn(env)) {
    try {
      detail.transparency = await competitorAds(
        env,
        who,
        { target: competitor, market: await marketOf(env, who, own, input) },
        options
      );
    } catch (error) {
      if (!(error instanceof ResearchError)) console.error("Ad library lookup failed", error);
      detail.transparencyNote =
        error instanceof ResearchError && error.status !== 502
          ? error.message
          : "Google's ad library didn't answer. Try again in a minute.";
    }
  } else detail.transparencyNote = "Google's ad library lookups need the data provider to be set up.";
  detail.libraries = await libraryAds(
    env,
    who,
    { domain: competitor, market: await marketOf(env, who, own, input) },
    /** @type {Parameters<typeof libraryAds>[3]} */ (options)
  );
  return jsonNoStore({ ok: true, competitorAds: { ...base, competitor: detail } });
}

/** @param {Env} env @param {ResearchWho} who @param {string} own @param {Awaited<ReturnType<typeof readSerpSnapshots>>} stored
 * @param {ResearchBody} input @param {RunOptions} options @param {Record<string, unknown>} base */
async function runChatgptAds(env, who, own, stored, input, options, base) {
  const asked = (Array.isArray(input?.keywords) ? input.keywords : []).map(cleanSeed).filter(Boolean);
  if (asked.length > CHATGPT_ADS_KEYWORDS)
    return jsonNoStore({ error: `Send up to ${CHATGPT_ADS_KEYWORDS} keywords at a time.` }, 400);
  const tracked = asked.length
    ? asked
    : [
        ...(await savedRankKeywords(env, who.ownerEmail, own).catch(() => [])).map(
          (/** @type {{ keyword: string }} */ row) => row.keyword
        ),
        ...latestByKeyword(stored).map((row) => row.keyword)
      ];
  const keywords = [...new Set(tracked.map(cleanSeed).filter(Boolean))].slice(0, CHATGPT_ADS_KEYWORDS);
  if (!keywords.length) return jsonNoStore({ error: "Track a keyword first, or send keywords to check." }, 400);
  if (!researchOn(env)) return jsonNoStore({ error: "ChatGPT ad checks need the data provider to be set up." }, 503);
  try {
    const chatgpt = await chatgptAdSightings(
      env,
      who,
      { keywords, market: await marketOf(env, who, own, input), own },
      options
    );
    return jsonNoStore({ ok: true, competitorAds: { ...base, chatgpt } });
  } catch (error) {
    return failure(error);
  }
}

/** @type {ResearchRun} */
async function runMetrics(env, who, report, input, options) {
  const own = registrableDomain(report?.url || "");
  const listed = Array.isArray(input?.keywords) ? input.keywords : String(input?.keywords || "").split(",");
  const keywords = [...new Set(listed.map(cleanSeed).filter(Boolean))];
  if (!keywords.length) return jsonNoStore({ error: "Send keywords as a list." }, 400);
  if (keywords.length > METRICS_MAX_KEYWORDS)
    return jsonNoStore({ error: `Send up to ${METRICS_MAX_KEYWORDS} keywords at a time.` }, 400);
  try {
    if (input?.global === true || input?.global === "true")
      return jsonNoStore({ ok: true, metrics: await globalVolumes(env, who, { keywords }, options) });
    const metrics = await keywordMetrics(env, who, { keywords, market: await marketOf(env, who, own, input) }, options);
    return jsonNoStore({ ok: true, metrics });
  } catch (error) {
    return failure(error);
  }
}

/** @type {ResearchRun} */
async function runSerp(env, who, report, input, options) {
  const own = registrableDomain(report?.url || "");
  const keyword = cleanSeed(input?.keyword);
  if (!keyword) return jsonNoStore({ error: "Enter a search term." }, 400);
  try {
    const serp = await serpResults(
      env,
      who,
      { keyword, market: await marketOf(env, who, own, input), domain: own },
      options
    );
    return jsonNoStore({ ok: true, serp });
  } catch (error) {
    return failure(error);
  }
}

/** @type {ResearchRun} */
async function runBacklinks(env, who, report, input, options) {
  const own = registrableDomain(report?.url || "");
  const kind = /** @type {string} */ (
    BACKLINK_REPORTS.includes(/** @type {string} */ (input?.report)) ? input?.report : "summary"
  );
  if (kind === "bulk") {
    const listed = Array.isArray(input?.targets) ? input.targets : String(input?.targets || "").split(/[\s,]+/);
    const targets = [...new Set(listed.map(domainFrom).filter(Boolean))];
    if (!targets.length) return jsonNoStore({ error: "Enter at least one domain, like rival.com." }, 400);
    if (targets.length > BULK_MAX_TARGETS)
      return jsonNoStore({ error: `Compare up to ${BULK_MAX_TARGETS} domains at a time.` }, 400);
    try {
      const market = await marketOf(env, who, own, input);
      return jsonNoStore({ ok: true, links: await bulkDomains(env, who, { targets, market }, options) });
    } catch (error) {
      return failure(error);
    }
  }
  if (kind === "intersect") {
    const listed = Array.isArray(input?.rivals) ? input.rivals : String(input?.rivals || "").split(",");
    const rivals = [...new Set(listed.map(domainFrom).filter((domain) => domain && domain !== own))];
    if (!rivals.length) return jsonNoStore({ error: "Enter at least one rival domain, like rival.com." }, 400);
    if (rivals.length > INTERSECT_MAX_RIVALS)
      return jsonNoStore({ error: `Compare up to ${INTERSECT_MAX_RIVALS} rivals at a time.` }, 400);
    try {
      return jsonNoStore({
        ok: true,
        links: await backlinkReport(env, who, { report: kind, rivals, own }, options)
      });
    } catch (error) {
      return failure(error);
    }
  }
  const target = input?.target ? domainFrom(input.target) : own;
  if (!target) return jsonNoStore({ error: "Enter a domain, like rival.com." }, 400);
  try {
    if (kind === "broken") {
      const links = await backlinkReport(env, who, { report: kind, target }, options);
      if (own && target !== own)
        await saveBrokenProspects(
          env,
          who.ownerEmail,
          own,
          target,
          /** @type {Parameters<typeof saveBrokenProspects>[4]} kind is "broken", so these are broken-link rows */ (
            links
          )
        ).catch((error) =>
          console.error(
            "Saving broken link prospects failed",
            /** @type {Error | undefined} */ (error)?.message || error
          )
        );
      return jsonNoStore({ ok: true, links });
    }
    if (kind !== "summary")
      return jsonNoStore({ ok: true, links: await backlinkReport(env, who, { report: kind, target }, options) });
    return jsonNoStore({ ok: true, backlinks: await backlinkDepth(env, who, { target }, options) });
  } catch (error) {
    return failure(error);
  }
}

/** @param {Request} request @param {Env} env
 * @returns {Promise<{ response: Response, who?: undefined, report?: undefined } | { response?: undefined, who: ResearchWho, report: ResearchReport }>} */
async function ownedReport(request, env) {
  const access = await betaAccessStatus(request, env);
  if (!access.ok) return { response: betaAccessResponse(access) };
  const reportId = decodeURIComponent(new URL(request.url).pathname.match(/^\/api\/reports\/([^/]+)\//)?.[1] || "");
  const owned = await readOwnedReport(env, access, reportId);
  if (!owned) return { response: json({ error: "Report not found." }, 404) };
  const { row, report } = owned;
  return {
    who: {
      ownerEmail: row.owner_email || access.ownerEmail,
      accessMode: access.accessMode,
      scope: { reportId: row.id || reportId }
    },
    report
  };
}

/** @param {Request} request @param {Env} env @param {string} suffix
 * @returns {Promise<{ response: Response, who?: undefined, report?: undefined } | { response?: undefined, who: ResearchWho, report: ResearchReport }>} */
async function apiReport(request, env, suffix) {
  const access = await apiAccessStatus(request, env);
  if (!access.ok) return { response: apiAccessResponse(access) };
  const signedIn =
    /** @type {{ ownerEmail: string, accessMode?: string }} apiAccessStatus answers ok with the key's owner */ (access);
  const resolved = await resolveApiAuditReport(env, signedIn, apiAuditIdFromPath(request.url, "/v1/audits/", suffix));
  if (!resolved.ok)
    return {
      response: jsonNoStore({ ...(resolved.lock ? teaserLock(request) : {}), error: resolved.error }, resolved.status)
    };
  return {
    who: { ownerEmail: signedIn.ownerEmail, accessMode: signedIn.accessMode, scope: { reportId: resolved.report.id } },
    report: resolved.report
  };
}

/** @param {Request} request @param {Env} env */
export async function getResearchStatus(request, env) {
  const loaded = await ownedReport(request, env);
  if (loaded.response) return loaded.response;
  const own = registrableDomain(loaded.report?.url || "");
  return jsonNoStore({
    ok: true,
    available: researchOn(env),
    country: await siteMarket(env, loaded.who?.ownerEmail, own),
    limits: { gapCompetitors: GAP_MAX_COMPETITORS, metricsKeywords: METRICS_MAX_KEYWORDS }
  });
}

/** @param {Request} request @param {Env} env @param {RunOptions} [options] */
export async function postKeywordResearch(request, env, options = {}) {
  const loaded = await ownedReport(request, env);
  if (loaded.response) return loaded.response;
  return runKeywords(env, loaded.who, loaded.report, await request.json().catch(() => ({})), options);
}

/** @param {Request} request @param {Env} env @param {RunOptions} [options] */
export async function postBacklinkDepth(request, env, options = {}) {
  const loaded = await ownedReport(request, env);
  if (loaded.response) return loaded.response;
  return runBacklinks(env, loaded.who, loaded.report, await request.json().catch(() => ({})), options);
}

/** @param {Request} request @param {Env} env @param {RunOptions} [options] */
export async function apiKeywordResearch(request, env, options = {}) {
  const loaded = await apiReport(request, env, "/keyword-research");
  if (loaded.response) return loaded.response;
  return runKeywords(env, loaded.who, loaded.report, await request.json().catch(() => ({})), options);
}

/** @param {Request} request @param {Env} env @param {RunOptions} [options] */
export async function apiBacklinkDepth(request, env, options = {}) {
  const loaded = await apiReport(request, env, "/backlink-depth");
  if (loaded.response) return loaded.response;
  return runBacklinks(env, loaded.who, loaded.report, await request.json().catch(() => ({})), options);
}

/** @param {string} suffix @param {ResearchRun} run */
const apiRunner = (suffix, run) =>
  /** @param {Request} request @param {Env} env @param {RunOptions} [options] */
  async function (request, env, options = {}) {
    const loaded = await apiReport(request, env, suffix);
    if (loaded.response) return loaded.response;
    return run(env, loaded.who, loaded.report, await request.json().catch(() => ({})), options);
  };

/** @param {ResearchRun} run */
const ownedRunner = (run) =>
  /** @param {Request} request @param {Env} env @param {RunOptions} [options] */
  async function (request, env, options = {}) {
    const loaded = await ownedReport(request, env);
    if (loaded.response) return loaded.response;
    return run(env, loaded.who, loaded.report, await request.json().catch(() => ({})), options);
  };

export const postKeywordGap = ownedRunner(runGap);
export const postKeywordMetrics = ownedRunner(runMetrics);
export const postSerpResults = ownedRunner(runSerp);
export const postCompetitorAds = ownedRunner(runCompetitorAds);

export const apiKeywordGap = apiRunner("/keyword-gap", runGap);
export const apiFindCompetitors = apiRunner("/competitors", runCompetitors);
export const apiKeywordMetrics = apiRunner("/keyword-metrics", runMetrics);
export const apiSerpResults = apiRunner("/serp-results", runSerp);
export const apiCompetitorAds = apiRunner("/competitor-ads", runCompetitorAds);
