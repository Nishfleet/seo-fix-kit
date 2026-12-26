import {
  accountsRequest,
  callsProof,
  cleanCallRailConfig,
  companiesRequest,
  matchLandingPage,
  namedList
} from "../../shared/callrail.js";
import { betaAccessResponse, betaAccessStatus } from "../lib/auth.js";
import { callRailGet, callRailRows, callRailSealContext, syncCallRail } from "../lib/callrail.js";
import { json, jsonNoStore } from "../lib/http.js";
import { hasAnyPaidPlan } from "../lib/paid-features.js";
import { ownerReportRow } from "../lib/report-data.js";
import { sealJson, secretBoxConfigured } from "../lib/secret-box.js";
import { parseJson } from "../lib/text.js";
import { safeFetch } from "../../shared/url-safety.js";

const OFF_MESSAGE = "CallRail calls are switching on soon.";
const PAID_MESSAGE = "Calls from CallRail come with a Fix Pack, Pro or Agency Workspace.";
const SYNC_NOW_GAP_MS = 5 * 60 * 1000;
const DAY_MS = 86_400_000;

/** @typedef {Extract<Awaited<ReturnType<typeof betaAccessStatus>>, { ok: true }>} SignedInAccess */
/** @typedef {{ fetcher?: typeof safeFetch, now?: number }} CallRailRouteOptions */
/** @typedef {{ error: `${string}.`, config?: undefined } | { error?: undefined, config: { apiKey: string, accountId: string, companyId: string } }} CleanedConfig */

/** @param {Request} request @param {Env} env @param {{ needPaid?: boolean }} [options]
 * @returns {Promise<{ response: Response, access?: undefined } | { response?: undefined, access: SignedInAccess }>} */
async function gate(request, env, { needPaid = true } = {}) {
  const access = await betaAccessStatus(request, env);
  if (!access.ok) return { response: betaAccessResponse(access) };
  if (!secretBoxConfigured(env)) return { response: jsonNoStore({ error: OFF_MESSAGE }, 503) };
  if (needPaid && !(await hasAnyPaidPlan(env, access.ownerEmail, access)))
    return { response: jsonNoStore({ error: PAID_MESSAGE, code: "PLAN_REQUIRED" }, 402) };
  return { access };
}

/** @param {Request} request @param {Env} env */
export async function getCallRail(request, env) {
  const access = await betaAccessStatus(request, env);
  if (!access.ok) return betaAccessResponse(access);
  const row =
    /** @type {{ label: string, synced_through: string, last_sync_at: string | null, last_error: string, created_at: string } | null} */ (
      await env.WAITLIST_DB.prepare(
        `SELECT label, synced_through, last_sync_at, last_error, created_at FROM callrail_connections WHERE owner_email = ?
      LIMIT 1`
      )
        .bind(access.ownerEmail)
        .first()
    );
  return jsonNoStore({
    ok: true,
    available: secretBoxConfigured(env),
    paid: await hasAnyPaidPlan(env, access.ownerEmail, access),
    connection: row
      ? {
          label: row.label,
          syncedThrough: row.synced_through,
          lastSyncAt: row.last_sync_at,
          lastError: row.last_error,
          connectedAt: row.created_at
        }
      : null
  });
}

/** @param {Request} request @param {Env} env @param {unknown} _ctx @param {CallRailRouteOptions} [options] */
export async function checkCallRail(request, env, _ctx, options = {}) {
  const gated = await gate(request, env);
  if (gated.response) return gated.response;
  const body = await request.json().catch(() => ({}));
  const cleaned =
    /** @type {CleanedConfig} shared/callrail.js has no JSDoc; each of its errors ends with a full stop */ (
      cleanCallRailConfig(body)
    );
  if (cleaned.error) return jsonNoStore({ error: cleaned.error }, 400);
  const fetcher = options.fetcher || safeFetch;
  const accounts = await callRailGet(fetcher, accountsRequest(cleaned.config.apiKey));
  if (accounts.error) return jsonNoStore({ error: accounts.error }, 400);
  const list = namedList(accounts.payload, "accounts");
  const accountId = cleaned.config.accountId || (list.length === 1 ? list[0].id : "");
  /** @type {ReturnType<typeof namedList>} */
  let companies = [];
  if (accountId) {
    const result = await callRailGet(fetcher, companiesRequest(cleaned.config.apiKey, accountId));
    if (result.error) return jsonNoStore({ error: result.error }, 400);
    companies = namedList(result.payload, "companies");
  }
  return jsonNoStore({ ok: true, accounts: list, accountId, companies });
}

