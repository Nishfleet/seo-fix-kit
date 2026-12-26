import {
  CLARITY_FRICTION,
  CLARITY_MAX_WINDOW_DAYS,
  CLARITY_OUR_DAILY_CALLS,
  CLARITY_PULLS,
  CLARITY_WINDOW_DAYS,
  clarityError,
  clarityRequest,
  parseChannels,
  parsePages,
  siteHost,
  snapshotDay,
  summarizeClarity
} from "../../shared/clarity.js";
import { safeFetch } from "../../shared/url-safety.js";
import { stoppedHosts } from "./site-lifecycle.js";
import { openJson, secretBoxConfigured } from "./secret-box.js";

/** @typedef {(input: string, init?: RequestInit) => Promise<Response>} ClarityFetcher */
/** @typedef {{ owner_email: string, target_host: string, token_sealed: string, token_hint?: string | null, status: string, last_sync_at?: string | null, last_attempt_at?: string | null, last_day?: string | null, calls_day?: string | null, calls_used?: number | null, last_error?: string | null, created_at?: string }} ClarityConnection A clarity_connections row */
/** @typedef {{ ok: boolean, error?: string, auth?: boolean, limited?: boolean, skipped?: string, day?: string, pages?: number, aiSessions?: number, warning?: string }} ClaritySync */
/** @typedef {{ at: string, error?: string, status?: string, syncedAt?: string, day?: string }} ClarityRecord */
/** @typedef {{ fetcher?: ClarityFetcher, now?: number }} ClarityOptions */

const DAY_MS = 86_400_000;
export const CLARITY_SYNCS_PER_TICK = 5;
export const CLARITY_RETRY_MS = 3 * 60 * 60 * 1000;

/** @param {string} ownerEmail @param {unknown} host */
export const claritySealContext = (ownerEmail, host) => `clarity:${ownerEmail}:${siteHost(host)}`;

/** @param {string} input @param {RequestInit} [init] */
export function clarityFetch(input, init) {
  return safeFetch(input, init);
}

/** @param {number} ms */
const isoDay = (ms) => new Date(ms).toISOString().slice(0, 10);

/** @param {Env} env @param {string} ownerEmail @param {unknown} host @returns {Promise<ClarityConnection | null>} */
export async function loadClarityConnection(env, ownerEmail, host) {
  return env.WAITLIST_DB.prepare(
    `SELECT owner_email, target_host, token_sealed, token_hint, status, last_sync_at, last_attempt_at, last_day,
      calls_day, calls_used, last_error, created_at FROM clarity_connections WHERE owner_email = ? AND target_host = ?
      LIMIT 1`
  )
    .bind(ownerEmail, siteHost(host))
    .first();
}

/** @param {ClarityConnection | null | undefined} connection @param {number} [now] */
export function callsLeft(connection, now = Date.now()) {
  if (!connection) return CLARITY_OUR_DAILY_CALLS;
  const used = connection.calls_day === isoDay(now) ? Number(connection.calls_used) || 0 : 0;
  return Math.max(0, CLARITY_OUR_DAILY_CALLS - used);
}

/** @param {ClarityFetcher} fetcher @param {{ url: string, init: RequestInit }} request @returns {Promise<{ error?: string, auth?: boolean, payload?: unknown }>} */
async function claritySend(fetcher, request) {
  try {
    const response = await fetcher(request.url, { ...request.init, signal: AbortSignal.timeout(20_000) });
    const payload = await response.json().catch(() => null);
    if (response.status >= 300) return clarityError(response.status, payload);
    return { payload };
  } catch {
    return { error: "Clarity didn’t answer. We’ll try again later." };
  }
}

/** @param {Env} env @param {string} ownerEmail @param {unknown} host @param {ClarityRecord} fields */
async function record(env, ownerEmail, host, fields) {
  await env.WAITLIST_DB.prepare(
    `UPDATE clarity_connections SET status = COALESCE(?, status), last_sync_at = COALESCE(?, last_sync_at),
      last_attempt_at = ?, last_day = COALESCE(?, last_day), last_error = ? WHERE owner_email = ? AND target_host = ?`
  )
    .bind(
      fields.status ?? null,
      fields.syncedAt ?? null,
      fields.at,
      fields.day ?? null,
      fields.error || "",
      ownerEmail,
      siteHost(host)
    )
    .run();
}

/** @param {Env} env @param {string} ownerEmail @param {unknown} host @param {number} calls @param {number} now */
async function spendCalls(env, ownerEmail, host, calls, now) {
  const today = isoDay(now);
  const result = await env.WAITLIST_DB.prepare(
    `UPDATE clarity_connections SET calls_used = CASE WHEN calls_day = ? THEN calls_used + ? ELSE ? END, calls_day = ?
      WHERE owner_email = ? AND target_host = ? AND (calls_day != ? OR calls_used + ? <= ?)`
  )
    .bind(today, calls, calls, today, ownerEmail, siteHost(host), today, calls, CLARITY_OUR_DAILY_CALLS)
    .run();
  return Number(result?.meta?.changes || 0) === 1;
}

