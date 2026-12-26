import { keywordHistories, positionChange, previousPosition } from "../../shared/rank-history.js";
import { DAILY_DEPTH, RANK_ADDON_DAILY, WEEKLY_DEPTH } from "../../shared/rank-plan.js";
import { latestByKeyword } from "../../shared/serp-insights.js";
import { registrableDomain } from "../../shared/link-graph.js";
import { apiAccessResponse, apiAccessStatus, betaAccessResponse, betaAccessStatus } from "../lib/auth.js";
import { json, jsonNoStore } from "../lib/http.js";
import { dailyRankSettings, rankQueueOn, saveDailyRankSettings } from "../lib/rank-queue.js";
import { rankDevicesFor, rankPlanFor } from "../lib/rank-tracking.js";
import { devicePlan, mobileMarket } from "../../shared/rank-devices.js";
import { readOwnedReport } from "../lib/report-store.js";
import { readSerpSnapshots } from "../lib/serp-snapshots.js";
import { paidPlanKey } from "../lib/spend-budget.js";
import { apiAuditIdFromPath, resolveApiAuditReport, teaserLock } from "./developer-api.js";

/** @typedef {{ keyword: string, gsc?: { position?: unknown } | null }} TrackedKeywordRow */
/** @typedef {{ status?: string, market: string, keywords: TrackedKeywordRow[], queuedKeywords?: TrackedKeywordRow[] | null }} RankTrackingSummary */
/** @typedef {{ url?: string, rankTracking?: RankTrackingSummary | null, rank_tracking?: RankTrackingSummary | null } | null | undefined} RankDepthReport */
/** @typedef {{ ownerEmail: string, accessMode?: string }} RankDepthWho */

const HISTORY_DAYS = 35;

/** @param {RankDepthReport} report */
function tracked(report) {
  const tracking = report?.rankTracking || report?.rank_tracking;
  return tracking?.status === "ready" ? tracking : null;
}

/** @param {{ position?: number, url?: string | null, checkedAt?: string } | undefined} row @param {import("../../shared/rank-history.js").HistoryPoint[]} points @param {string} today */
function mobileRow(row, points, today) {
  if (!row) return null;
  const previous = previousPosition(points, today) ?? previousPosition(points);
  return {
    position: row.position || 0,
    url: row.url || "",
    checkedAt: row.checkedAt || null,
    change: positionChange(row.position, previous)
  };
}

/** @param {Env} env @param {RankDepthWho} who @param {RankDepthReport} report @param {number} [now] */
export async function rankDepthFor(env, { ownerEmail, accessMode }, report, now = Date.now()) {
  const tracking = tracked(report);
  const domain = registrableDomain(report?.url || "");
  const plan = await paidPlanKey(env, ownerEmail, accessMode);
  const limits = await rankPlanFor(env, ownerEmail, plan, now);
  const daily = domain ? await dailyRankSettings(env, ownerEmail, domain) : { enabled: false, keywords: [] };
  const devices = devicePlan(domain ? await rankDevicesFor(env, ownerEmail, domain) : "desktop", limits.daily);
  const dailyDevices = devices.devices === "both" ? ["desktop", "mobile"] : [devices.primary];
  const base = {
    available: rankQueueOn(env),
    plan: {
      keywords: limits.keywords,
      live: limits.live,
      daily: limits.daily,
      dailyKeywords: devices.keywords,
      dailyDevices,
      addonDaily: RANK_ADDON_DAILY,
      weeklyDepth: WEEKLY_DEPTH,
      dailyDepth: DAILY_DEPTH
    },
    daily: { enabled: daily.enabled, keywords: daily.keywords.slice(0, devices.keywords), devices: dailyDevices },
    rows: /** @type {unknown[]} */ ([])
  };
  if (!tracking || !domain) return base;
  const gsc = new Map(
    [...tracking.keywords, ...(tracking.queuedKeywords || [])].map((row) => [
      String(row.keyword).toLowerCase(),
      Number(row.gsc?.position) > 0
        ? Math.round(
            Number(/** @type {{ position?: unknown }} a position above 0 means gsc is set */ (row.gsc).position) * 10
          ) / 10
        : null
    ])
  );
  const keywords = [...tracking.keywords, ...(tracking.queuedKeywords || [])].map((row) => row.keyword);
  const both = devices.devices === "both";
  const [history, mobileHistory] = await Promise.all([
    readSerpSnapshots(env, ownerEmail, domain, { days: HISTORY_DAYS, now, market: tracking.market }),
    both
      ? readSerpSnapshots(env, ownerEmail, domain, { days: HISTORY_DAYS, now, market: mobileMarket(tracking.market) })
      : []
  ]);
  const wanted = new Set(keywords.map((keyword) => keyword.toLowerCase()));
  const mine = history.filter((row) => wanted.has(row.keyword.toLowerCase()));
  const histories = keywordHistories(
    mine.map((row) => ({ keyword: row.keyword, checkedAt: row.checkedAt, position: row.position })),
    keywords
  );
  const today = new Date(now).toISOString().slice(0, 10);
  const latest = new Map(latestByKeyword(mine).map((row) => [row.keyword.toLowerCase(), row]));
  const mobileMine = mobileHistory.filter((row) => wanted.has(row.keyword.toLowerCase()));
  const mobileHistories = keywordHistories(
    mobileMine.map((row) => ({ keyword: row.keyword, checkedAt: row.checkedAt, position: row.position })),
    keywords
  );
  const mobileLatest = new Map(latestByKeyword(mobileMine).map((row) => [row.keyword.toLowerCase(), row]));
  const dailySet = new Set(base.daily.keywords.map((keyword) => String(keyword).toLowerCase()));
  base.rows = keywords.map((keyword) => {
    const key = keyword.toLowerCase();
    const row = latest.get(key);
    const points = histories.get(key) || [];
    const previous = previousPosition(points, today) ?? previousPosition(points);
    return {
      keyword,
      position: row?.position || 0,
      depth: row?.depth || 10,
      url: row?.url || "",
      checkedAt: row?.checkedAt || null,
      change: row ? positionChange(row.position, previous) : null,
      daily: dailySet.has(key),
      ...(dailySet.has(key) ? { dailyDevices } : {}),
      ...(both ? { mobile: mobileRow(mobileLatest.get(key), mobileHistories.get(key) || [], today) } : {}),
      searchConsole: gsc.get(key) ?? null,
      history: points.slice(-14)
    };
  });
  return base;
}