/** @param {Request} request @param {Env} env @param {ExecutionContext | undefined} ctx @param {CallRailRouteOptions} [options] */
export async function saveCallRail(request, env, ctx, options = {}) {
  const gated = await gate(request, env);
  if (gated.response) return gated.response;
  const ownerEmail = gated.access.ownerEmail;
  const body = await request.json().catch(() => ({}));
  const cleaned =
    /** @type {CleanedConfig} shared/callrail.js has no JSDoc; each of its errors ends with a full stop */ (
      cleanCallRailConfig(body)
    );
  if (cleaned.error) return jsonNoStore({ error: cleaned.error }, 400);
  if (!cleaned.config.accountId) return jsonNoStore({ error: "Pick a CallRail account." }, 400);
  const fetcher = options.fetcher || safeFetch;
  const accounts = await callRailGet(fetcher, accountsRequest(cleaned.config.apiKey));
  if (accounts.error) return jsonNoStore({ error: accounts.error }, 400);
  const account = namedList(accounts.payload, "accounts").find((entry) => entry.id === cleaned.config.accountId);
  if (!account) return jsonNoStore({ error: "That API key can't see this CallRail account." }, 400);
  let label = account.name || `account ${account.id}`;
  if (cleaned.config.companyId) {
    const result = await callRailGet(fetcher, companiesRequest(cleaned.config.apiKey, account.id));
    const company = namedList(result.payload, "companies").find((entry) => entry.id === cleaned.config.companyId);
    if (!company) return jsonNoStore({ error: "That company isn't in this CallRail account." }, 400);
    label = `${label}, ${company.name || company.id}`;
  }
  await env.WAITLIST_DB.prepare(
    `INSERT INTO callrail_connections (owner_email, config_sealed, label, synced_through, last_sync_at, last_error,
      created_at) VALUES (?, ?, ?, '', NULL, '', ?) ON CONFLICT(owner_email) DO UPDATE SET config_sealed =
      excluded.config_sealed, label = excluded.label, synced_through = '', last_sync_at = NULL, last_error = '',
      created_at = excluded.created_at`
  )
    .bind(
      ownerEmail,
      await sealJson(env, cleaned.config, callRailSealContext(ownerEmail)),
      label,
      new Date().toISOString()
    )
    .run();
  await env.WAITLIST_DB.prepare(`DELETE FROM callrail_daily_calls WHERE owner_email = ?`).bind(ownerEmail).run();
  const first = syncCallRail(env, ownerEmail, { fetcher }).catch(() => null);
  if (ctx?.waitUntil) ctx.waitUntil(first);
  else await first;
  return jsonNoStore({ ok: true, connection: { label } });
}

/** @param {Request} request @param {Env} env @param {unknown} _ctx @param {CallRailRouteOptions} [options] */
export async function syncCallRailNow(request, env, _ctx, options = {}) {
  const gated = await gate(request, env);
  if (gated.response) return gated.response;
  const ownerEmail = gated.access.ownerEmail;
  const row = /** @type {{ last_sync_at: string | null } | null} */ (
    await env.WAITLIST_DB.prepare(`SELECT last_sync_at FROM callrail_connections WHERE owner_email = ? LIMIT 1`)
      .bind(ownerEmail)
      .first()
  );
  if (!row) return jsonNoStore({ error: "Connect CallRail first." }, 400);
  const now = options.now ?? Date.now();
  if (row.last_sync_at && now - Date.parse(row.last_sync_at) < SYNC_NOW_GAP_MS)
    return jsonNoStore({ error: "Synced a moment ago. Try again in a few minutes." }, 429);
  const result = await syncCallRail(env, ownerEmail, { fetcher: options.fetcher || safeFetch, now });
  if (!result.ok) return jsonNoStore({ error: result.error }, 502);
  return jsonNoStore(result);
}

/** @param {Request} request @param {Env} env */
export async function deleteCallRail(request, env) {
  const access = await betaAccessStatus(request, env);
  if (!access.ok) return betaAccessResponse(access);
  await env.WAITLIST_DB.batch([
    env.WAITLIST_DB.prepare(`DELETE FROM callrail_connections WHERE owner_email = ?`).bind(access.ownerEmail),
    env.WAITLIST_DB.prepare(`DELETE FROM callrail_daily_calls WHERE owner_email = ?`).bind(access.ownerEmail)
  ]);
  return jsonNoStore({ ok: true });
}

/** @param {Request} request @param {Env} env @param {{ id?: string }} params @param {unknown} _ctx @param {CallRailRouteOptions} [options] */
export async function reportCallRail(request, env, params, _ctx, options = {}) {
  const access = await betaAccessStatus(request, env);
  if (!access.ok) return betaAccessResponse(access);
  const row = await ownerReportRow(env, params.id, access);
  if (!row || !row.target_host) return json({ error: "Report not found." }, 404);
  const ownerEmail = row.owner_email || access.ownerEmail;
  const connection = await env.WAITLIST_DB.prepare(
    `SELECT label, last_sync_at, last_error FROM callrail_connections WHERE owner_email = ? LIMIT 1`
  )
    .bind(ownerEmail)
    .first();
  if (!connection) return jsonNoStore({ ok: true, connected: false });
  if (!(await hasAnyPaidPlan(env, ownerEmail, access))) return jsonNoStore({ ok: true, connected: true, locked: true });
  const host = String(row.target_host)
    .toLowerCase()
    .replace(/^www\./, "");
  const now = options.now ?? Date.now();
  const since = new Date(now - 120 * DAY_MS).toISOString().slice(0, 10);
  const rows = await callRailRows(env, ownerEmail, host, since);
  const report = parseJson(row.report_json, {}) || {};
  const delta = report.reportDelta || report.report_delta || {};
  const fixedPaths = (Array.isArray(delta.fixedIssues) ? delta.fixedIssues : [])
    .map((/** @type {{ pageUrl?: unknown } | null} */ issue) => matchLandingPage(issue?.pageUrl, [host])?.path)
    .filter(Boolean);
  return jsonNoStore({
    ok: true,
    connected: true,
    label: connection.label,
    lastSyncAt: connection.last_sync_at,
    lastError: connection.last_error,
    ...callsProof(
      /** @type {Parameters<typeof callsProof>[0]} shared/callrail.js has no JSDoc, so its rows = [] default reads as never[] */ ({
        rows,
        fixedPaths,
        fixedAt: row.created_at,
        now
      })
    )
  });
}