/** @param {Env} env @param {string} ownerEmail @param {unknown} host @param {ClarityOptions} [options] @returns {Promise<ClaritySync>} */
export async function syncClarity(env, ownerEmail, host, { fetcher = clarityFetch, now = Date.now() } = {}) {
  const at = new Date(now).toISOString();
  const name = siteHost(host);
  const connection = await loadClarityConnection(env, ownerEmail, name);
  if (!connection) return { ok: false, error: "Connect Microsoft Clarity first." };
  /** @type {string} */
  let token;
  try {
    token = (await openJson(env, connection.token_sealed, claritySealContext(ownerEmail, name))).token;
  } catch {
    const error = "Reconnect Clarity. Its saved token can't be read.";
    await record(env, ownerEmail, name, { at, error, status: "needs_reconnect" });
    return { ok: false, error, auth: true };
  }
  if (!(await spendCalls(env, ownerEmail, name, CLARITY_PULLS.length, now))) {
    const error = "Today's Clarity exports are used up. The next import runs tomorrow.";
    await record(env, ownerEmail, name, { at, error: connection.last_error || "" });
    return { ok: false, error, limited: true };
  }
  /** @type {unknown[]} */
  const payloads = [];
  for (const dimensions of CLARITY_PULLS) {
    const result = await claritySend(fetcher, clarityRequest(token, /** @type {string[]} */ (dimensions), 1));
    if (result.error) {
      await record(env, ownerEmail, name, {
        at,
        error: result.error,
        ...(result.auth ? { status: "needs_reconnect" } : {})
      });
      return { ok: false, error: result.error, auth: Boolean(result.auth) };
    }
    payloads.push(result.payload);
  }
  const pages = parsePages(payloads[0], name);
  const channels = parseChannels(payloads[1]);
  const day = snapshotDay(now);
  const db = env.WAITLIST_DB;
  const statements = [
    db
      .prepare(`DELETE FROM clarity_pages WHERE owner_email = ? AND target_host = ? AND day = ?`)
      .bind(ownerEmail, name, day),
    db
      .prepare(`DELETE FROM clarity_channels WHERE owner_email = ? AND target_host = ? AND day = ?`)
      .bind(ownerEmail, name, day),
    ...pages.rows.map((row) =>
      db
        .prepare(
          `INSERT INTO clarity_pages (owner_email, target_host, day, path, sessions, page_views, dead_click_sessions,
            rage_click_sessions, quickback_sessions, script_error_sessions, error_click_sessions,
            excessive_scroll_sessions, scroll_depth, active_seconds) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .bind(
          ownerEmail,
          name,
          day,
          row.path,
          Math.round(row.sessions),
          Math.round(row.pageViews),
          row.dead,
          row.rage,
          row.quickback,
          row.scriptError,
          row.errorClick,
          row.excessiveScroll,
          row.scrollDepth,
          row.activeSeconds
        )
    ),
    ...channels.map((row) =>
      db
        .prepare(
          `INSERT INTO clarity_channels (owner_email, target_host, day, channel, source, engine, sessions) VALUES (?, ?, ?,
            ?, ?, ?, ?)`
        )
        .bind(ownerEmail, name, day, row.channel, row.source, row.engine, Math.round(row.sessions))
    )
  ];
  for (let index = 0; index < statements.length; index += 50) await db.batch(statements.slice(index, index + 50));
  const otherSite =
    pages.seen > 0 && !pages.rows.length
      ? `This Clarity project has no pages on ${name}. Check the token's project.`
      : "";
  await record(env, ownerEmail, name, { at, syncedAt: at, day, error: otherSite, status: "active" });
  return {
    ok: true,
    day,
    pages: pages.rows.length,
    aiSessions: channels.filter((row) => row.engine).reduce((total, row) => total + row.sessions, 0),
    ...(otherSite ? { warning: otherSite } : {})
  };
}

/** @param {Env} env @param {ClarityOptions} [options] */
export async function syncDueClarity(env, { fetcher = clarityFetch, now = Date.now() } = {}) {
  if (!secretBoxConfigured(env)) return [];
  const midnight = `${isoDay(now)}T00:00:00.000Z`;
  const retry = new Date(now - CLARITY_RETRY_MS).toISOString();
  const due = await env.WAITLIST_DB.prepare(
    `SELECT owner_email, target_host FROM clarity_connections WHERE status = 'active' AND (last_sync_at IS NULL OR
      last_sync_at < ?) AND (last_attempt_at IS NULL OR last_attempt_at < ?) ORDER BY last_attempt_at LIMIT ?`
  )
    .bind(midnight, retry, CLARITY_SYNCS_PER_TICK)
    .all();
  /** @type {ClaritySync[]} */
  const results = [];
  /** @type {Map<string, Awaited<ReturnType<typeof stoppedHosts>>>} */
  const stopped = new Map();
  for (const row of /** @type {{ owner_email: string, target_host: string }[]} */ (due.results || [])) {
    if (!stopped.has(row.owner_email)) stopped.set(row.owner_email, await stoppedHosts(env, row.owner_email));
    if (stopped.get(row.owner_email)?.has(row.target_host)) {
      await record(env, row.owner_email, row.target_host, {
        at: new Date(now).toISOString(),
        error: "Paused while this site is stopped."
      });
      results.push({ ok: false, skipped: "stopped" });
      continue;
    }
    try {
      results.push(await syncClarity(env, row.owner_email, row.target_host, { fetcher, now }));
    } catch {
      await record(env, row.owner_email, row.target_host, {
        at: new Date(now).toISOString(),
        error: "The Clarity import failed. We’ll try again later."
      });
      results.push({ ok: false });
    }
  }
  return results;
}

/** @param {ClarityConnection | null | undefined} connection @param {number} [now] */
export function connectionView(connection, now = Date.now()) {
  if (!connection) return null;
  return {
    status: connection.status,
    tokenHint: connection.token_hint || "",
    connectedAt: connection.created_at,
    lastSyncAt: connection.last_sync_at || null,
    lastDay: connection.last_day || null,
    lastError: connection.last_error || "",
    callsLeftToday: callsLeft(connection, now)
  };
}

/** @param {Env} env @param {string} ownerEmail @param {unknown} host @param {string} sinceDay */
export async function clarityRows(env, ownerEmail, host, sinceDay) {
  const name = siteHost(host);
  const columns = Object.values(CLARITY_FRICTION)
    .map((/** @type {{ column: string }} */ spec) => `SUM(${spec.column}) AS ${spec.column}`)
    .join(", ");
  const [pages, channels] = await Promise.all([
    env.WAITLIST_DB.prepare(
      `SELECT day, path, SUM(sessions) AS sessions, SUM(page_views) AS page_views, ${columns} FROM clarity_pages WHERE
        owner_email = ? AND target_host = ? AND day >= ? GROUP BY day, path LIMIT 20000`
    )
      .bind(ownerEmail, name, sinceDay)
      .all(),
    env.WAITLIST_DB.prepare(
      `SELECT day, engine, SUM(sessions) AS sessions FROM clarity_channels WHERE owner_email = ? AND target_host = ? AND
        day >= ? GROUP BY day, engine LIMIT 5000`
    )
      .bind(ownerEmail, name, sinceDay)
      .all()
  ]);
  return { pages: pages.results || [], channels: channels.results || [] };
}

/** @param {Env} env @param {string} ownerEmail @param {unknown} host @param {{ days?: number, now?: number }} [options] */
export async function clarityView(env, ownerEmail, host, { days = CLARITY_WINDOW_DAYS, now = Date.now() } = {}) {
  const name = siteHost(host);
  const connection = await loadClarityConnection(env, ownerEmail, name);
  if (!connection) return { connected: false };
  const windowDays = Math.min(CLARITY_MAX_WINDOW_DAYS, Math.max(1, Math.round(days) || CLARITY_WINDOW_DAYS));
  const rows = await clarityRows(env, ownerEmail, name, isoDay(now - windowDays * DAY_MS));
  return {
    connected: true,
    connection: connectionView(connection, now),
    summary: summarizeClarity(
      /** @type {Parameters<typeof summarizeClarity>[0]} shared/clarity.js has no JSDoc yet, so its [] defaults read as never[] */ ({
        ...rows,
        host: name,
        windowDays
      })
    )
  };
}

/** @param {Env} env @param {string} ownerEmail @param {unknown} host @param {string} sinceDay */
export async function clarityAiForSite(env, ownerEmail, host, sinceDay) {
  const { results = [] } = await env.WAITLIST_DB.prepare(
    `SELECT engine, SUM(sessions) AS sessions FROM clarity_channels WHERE owner_email = ? AND target_host = ? AND day >= ?
      AND engine != '' GROUP BY engine ORDER BY SUM(sessions) DESC LIMIT 20`
  )
    .bind(ownerEmail, siteHost(host), sinceDay)
    .all()
    .catch(() => ({ results: [] }));
  const engines = /** @type {{ engine: string, sessions: unknown }[]} */ (results).map((row) => ({
    engine: row.engine,
    sessions: Number(row.sessions) || 0
  }));
  const sessions = engines.reduce((total, row) => total + row.sessions, 0);
  return sessions ? { sessions, engines } : null;
}
