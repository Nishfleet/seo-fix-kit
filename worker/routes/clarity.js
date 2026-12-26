import { siteKey } from "../../shared/chart-notes.js";
import {
  CLARITY_MAX_WINDOW_DAYS,
  CLARITY_PULLS,
  CLARITY_WINDOW_DAYS,
  cleanClarityToken,
  clarityTokenHint
} from "../../shared/clarity.js";
import { apiAccessResponse, apiAccessStatus, betaAccessResponse, betaAccessStatus } from "../lib/auth.js";
import {
  callsLeft,
  clarityFetch,
  claritySealContext,
  clarityView,
  loadClarityConnection,
  syncClarity
} from "../lib/clarity.js";
import { json, jsonNoStore } from "../lib/http.js";
import { ownerReportRow } from "../lib/report-data.js";
import { sealJson, secretBoxConfigured } from "../lib/secret-box.js";

/** @typedef {{ id?: string } | undefined} ReportParams */
/** @typedef {import("../lib/clarity.js").ClarityOptions} ClarityRouteOptions */

const OFF_MESSAGE = "Microsoft Clarity imports are switching on soon.";
const SYNC_NOW_GAP_MS = 5 * 60 * 1000;

/** @param {Request} request @param {Env} env @param {ReportParams} params */
async function ownedReport(request, env, params) {
  const access = await betaAccessStatus(request, env);
  if (!access.ok) return { response: betaAccessResponse(access) };
  const row = await ownerReportRow(env, params?.id, access);
  const host = siteKey(row?.target_host);
  if (!row || !host) return { response: json({ error: "Report not found." }, 404) };
  return { ownerEmail: row.owner_email || access.ownerEmail, host };
}

/** @param {Request} request @param {Env} env @param {ReportParams} params @param {unknown} _ctx @param {ClarityRouteOptions} [options] */
export async function getReportClarity(request, env, params, _ctx, options = {}) {
  const owned = await ownedReport(request, env, params);
  if (owned.response) return owned.response;
  return jsonNoStore({
    ok: true,
    available: secretBoxConfigured(env),
    site: owned.host,
    ...(await clarityView(env, owned.ownerEmail, owned.host, { now: options.now ?? Date.now() }))
  });
}

/** @param {Request} request @param {Env} env @param {ReportParams} params @param {unknown} _ctx @param {ClarityRouteOptions} [options] */
export async function connectReportClarity(request, env, params, _ctx, options = {}) {
  const owned = await ownedReport(request, env, params);
  if (owned.response) return owned.response;
  if (!secretBoxConfigured(env)) return jsonNoStore({ error: OFF_MESSAGE }, 503);
  const body = /** @type {{ token?: unknown } | null} */ (await request.json().catch(() => ({})));
  const cleaned = cleanClarityToken(body?.token);
  if (cleaned.error) return jsonNoStore({ error: cleaned.error, field: "token" }, 400);
  const now = options.now ?? Date.now();
  const at = new Date(now).toISOString();
  const previous = await loadClarityConnection(env, owned.ownerEmail, owned.host);
  if (previous && callsLeft(previous, now) < CLARITY_PULLS.length)
    return jsonNoStore(
      { error: "Today's Clarity exports for this site are used up. Paste the token again tomorrow." },
      429
    );
  await env.WAITLIST_DB.prepare(
    `INSERT INTO clarity_connections (owner_email, target_host, token_sealed, token_hint, status, last_sync_at,
      last_attempt_at, last_day, last_error, created_at) VALUES (?, ?, ?, ?, 'active', NULL, NULL, '', '', ?)
      ON CONFLICT(owner_email, target_host) DO UPDATE SET token_sealed = excluded.token_sealed, token_hint =
      excluded.token_hint, status = 'active', last_sync_at = NULL, last_attempt_at = NULL, last_error = '',
      created_at = excluded.created_at`
  )
    .bind(
      owned.ownerEmail,
      owned.host,
      await sealJson(env, { token: cleaned.token }, claritySealContext(owned.ownerEmail, owned.host)),
      clarityTokenHint(cleaned.token),
      at
    )
    .run();
  const first = await syncClarity(env, owned.ownerEmail, owned.host, {
    fetcher: options.fetcher || clarityFetch,
    now
  });
  if (first.auth) {
    await env.WAITLIST_DB.prepare(
      `UPDATE clarity_connections SET token_sealed = '', status = 'needs_reconnect' WHERE owner_email = ? AND
        target_host = ?`
    )
      .bind(owned.ownerEmail, owned.host)
      .run();
    return jsonNoStore({ error: first.error, field: "token" }, 400);
  }
  return jsonNoStore({
    ok: true,
    site: owned.host,
    firstImport: first.ok ? { day: first.day, pages: first.pages, aiSessions: first.aiSessions } : null,
    ...(first.ok ? {} : { warning: first.error }),
    ...(first.warning ? { warning: first.warning } : {}),
    ...(await clarityView(env, owned.ownerEmail, owned.host, { now }))
  });
}

