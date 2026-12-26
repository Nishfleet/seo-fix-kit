/** @description The Looker Studio feeds: audits, AI visibility, AI traffic, rankings, local snapshots, business profile and review themes, with cursor paging. */
import { localSnapshotRows } from "../../../shared/local-depth.js";
import { profilePerformanceRow } from "../../../shared/gbp-performance.js";
import { reviewThemeRows } from "../../../shared/review-themes.js";
import { apiAccessResponse, apiAccessStatus } from "../../lib/auth.js";
import { jsonNoStore } from "../../lib/http.js";
import { claimHostFromInput, parseJson } from "../../lib/text.js";
import { aiVisibilityRows } from "../../../shared/ai-visibility-report.js";
import { aiTrafficRows } from "../../lib/ai-traffic.js";
import { aiVisibilityForReport, ownerAiVisibilityHosts } from "../../lib/ai-visibility-report.js";
import { placeName, splitRankMarket } from "../../../shared/rank-market.js";
import { rankPlaceNames } from "../../lib/rank-place-names.js";
import { rankTagIndex, rankTagsFor } from "../../lib/rank-tag-index.js";

const LOOKER_DAY = /^\d{4}-\d{2}-\d{2}$/;

const LOOKER_AUDIT_ROWS = 1000;

/** @param {Request} request @param {Env} env */
export async function apiLookerAudits(request, env) {
  const access = await apiAccessStatus(request, env);
  if (!access.ok) return apiAccessResponse(access);
  const params = new URL(request.url).searchParams;
  const siteInput = String(params.get("site") || "").trim();
  const site = siteInput ? claimHostFromInput(siteInput) : "";
  if (siteInput && !site) return jsonNoStore({ error: "Pass site as a domain, like example.com." }, 400);
  const from = String(params.get("from") || "");
  const to = String(params.get("to") || "");
  if ((from && !LOOKER_DAY.test(from)) || (to && !LOOKER_DAY.test(to)))
    return jsonNoStore({ error: "Pass from and to as YYYY-MM-DD." }, 400);
  const after = lookerCursor(params);
  if (after === false || (after && after.length !== 2))
    return jsonNoStore({ error: "That cursor isn't valid. Start again without it." }, 400);
  /** @type {D1Result<AuditHistoryRow>} */
  const rows = await env.WAITLIST_DB.prepare(
    `SELECT h.report_id, h.url, h.target_host, h.score, h.total_findings, h.created_at, r.summary_json FROM
      score_history h LEFT JOIN audit_reports r ON r.id = h.report_id AND r.owner_email = h.owner_email AND
      (r.expires_at IS NULL OR r.expires_at > ?) WHERE h.owner_email = ? AND (? = '' OR h.target_host = ?) AND
      h.created_at >= ? AND h.created_at <= ? AND (? = 0 OR (h.created_at, h.report_id) > (?, ?))
      ORDER BY h.created_at, h.report_id LIMIT ?`
  )
    .bind(
      new Date().toISOString(),
      access.ownerEmail,
      site,
      site,
      from || "0000",
      to ? `${to}T23:59:59.999Z` : "9999",
      after ? 1 : 0,
      ...(after || ["", ""]),
      LOOKER_AUDIT_ROWS + 1
    )
    .all();
  const page = rows.results.slice(0, LOOKER_AUDIT_ROWS);
  const last = page.at(-1);
  const nextCursor =
    rows.results.length > LOOKER_AUDIT_ROWS && last ? encodeCursor([last.created_at, last.report_id]) : null;
  return jsonNoStore({
    ok: true,
    rows: page.map(lookerAuditRow),
    next_cursor: nextCursor,
    truncated: Boolean(nextCursor)
  });
}

/** @param {URLSearchParams} params */
function lookerCursor(params) {
  if (!params.get("cursor")) return null;
  let parts;
  try {
    parts = decodeCursor(String(params.get("cursor")));
  } catch {
    return false;
  }
  return Array.isArray(parts) && parts.every((part) => typeof part === "string") ? parts : false;
}

const LOOKER_AI_RUNS = 104;

