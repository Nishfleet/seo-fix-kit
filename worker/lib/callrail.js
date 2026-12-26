import { stoppedHosts } from "./site-lifecycle.js";
import {
  CALLRAIL_PER_PAGE,
  aggregateCalls,
  callRailError,
  callsRequest,
  dayString,
  siteHost,
  syncWindow
} from "../../shared/callrail.js";
import { hasAnyPaidPlan } from "./paid-features.js";
import { openJson, secretBoxConfigured } from "./secret-box.js";
import { safeFetch } from "../../shared/url-safety.js";

export const CALLRAIL_MAX_PAGES_PER_SYNC = 12;
export const CALLRAIL_MAX_PAGES_PER_DAY = 40;
export const CALLRAIL_SYNC_EVERY_MS = 20 * 60 * 60 * 1000;
export const CALLRAIL_SYNCS_PER_TICK = 3;

/** @typedef {typeof safeFetch} CallRailFetcher */
/** @typedef {{ url: string, init?: RequestInit }} CallRailRequest */
/** @typedef {{ error: string, payload?: undefined } | { error?: undefined, payload: any }} CallRailAnswer payload is CallRail's JSON (vendor JSON) */
/** @typedef {{ fetcher?: CallRailFetcher, now?: number }} CallRailSyncOptions */

/** @param {string} ownerEmail */
export const callRailSealContext = (ownerEmail) => `callrail:${ownerEmail}`;

/** @param {Env} env @param {string} ownerEmail @returns {Promise<string[]>} */
export async function monitoredHosts(env, ownerEmail) {
  const rows = await env.WAITLIST_DB.prepare(
    `SELECT DISTINCT target_host FROM audit_reports WHERE owner_email = ? AND target_host IS NOT NULL
      UNION SELECT DISTINCT target_host FROM audit_schedules WHERE owner_email = ? AND status = 'active' LIMIT 50`
  )
    .bind(ownerEmail, ownerEmail)
    .all();
  const stopped = await stoppedHosts(env, ownerEmail);
  return [
    ...new Set(
      /** @type {{ target_host: string }[]} */ (rows.results || [])
        .map((row) => siteHost(row.target_host))
        .filter((host) => host && !stopped.has(host))
    )
  ];
}

/** @param {Env} env @param {string} ownerEmail @param {string} host @param {string} sinceDay */
export async function callRailRows(env, ownerEmail, host, sinceDay) {
  const stored = await env.WAITLIST_DB.prepare(
    `SELECT day, landing_path, source, calls, first_time_calls, qualified_calls FROM callrail_daily_calls WHERE
      owner_email = ? AND target_host = ? AND day >= ?`
  )
    .bind(ownerEmail, siteHost(host), sinceDay)
    .all();
  return /** @type {{ day: string, landing_path: string, source: string, calls: number, first_time_calls: number, qualified_calls: number }[]} */ (
    stored.results || []
  ).map((entry) => ({
    day: entry.day,
    path: entry.landing_path,
    source: entry.source,
    calls: entry.calls,
    firstTime: entry.first_time_calls,
    qualified: entry.qualified_calls
  }));
}

/** @param {CallRailFetcher} fetcher @param {CallRailRequest} request */
async function readJson(fetcher, { url, init }) {
  const response = await fetcher(url, { ...init, signal: AbortSignal.timeout(20_000) });
  const payload = await response.json().catch(() => ({}));
  return { status: response.status, payload };
}

/** @param {CallRailFetcher} fetcher @param {CallRailRequest} request @returns {Promise<CallRailAnswer>} */
export async function callRailGet(fetcher, request) {
  try {
    const { status, payload } = await readJson(fetcher, request);
    if (status >= 300) return { error: callRailError(status, payload) };
    return { payload };
  } catch {
    return { error: "CallRail didn’t answer. Try again in a minute." };
  }
}

/** @param {Env} env @param {string} ownerEmail @param {{ at: string, error?: string, syncedThrough?: string }} fields */
async function recordSync(env, ownerEmail, fields) {
  await env.WAITLIST_DB.prepare(
    `UPDATE callrail_connections SET synced_through = COALESCE(?, synced_through), last_sync_at = ?, last_error = ?
      WHERE owner_email = ?`
  )
    .bind(fields.syncedThrough ?? null, fields.at, fields.error || "", ownerEmail)
    .run();
}

