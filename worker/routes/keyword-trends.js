import { siteMarket } from "../lib/site-market.js";
import { buildKeywordTrends, TREND_MAX_KEYWORDS } from "../../shared/keyword-trends.js";
import { registrableDomain } from "../../shared/link-graph.js";
import { reportWithAuditRow } from "../../shared/repair-action-rules.js";
import { apiAccessResponse, apiAccessStatus, betaAccessResponse, betaAccessStatus } from "../lib/auth.js";
import { json, jsonNoStore } from "../lib/http.js";
import { ownerReportRow } from "../lib/report-data.js";
import { parseJson } from "../lib/text.js";
import { apiAuditIdFromPath, resolveApiAuditReport, teaserLock } from "./developer-api.js";

const PROVIDER_RANK = { google_ads: 3, dataforseo: 2, bing: 1 };
const FULL_YEAR = 12;
const CHOICES = 40;
const BATCH = 50;

/** @param {string} rawUrl */
const reportIdFromPath = (rawUrl) =>
  decodeURIComponent(new URL(rawUrl).pathname.match(/^\/api\/reports\/([^/]+)\//)?.[1] || "");

/** @param {string} rawUrl */
function readOptions(rawUrl) {
  const params = new URL(rawUrl).searchParams;
  const years = Number(params.get("years"));
  const keywords = String(params.get("keywords") || "")
    .split(",")
    .map((keyword) => keyword.trim().toLowerCase())
    .filter((keyword) => keyword && keyword.length <= 120)
    .slice(0, TREND_MAX_KEYWORDS);
  return { keywords, years: [2, 5].includes(years) ? years : 0 };
}

/** @param {Env} env
 * @param {string} ownerEmail
 * @param {string} site
 * @param {string} market */
async function siteKeywords(env, ownerEmail, site, market) {
  const { results = [] } = await env.WAITLIST_DB.prepare(
    `SELECT keyword, MIN(position) AS best, COUNT(*) AS checks FROM serp_snapshots
      WHERE owner_email = ? AND site_domain = ? AND market = ? GROUP BY keyword ORDER BY checks DESC, best ASC LIMIT ?`
  )
    .bind(ownerEmail, site, market, CHOICES * 3)
    .all();
  return results.map((row) => String(row.keyword).toLowerCase());
}

/** @param {Map<string, { month: string, volume: number }[]>} byProvider */
function chooseProvider(byProvider) {
  return [...byProvider.entries()].sort(
    ([a, left], [b, right]) =>
      Number(right.length >= FULL_YEAR) - Number(left.length >= FULL_YEAR) ||
      (PROVIDER_RANK[/** @type {keyof typeof PROVIDER_RANK} */ (b)] || 0) -
        (PROVIDER_RANK[/** @type {keyof typeof PROVIDER_RANK} */ (a)] || 0) ||
      right.length - left.length
  )[0];
}

/** @param {Env} env
 * @param {string} market
 * @param {string[]} keywords */
async function storedVolumes(env, market, keywords) {
  const grouped = new Map();
  for (let start = 0; start < keywords.length; start += BATCH) {
    const batch = keywords.slice(start, start + BATCH);
    const { results = [] } = await env.WAITLIST_DB.prepare(
      `SELECT provider, keyword, month, volume FROM keyword_volume_months
        WHERE market = ? AND keyword IN (${batch.map(() => "?").join(",")})`
    )
      .bind(market, ...batch)
      .all();
    for (const row of results) {
      if (!grouped.has(row.keyword)) grouped.set(row.keyword, new Map());
      const byProvider = grouped.get(row.keyword);
      if (!byProvider.has(row.provider)) byProvider.set(row.provider, []);
      byProvider.get(row.provider).push({ month: row.month, volume: Number(row.volume) });
    }
  }
  /** @type {Record<string, { month: string, volume: number }[]>} */
  const volumes = {};
  /** @type {Record<string, string>} */
  const sources = {};
  for (const [keyword, byProvider] of grouped) {
    const [provider, months] = chooseProvider(byProvider);
    volumes[keyword] = months;
    sources[keyword] = provider;
  }
  return { volumes, sources };
}

/** @param {Env} env
 * @param {string} ownerEmail
 * @param {string} site
 * @param {string} market
 * @param {string[]} keywords */
async function monthlyPositions(env, ownerEmail, site, market, keywords) {
  if (!keywords.length) return [];
  const { results = [] } = await env.WAITLIST_DB.prepare(
    `SELECT LOWER(keyword) AS keyword, substr(checked_at, 1, 7) AS month, AVG(position) AS position FROM serp_snapshots
      WHERE owner_email = ? AND site_domain = ? AND market = ? AND position > 0
        AND LOWER(keyword) IN (${keywords.map(() => "?").join(",")})
      GROUP BY LOWER(keyword), month`
  )
    .bind(ownerEmail, site, market, ...keywords)
    .all();
  return /** @type {{ keyword: string, month: string, position: number }[]} */ (results).map((row) => ({
    ...row,
    position: Math.round(Number(row.position) * 10) / 10
  }));
}

/** @param {Env} env
 * @param {string} ownerEmail
 * @param {{ url?: string } | null | undefined} report
 * @param {{ keywords?: string[], years?: number }} [options] */
export async function keywordTrendsFor(env, ownerEmail, report, options = {}, now = Date.now()) {
  const site = registrableDomain(report?.url || "");
  if (!site) return { status: "empty", site: "", market: "", choices: [], keywords: [], months: [], series: [] };
  const market = await siteMarket(env, ownerEmail, site);
  const tracked = [...new Set(await siteKeywords(env, ownerEmail, site, market))];
  const { volumes, sources } = await storedVolumes(env, market, tracked.slice(0, CHOICES * 3));
  const choices = tracked
    .map((keyword) => ({ keyword, months: volumes[keyword]?.length || 0 }))
    .sort((a, b) => b.months - a.months)
    .slice(0, CHOICES)
    .map((row) => row.keyword);
  const picked = (options.keywords?.length ? options.keywords : choices).slice(0, TREND_MAX_KEYWORDS);
  const missing = picked.filter((/** @type {string} */ keyword) => !(keyword in volumes));
  if (missing.length) {
    const more = await storedVolumes(env, market, missing);
    Object.assign(volumes, more.volumes);
    Object.assign(sources, more.sources);
  }
  const positions = await monthlyPositions(env, ownerEmail, site, market, picked);
  const trends = buildKeywordTrends({ keywords: picked, volumes, sources, positions, years: options.years || 0, now });
  return { ...trends, site, market, years: options.years || 0, choices };
}

/** @param {Awaited<ReturnType<typeof keywordTrendsFor>>} trends */
export function keywordTrendsTeaser(trends) {
  return {
    status: trends.status,
    site: trends.site,
    keywords: trends.keywords.length,
    months: trends.months.length
  };
}

/** @param {Request} request
 * @param {Env} env */
export async function getReportKeywordTrends(request, env) {
  const access = await betaAccessStatus(request, env);
  if (!access.ok) return betaAccessResponse(access);
  const reportId = reportIdFromPath(request.url);
  const row = await ownerReportRow(env, reportId, access);
  const parsed = row ? parseJson(row.report_json, null) : null;
  if (!row || !parsed) return json({ error: "Report not found." }, 404);
  const report = reportWithAuditRow(parsed, row, reportId);
  const trends = await keywordTrendsFor(env, row.owner_email || access.ownerEmail, report, readOptions(request.url));
  return jsonNoStore({ ok: true, trends });
}

/** @param {Request} request
 * @param {Env} env */
export async function apiGetKeywordTrends(request, env) {
  const access = await apiAccessStatus(request, env);
  if (!access.ok) return apiAccessResponse(access);
  const id = apiAuditIdFromPath(request.url, "/v1/audits/", "/keyword-trends");
  const resolved = await resolveApiAuditReport(env, access, id, { allowTeaser: true });
  if (!resolved.ok) {
    return jsonNoStore({ ...(resolved.lock ? teaserLock(request) : {}), error: resolved.error }, resolved.status);
  }
  const trends = await keywordTrendsFor(env, access.ownerEmail, resolved.report, readOptions(request.url));
  if (resolved.locked) return jsonNoStore({ ok: true, ...teaserLock(request), trends: keywordTrendsTeaser(trends) });
  return jsonNoStore({ ok: true, trends });
}