/** @param {Request} request @param {Env} env */
export async function apiLookerAiVisibility(request, env) {
  const access = await apiAccessStatus(request, env);
  if (!access.ok) return apiAccessResponse(access);
  const params = new URL(request.url).searchParams;
  const siteInput = String(params.get("site") || "").trim();
  const site = siteInput ? claimHostFromInput(siteInput) : "";
  if (siteInput && !site) return jsonNoStore({ error: "Pass site as a domain, like example.com." }, 400);
  const from = String(params.get("from") || "");
  const to = String(params.get("to") || "");
  if ((from && !LOOKER_DAY.test(from)) || (to && !LOOKER_DAY.test(to)))
    return jsonNoStore({ error: "Pass from and to as YYYY-MM-DD." }, 400);
  const hosts = site ? [site] : await ownerAiVisibilityHosts(env, access.ownerEmail);
  const views = await Promise.all(
    hosts.map((/** @type {string} */ host) =>
      aiVisibilityForReport(env, access.ownerEmail, host, { runs: LOOKER_AI_RUNS })
    )
  );
  const rows = views.flatMap(aiVisibilityRows).filter((row) => (!from || row.date >= from) && (!to || row.date <= to));
  return jsonNoStore({ ok: true, rows });
}

/** @param {Request} request @param {Env} env */
export async function apiLookerAiTraffic(request, env) {
  const access = await apiAccessStatus(request, env);
  if (!access.ok) return apiAccessResponse(access);
  const params = new URL(request.url).searchParams;
  const siteInput = String(params.get("site") || "").trim();
  const site = siteInput ? claimHostFromInput(siteInput).replace(/^www\./, "") : "";
  if (siteInput && !site) return jsonNoStore({ error: "Pass site as a domain, like example.com." }, 400);
  const from = String(params.get("from") || "");
  const to = String(params.get("to") || "");
  if ((from && !LOOKER_DAY.test(from)) || (to && !LOOKER_DAY.test(to)))
    return jsonNoStore({ error: "Pass from and to as YYYY-MM-DD." }, 400);
  /** @type {string[]} */
  const hosts = site ? [site, `www.${site}`] : [];
  return jsonNoStore({ ok: true, ...(await aiTrafficRows(env, access.ownerEmail, { hosts, from, to })) });
}

const LOOKER_RANK_ROWS = 5000;

/** @param {unknown[]} parts */
const encodeCursor = (parts) =>
  btoa(String.fromCharCode(...new TextEncoder().encode(JSON.stringify(parts))))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");

/** @param {string} value */
const decodeCursor = (value) =>
  JSON.parse(
    new TextDecoder().decode(
      Uint8Array.from(atob(value.replace(/-/g, "+").replace(/_/g, "/")), (char) => char.charCodeAt(0))
    )
  );

/** @param {Request} request @param {Env} env */
export async function apiLookerRankings(request, env) {
  const access = await apiAccessStatus(request, env);
  if (!access.ok) return apiAccessResponse(access);
  const params = new URL(request.url).searchParams;
  const siteInput = String(params.get("site") || "").trim();
  const site = siteInput ? claimHostFromInput(siteInput).replace(/^www\./, "") : "";
  if (siteInput && !site) return jsonNoStore({ error: "Pass site as a domain, like example.com." }, 400);
  const from = String(params.get("from") || "");
  const to = String(params.get("to") || "");
  if ((from && !LOOKER_DAY.test(from)) || (to && !LOOKER_DAY.test(to)))
    return jsonNoStore({ error: "Pass from and to as YYYY-MM-DD." }, 400);
  const after = lookerCursor(params);
  if (after === false || (after && after.length !== 4))
    return jsonNoStore({ error: "That cursor isn't valid. Start again without it." }, 400);
  /** @type {D1Result<RankSnapshotRow>} */
  const rows = await env.WAITLIST_DB.prepare(
    `SELECT site_domain, keyword, market, checked_at, position, url, depth FROM serp_snapshots WHERE owner_email = ?
      AND (? = '' OR site_domain IN (?, ?)) AND checked_at >= ? AND checked_at <= ? AND (? = 0 OR (checked_at,
      site_domain, keyword, market) > (?, ?, ?, ?)) ORDER BY checked_at, site_domain, keyword, market LIMIT ?`
  )
    .bind(
      access.ownerEmail,
      site,
      site,
      `www.${site}`,
      from || "0000",
      to ? `${to}T23:59:59.999Z` : "9999",
      after ? 1 : 0,
      ...(after || ["", "", "", ""]),
      LOOKER_RANK_ROWS + 1
    )
    .all();
  const page = rows.results.slice(0, LOOKER_RANK_ROWS);
  const placeNames = await rankPlaceNames(env, access.ownerEmail, page);
  const tagIndex = await rankTagIndex(
    env,
    access.ownerEmail,
    page.map((row) => row.site_domain)
  );
  const last = page.at(-1);
  const nextCursor =
    rows.results.length > LOOKER_RANK_ROWS && last
      ? encodeCursor([last.checked_at, last.site_domain, last.keyword, last.market])
      : null;
  return jsonNoStore({
    ok: true,
    rows: page.map((row) => lookerRankRow(row, placeNames, tagIndex)),
    next_cursor: nextCursor,
    truncated: Boolean(nextCursor)
  });
}