/** @param {Request} request @param {Env} env */
async function ownedReport(request, env) {
  const access = await betaAccessStatus(request, env);
  if (!access.ok) return { response: betaAccessResponse(access) };
  const reportId = decodeURIComponent(new URL(request.url).pathname.match(/^\/api\/reports\/([^/]+)\//)?.[1] || "");
  const owned = await readOwnedReport(env, access, reportId);
  if (!owned) return { response: json({ error: "Report not found." }, 404) };
  const { row, report } = owned;
  return {
    who: { ownerEmail: row.owner_email || access.ownerEmail, accessMode: access.accessMode },
    report
  };
}

/** @param {Request} request @param {Env} env @param {RankDepthWho} who @param {RankDepthReport} report */
async function writeDaily(request, env, who, report) {
  const input = /** @type {{ daily?: unknown } | null} */ (await request.json().catch(() => null));
  if (!input || typeof input.daily !== "boolean") return jsonNoStore({ error: 'Send {"daily": true} or false.' }, 400);
  const tracking = tracked(report);
  const domain = registrableDomain(report?.url || "");
  if (!tracking || !domain)
    return jsonNoStore({ error: "Run an audit with rank tracking first, then turn on daily checks." }, 409);
  const plan = await paidPlanKey(env, who.ownerEmail, who.accessMode);
  const limits = await rankPlanFor(env, who.ownerEmail, plan);
  if (input.daily && (!rankQueueOn(env) || !limits.daily))
    return jsonNoStore(
      {
        error: rankQueueOn(env)
          ? "Daily rank checks come with Pro and Agency Workspace."
          : "Daily rank checks need the Google results provider to be set up."
      },
      402
    );
  await saveDailyRankSettings(env, {
    ownerEmail: who.ownerEmail,
    accessMode: who.accessMode,
    domain,
    market: tracking.market,
    enabled: input.daily,
    keywords: [...tracking.keywords, ...(tracking.queuedKeywords || [])].map((row) => row.keyword)
  });
  return jsonNoStore({ ok: true, rankDepth: await rankDepthFor(env, who, report) });
}

/** @param {Request} request @param {Env} env */
export async function getReportRankDepth(request, env) {
  const loaded = await ownedReport(request, env);
  if (loaded.response) return loaded.response;
  return jsonNoStore({ ok: true, rankDepth: await rankDepthFor(env, loaded.who, loaded.report) });
}

/** @param {Request} request @param {Env} env */
export async function saveReportRankDepth(request, env) {
  const loaded = await ownedReport(request, env);
  if (loaded.response) return loaded.response;
  return writeDaily(request, env, loaded.who, loaded.report);
}

/** @param {Request} request @param {Env} env @param {boolean} allowTeaser */
async function apiResolved(request, env, allowTeaser) {
  const access = await apiAccessStatus(request, env);
  if (!access.ok) return { response: apiAccessResponse(access) };
  const id = apiAuditIdFromPath(request.url, "/v1/audits/", "/rank-depth");
  const resolved = await resolveApiAuditReport(env, access, id, { allowTeaser });
  if (!resolved.ok)
    return {
      response: jsonNoStore({ ...(resolved.lock ? teaserLock(request) : {}), error: resolved.error }, resolved.status)
    };
  return { who: { ownerEmail: access.ownerEmail, accessMode: access.accessMode }, report: resolved.report };
}

/** @param {Request} request @param {Env} env */
export async function apiGetRankDepth(request, env) {
  const loaded = await apiResolved(request, env, false);
  if (loaded.response) return loaded.response;
  return jsonNoStore({ ok: true, rankDepth: await rankDepthFor(env, loaded.who, loaded.report) });
}

/** @param {Request} request @param {Env} env */
export async function apiSaveRankDepth(request, env) {
  const loaded = await apiResolved(request, env, false);
  if (loaded.response) return loaded.response;
  return writeDaily(request, env, loaded.who, loaded.report);
}