/** @param {Request} request @param {Env} env @param {ReportParams} params @param {unknown} _ctx @param {ClarityRouteOptions} [options] */
export async function syncReportClarity(request, env, params, _ctx, options = {}) {
  const owned = await ownedReport(request, env, params);
  if (owned.response) return owned.response;
  if (!secretBoxConfigured(env)) return jsonNoStore({ error: OFF_MESSAGE }, 503);
  const connection = await loadClarityConnection(env, owned.ownerEmail, owned.host);
  if (!connection?.token_sealed) return jsonNoStore({ error: "Connect Microsoft Clarity first." }, 400);
  const now = options.now ?? Date.now();
  if (connection.last_attempt_at && now - Date.parse(connection.last_attempt_at) < SYNC_NOW_GAP_MS)
    return jsonNoStore({ error: "Imported a moment ago. Try again in a few minutes." }, 429);
  const result = await syncClarity(env, owned.ownerEmail, owned.host, {
    fetcher: options.fetcher || clarityFetch,
    now
  });
  if (!result.ok) return jsonNoStore({ error: result.error }, result.limited ? 429 : 502);
  return jsonNoStore(result);
}

/** @param {Request} request @param {Env} env @param {ReportParams} params */
export async function deleteReportClarity(request, env, params) {
  const owned = await ownedReport(request, env, params);
  if (owned.response) return owned.response;
  await env.WAITLIST_DB.batch(
    ["clarity_connections", "clarity_pages", "clarity_channels"].map((table) =>
      env.WAITLIST_DB.prepare(`DELETE FROM ${table} WHERE owner_email = ? AND target_host = ?`).bind(
        owned.ownerEmail,
        owned.host
      )
    )
  );
  return jsonNoStore({ ok: true });
}

/** @param {Request} request @param {Env} env @param {unknown} _ctx @param {{ now?: number }} [options] */
export async function apiGetClarity(request, env, _ctx, options = {}) {
  const access = await apiAccessStatus(request, env);
  if (!access.ok) return apiAccessResponse(access);
  const url = new URL(request.url);
  const host = siteKey(decodeURIComponent(url.pathname.match(/^\/v1\/sites\/([^/]+)\/clarity$/)?.[1] || ""));
  if (!host) return jsonNoStore({ error: "Use a site domain, like example.com." }, 400);
  const raw = url.searchParams.get("days");
  const days = raw === null ? CLARITY_WINDOW_DAYS : Number(raw);
  if (!Number.isInteger(days) || days < 1 || days > CLARITY_MAX_WINDOW_DAYS)
    return jsonNoStore({ error: `days must be a whole number from 1 to ${CLARITY_MAX_WINDOW_DAYS}.` }, 400);
  const view = await clarityView(env, access.ownerEmail, host, { days, now: options.now ?? Date.now() });
  if (!view.connected)
    return jsonNoStore({
      ok: true,
      site: host,
      connected: false,
      message: `Microsoft Clarity isn't connected for ${host}. Open the site's report in ${url.origin}/beta, find Microsoft Clarity on the Pages tab, and paste a Clarity API token (Clarity: Settings, Data Export, Generate new API token).`
    });
  return jsonNoStore({ ok: true, site: host, ...view });
}