/** @param {Env} env @param {string} ownerEmail @param {CallRailSyncOptions} [options] */
export async function syncCallRail(env, ownerEmail, { fetcher = safeFetch, now = Date.now() } = {}) {
  const at = new Date(now).toISOString();
  const connection = /** @type {{ config_sealed: string, synced_through: string | null } | null} */ (
    await env.WAITLIST_DB.prepare(
      `SELECT config_sealed, synced_through FROM callrail_connections WHERE owner_email = ? LIMIT 1`
    )
      .bind(ownerEmail)
      .first()
  );
  if (!connection) return { ok: false, error: "Connect CallRail first." };
  if (!(await hasAnyPaidPlan(env, ownerEmail))) {
    const error = "CallRail calls come with a paid plan.";
    await recordSync(env, ownerEmail, { at, error });
    return { ok: false, error };
  }
  let config;
  try {
    config = await openJson(env, connection.config_sealed, callRailSealContext(ownerEmail));
  } catch {
    const error = "Reconnect CallRail. Its saved details can't be read.";
    await recordSync(env, ownerEmail, { at, error });
    return { ok: false, error };
  }
  const hosts = await monitoredHosts(env, ownerEmail);
  const { startDate, endDate } = syncWindow(connection.synced_through, now);
  /** @type {{ start_time?: string, landing_page_url?: string, source?: string, medium?: string, first_call?: boolean, lead_status?: string }[]} */
  const calls = [];
  const lastCallDay = () => String(calls.at(-1)?.start_time || "").slice(0, 10);
  const pageLimit = () => (lastCallDay() === startDate ? CALLRAIL_MAX_PAGES_PER_DAY : CALLRAIL_MAX_PAGES_PER_SYNC);
  let page = 1;
  let totalPages = 1;
  while (page <= totalPages && page <= pageLimit()) {
    const result = await callRailGet(fetcher, callsRequest(config, { startDate, endDate, page }));
    if (result.error) {
      await recordSync(env, ownerEmail, { at, error: result.error });
      return { ok: false, error: result.error };
    }
    const batch = Array.isArray(result.payload?.calls) ? result.payload.calls : [];
    for (const call of batch)
      calls.push({
        start_time: call?.start_time,
        landing_page_url: call?.landing_page_url,
        source: call?.source,
        medium: call?.medium,
        first_call: call?.first_call,
        lead_status: call?.lead_status
      });
    totalPages = Math.max(1, Number(result.payload?.total_pages) || 1);
    if (!batch.length) break;
    page += 1;
  }
  const complete = page > totalPages;
  const lastDay = /^\d{4}-\d{2}-\d{2}$/.test(lastCallDay()) ? lastCallDay() : endDate;
  const nextDay = (/** @type {string} */ day) => dayString(Date.parse(`${day}T00:00:00Z`) + 86_400_000);
  const startDayUnfinished = !complete && lastCallDay() === startDate;
  const wholeBefore = complete ? endDate : lastDay;
  const clearBefore = startDayUnfinished ? nextDay(startDate) : wholeBefore;
  const minCursor = nextDay(nextDay(startDate));
  const throughDay = complete ? endDate : wholeBefore < minCursor ? minCursor : wholeBefore;
  const dayLimit = (CALLRAIL_MAX_PAGES_PER_DAY * CALLRAIL_PER_PAGE).toLocaleString("en-US");
  const error = !startDayUnfinished
    ? ""
    : page > CALLRAIL_MAX_PAGES_PER_DAY
      ? `CallRail has more than ${dayLimit} calls on ${startDate}, so that day was skipped.`
      : `CallRail stopped sending calls partway through ${startDate}, so that day was skipped.`;
  const rows = aggregateCalls(calls, hosts).filter((row) => complete || row.day < wholeBefore);
  const db = env.WAITLIST_DB;
  const statements = [
    db
      .prepare(
        complete
          ? `DELETE FROM callrail_daily_calls WHERE owner_email = ? AND day >= ? AND day <= ?`
          : `DELETE FROM callrail_daily_calls WHERE owner_email = ? AND day >= ? AND day < ?`
      )
      .bind(ownerEmail, startDate, clearBefore),
    ...rows.map((row) =>
      db
        .prepare(
          `INSERT INTO callrail_daily_calls (owner_email, target_host, day, landing_path, source, calls, first_time_calls,
            qualified_calls) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .bind(ownerEmail, row.host, row.day, row.path, row.source, row.calls, row.firstTime, row.qualified)
    )
  ];
  for (let index = 0; index < statements.length; index += 50) await db.batch(statements.slice(index, index + 50));
  await recordSync(env, ownerEmail, { at, syncedThrough: throughDay, error });
  return { ok: true, imported: rows.reduce((total, row) => total + row.calls, 0), complete, syncedThrough: throughDay };
}

export const CALLRAIL_PLAN_ERROR = "CallRail sync is paused until a paid plan is active.";

/** @param {Env} env @param {CallRailSyncOptions} [options] */
export async function syncDueCallRail(env, { fetcher = safeFetch, now = Date.now() } = {}) {
  if (!secretBoxConfigured(env)) return [];
  const cutoff = new Date(now - CALLRAIL_SYNC_EVERY_MS).toISOString();
  const due = await env.WAITLIST_DB.prepare(
    `SELECT owner_email FROM callrail_connections WHERE last_sync_at IS NULL OR last_sync_at < ? ORDER BY last_sync_at
      LIMIT ?`
  )
    .bind(cutoff, CALLRAIL_SYNCS_PER_TICK)
    .all();
  /** @type {(Awaited<ReturnType<typeof syncCallRail>> | { ok: false, skipped?: string })[]} */
  const results = [];
  for (const row of /** @type {{ owner_email: string }[]} */ (due.results || [])) {
    if (!(await hasAnyPaidPlan(env, row.owner_email))) {
      await recordSync(env, row.owner_email, { at: new Date(now).toISOString(), error: CALLRAIL_PLAN_ERROR });
      results.push({ ok: false, skipped: "plan" });
      continue;
    }
    try {
      results.push(await syncCallRail(env, row.owner_email, { fetcher, now }));
    } catch {
      await recordSync(env, row.owner_email, { at: new Date(now).toISOString(), error: "The CallRail sync failed." });
      results.push({ ok: false });
    }
  }
  return results;
}