const LOOKER_LOCAL_SNAPSHOTS = 400;

/** @typedef {{ site: string, checked_at: string, profile_json: string | null, grid_json: string | null }} LocalSnapshotRow */
/** @typedef {{ site: string, checked_at: string, result_json: string | null }} ReviewThemeRow */
/** @typedef {{ site_domain: string, keyword: string, market: string, checked_at: string, position: number | null, url: string | null, depth: number | null }} RankSnapshotRow */
/** @typedef {{ report_id: string, url: string, target_host: string, score: number | null, total_findings: number | null, created_at: string, summary_json: string | null }} AuditHistoryRow */

/** @param {Request} request @param {Env} env @param {(row: LocalSnapshotRow) => object[]} rowsOf */
async function lookerLocalSnapshots(request, env, rowsOf) {
  const access = await apiAccessStatus(request, env);
  if (!access.ok) return apiAccessResponse(access);
  const params = new URL(request.url).searchParams;
  const siteInput = String(params.get("site") || "").trim();
  const site = siteInput ? claimHostFromInput(siteInput).replace(/^www\./, "") : "";
  if (siteInput && !site) return jsonNoStore({ error: "Pass site as a domain, like example.com." }, 400);
  const from = String(params.get("from") || "");
  const to = String(params.get("to") || "");
  if ((from && !LOOKER_DAY.test(from)) || (to && !LOOKER_DAY.test(to)))
    return jsonNoStore({ error: "Pass from and to as YYYY-MM-DD." }, 400);
  /** @type {D1Result<LocalSnapshotRow>} */
  const found = await env.WAITLIST_DB.prepare(
    `SELECT site, checked_at, profile_json, grid_json FROM local_snapshots WHERE owner_email = ? AND (? = '' OR site
      IN (?, ?)) AND checked_at >= ? AND checked_at <= ? ORDER BY checked_at, site LIMIT ?`
  )
    .bind(
      access.ownerEmail,
      site,
      site,
      `www.${site}`,
      from || "0000",
      to ? `${to}T23:59:59.999Z` : "9999",
      LOOKER_LOCAL_SNAPSHOTS + 1
    )
    .all();
  const snapshots = (found.results || []).slice(0, LOOKER_LOCAL_SNAPSHOTS);
  return jsonNoStore({
    ok: true,
    rows: snapshots.flatMap(rowsOf),
    truncated: found.results.length > snapshots.length
  });
}

/** @param {Request} request @param {Env} env */
export const apiLookerLocal = (request, env) => lookerLocalSnapshots(request, env, lookerLocalRows);

/** @param {Request} request @param {Env} env */
export const apiLookerBusinessProfile = (request, env) =>
  lookerLocalSnapshots(request, env, (row) => {
    const found = profilePerformanceRow({
      site: row.site,
      checkedAt: row.checked_at,
      profile: parseJson(row.profile_json, null)
    });
    if (!found) return [];
    const { checked_at: checkedAt, ...rest } = found;
    return [{ date: String(checkedAt).slice(0, 10), ...rest }];
  });

/** @param {LocalSnapshotRow} row */
function lookerLocalRows(row) {
  return localSnapshotRows({
    site: row.site,
    checkedAt: row.checked_at,
    profile: parseJson(row.profile_json, null),
    grid: parseJson(row.grid_json, null)
  }).map(({ checked_at: checkedAt, ...rest }) => ({ date: String(checkedAt).slice(0, 10), ...rest }));
}

/** @param {Request} request @param {Env} env */
export async function apiLookerReviewThemes(request, env) {
  const access = await apiAccessStatus(request, env);
  if (!access.ok) return apiAccessResponse(access);
  const params = new URL(request.url).searchParams;
  const siteInput = String(params.get("site") || "").trim();
  const site = siteInput ? claimHostFromInput(siteInput).replace(/^www\./, "") : "";
  if (siteInput && !site) return jsonNoStore({ error: "Pass site as a domain, like example.com." }, 400);
  const from = String(params.get("from") || "");
  const to = String(params.get("to") || "");
  if ((from && !LOOKER_DAY.test(from)) || (to && !LOOKER_DAY.test(to)))
    return jsonNoStore({ error: "Pass from and to as YYYY-MM-DD." }, 400);
  /** @type {D1Result<ReviewThemeRow>} */
  const found = await env.WAITLIST_DB.prepare(
    `SELECT site, checked_at, result_json FROM review_themes WHERE owner_email = ? AND (? = '' OR site = ?)
      AND checked_at >= ? AND checked_at <= ? ORDER BY checked_at, site LIMIT ?`
  )
    .bind(
      access.ownerEmail,
      site,
      site,
      from || "0000",
      to ? `${to}T23:59:59.999Z` : "9999",
      LOOKER_LOCAL_SNAPSHOTS + 1
    )
    .all();
  const runs = (found.results || []).slice(0, LOOKER_LOCAL_SNAPSHOTS);
  return jsonNoStore({
    ok: true,
    rows: runs.flatMap(lookerReviewThemeRows),
    truncated: found.results.length > runs.length
  });
}

/** @param {ReviewThemeRow} row */
function lookerReviewThemeRows(row) {
  return reviewThemeRows({
    site: row.site,
    checkedAt: row.checked_at,
    result: parseJson(row.result_json, null)
  }).map(({ checked_at: checkedAt, ...rest }) => ({ date: String(checkedAt).slice(0, 10), ...rest }));
}

/** @param {RankSnapshotRow} row */
export function lookerRankRow(row, placeNames = new Map(), tagIndex = new Map()) {
  const { market, device, engine, placeCode: code } = splitRankMarket(row.market);
  const position = Number(row.position) || 0;
  return {
    date: String(row.checked_at || "").slice(0, 10),
    site: String(row.site_domain || "").replace(/^www\./, ""),
    keyword: row.keyword || "",
    market,
    location: placeName(code, placeNames),
    location_code: code,
    device,
    engine,
    position: position > 0 ? position : null,
    ranked: position > 0,
    depth: Number(row.depth) || 10,
    url: row.url || "",
    tags: rankTagsFor(tagIndex, row.site_domain, row).join(", ")
  };
}

/** @param {AuditHistoryRow} row */
function lookerAuditRow(row) {
  const summary = row.summary_json ? parseJson(row.summary_json, null) : null;
  /** @param {unknown} value */
  const count = (value) => (summary && Number.isFinite(Number(value)) ? Number(value) : null);
  return {
    date: String(row.created_at || "").slice(0, 10),
    audited_at: row.created_at || "",
    site: row.target_host || "",
    url: row.url || "",
    report_id: row.report_id || "",
    report_available: Boolean(summary),
    score: Number(row.score || 0),
    total_issues: Number(row.total_findings || 0),
    critical: count(summary?.critical),
    warnings: count(summary?.warnings),
    notices: count(summary?.notices),
    pages_crawled: count(summary?.pagesScanned)
  };
}
