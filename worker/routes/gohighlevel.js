import { stringifySetCookie } from "cookie";
import { GHL_CALLBACK_PATH, ghlAuthorizeUrl, ghlHost, ghlPipelines } from "../../shared/gohighlevel.js";
import { betaAccessResponse, betaAccessStatus } from "../lib/auth.js";
import {
  HighLevelError,
  exchangeGhlCode,
  ghlAccessToken,
  ghlCall,
  ghlConfigured,
  ghlConnection,
  latestSummaryFor,
  markGhlError,
  pushGhlSummary,
  claimGhlWebhook,
  removeGhlInstall,
  saveGhlInstall,
  verifyGhlSignature
} from "../lib/gohighlevel.js";
import { cookieValue, jsonNoStore, secureHeaders } from "../lib/http.js";
import { AGENCY_WORKSPACE_MESSAGE, hasAgencyWorkspace } from "../lib/paid-features.js";
import { constantTimeEqual, randomToken } from "../lib/security.js";
import { signState, verifyState } from "../lib/secret-box.js";

export const GHL_STATE_COOKIE = "sfk_ghl_state";
const STATE_TTL_SECONDS = 900;
const SETTINGS_PATH = "/beta/developers/integrations";
const OFF_MESSAGE = "HighLevel is switching on soon.";

/** @typedef {Extract<Awaited<ReturnType<typeof betaAccessStatus>>, { ok: true }>} SignedInAccess */
/** @typedef {NonNullable<Awaited<ReturnType<typeof ghlConnection>>>} GhlRow */
/** @typedef {{ locationId?: string }} LocationParams */
/** @typedef {{ fetcher?: typeof fetch }} HandlerOptions */

/** @param {Request} request @param {string} value @param {number} maxAge */
const stateCookie = (request, value, maxAge) =>
  stringifySetCookie({
    name: GHL_STATE_COOKIE,
    value,
    path: GHL_CALLBACK_PATH,
    httpOnly: true,
    sameSite: "lax",
    maxAge,
    secure: new URL(request.url).protocol === "https:"
  });

/** @param {Request} request @param {Env} env */
const appOrigin = (request, env) => env.SEOFIXKIT_APP_ORIGIN || new URL(request.url).origin;
/** @param {Request} request @param {Env} env */
const redirectUri = (request, env) => `${appOrigin(request, env)}${GHL_CALLBACK_PATH}`;

/** @param {Request} request @param {Env} env @param {string} outcome */
function backToSettings(request, env, outcome) {
  const location = `${appOrigin(request, env)}${SETTINGS_PATH}?highlevel=${encodeURIComponent(outcome)}`;
  const headers = secureHeaders({ location, "cache-control": "no-store", "referrer-policy": "no-referrer" });
  headers.append("set-cookie", stateCookie(request, "", 0));
  return new Response(null, { status: 303, headers });
}

/** @param {Request} request @param {Env} env
 * @returns {Promise<{ response: Response, access?: undefined } | { response?: undefined, access: SignedInAccess }>} */
async function agencyAccess(request, env) {
  const access = await betaAccessStatus(request, env);
  if (!access.ok) return { response: betaAccessResponse(access) };
  if (!ghlConfigured(env)) return { response: jsonNoStore({ error: OFF_MESSAGE, code: "GHL_NOT_CONFIGURED" }, 503) };
  if (!(await hasAgencyWorkspace(env, access.ownerEmail, access)))
    return { response: jsonNoStore({ error: AGENCY_WORKSPACE_MESSAGE, code: "PAID_FEATURE_LOCKED" }, 402) };
  return { access };
}

/** @param {GhlRow} row */
const locationResponse = (row) => ({
  locationId: row.location_id,
  name: row.location_name || row.location_id,
  website: row.location_website || "",
  host: row.target_host || "",
  pipelineId: row.pipeline_id || "",
  stageId: row.stage_id || "",
  widgetLeads: Boolean(row.widget_leads),
  status: row.status,
  lastError: row.last_error || "",
  lastPushedAt: row.last_pushed_at || null
});

/** @param {Request} request @param {Env} env */
export async function getHighLevel(request, env) {
  const access = await betaAccessStatus(request, env);
  if (!access.ok) return betaAccessResponse(access);
  const configured = ghlConfigured(env);
  const eligible = await hasAgencyWorkspace(env, access.ownerEmail, access);
  const rows =
    configured && eligible
      ? await env.WAITLIST_DB.prepare(
          `SELECT * FROM ghl_connections WHERE owner_email = ? ORDER BY location_name, location_id LIMIT 100`
        )
          .bind(access.ownerEmail)
          .all()
      : { results: [] };
  return jsonNoStore({
    ok: true,
    configured,
    eligible,
    lockedMessage: AGENCY_WORKSPACE_MESSAGE,
    locations: /** @type {GhlRow[]} */ (rows.results || []).map(locationResponse)
  });
}

/** @param {Request} request @param {Env} env */
export async function startHighLevelConnect(request, env) {
  const result = await agencyAccess(request, env);
  if (result.response) return result.response;
  const state = randomToken();
  const sealed = await signState(env, { state, ownerEmail: result.access.ownerEmail }, STATE_TTL_SECONDS);
  const response = jsonNoStore({
    ok: true,
    url: ghlAuthorizeUrl({
      clientId: /** @type {string} agencyAccess answers 503 unless ghlConfigured(env), which needs GHL_CLIENT_ID */ (
        env.GHL_CLIENT_ID
      ),
      appId: env.GHL_APP_ID,
      redirectUri: redirectUri(request, env),
      state
    })
  });
  response.headers.append("set-cookie", stateCookie(request, sealed, STATE_TTL_SECONDS));
  return response;
}

/** @param {Request} request @param {Env} env @param {URLSearchParams} params @returns {Promise<string | null>} */
async function callbackOwner(request, env, params) {
  const stateParam = params.get("state");
  if (stateParam) {
    const pending = await verifyState(env, cookieValue(request, GHL_STATE_COOKIE));
    if (!pending?.ownerEmail || !constantTimeEqual(stateParam, String(pending.state || ""))) return null;
    return pending.ownerEmail;
  }
  const access = await betaAccessStatus(request, env);
  return access.ok ? access.ownerEmail : "";
}

/** @param {HandlerOptions} [options] */
export function highLevelCallbackHandler({ fetcher } = {}) {
  /** @param {Request} request @param {Env} env */
  return async (request, env) => {
    if (!ghlConfigured(env)) return backToSettings(request, env, "unavailable");
    const params = new URL(request.url).searchParams;
    const ownerEmail = await callbackOwner(request, env, params);
    if (ownerEmail === null) return backToSettings(request, env, "expired");
    if (!ownerEmail) return backToSettings(request, env, "sign-in");
    if (params.get("error")) return backToSettings(request, env, "denied");
    const code = params.get("code") || "";
    if (!code) return backToSettings(request, env, "expired");
    if (!(await hasAgencyWorkspace(env, ownerEmail))) return backToSettings(request, env, "locked");
    try {
      const record = await exchangeGhlCode(env, { code, redirectUri: redirectUri(request, env) }, fetcher);
      const saved = await saveGhlInstall(env, ownerEmail, record, fetcher);
      return backToSettings(request, env, saved.length ? "connected" : "no-locations");
    } catch (error) {
      console.error("HighLevel connect failed", error instanceof HighLevelError ? error.status : "unknown");
      return backToSettings(request, env, "error");
    }
  };
}

export const finishHighLevelConnect = highLevelCallbackHandler();

/** @param {Request} request @param {Env} env @param {LocationParams} params
 * @returns {Promise<{ response: Response, access?: undefined, row?: undefined } | { response?: undefined, access: SignedInAccess, row: GhlRow }>} */
async function linkedLocation(request, env, params) {
  const result = await agencyAccess(request, env);
  if (result.response) return result;
  const row = await ghlConnection(env, result.access.ownerEmail, params.locationId);
  if (!row) return { response: jsonNoStore({ error: "Connect that HighLevel sub-account first." }, 404) };
  return { ...result, row };
}

/** @param {unknown} error */
function ghlFailure(error) {
  const reconnect = error instanceof HighLevelError && error.code === "needs_reconnect";
  return jsonNoStore(
    {
      error: reconnect
        ? error.message
        : `HighLevel didn’t answer: ${/** @type {Error | null | undefined} */ (error)?.message || "try again in a minute"}`,
      code: reconnect ? "GHL_RECONNECT" : "GHL_UNAVAILABLE"
    },
    reconnect ? 409 : 502
  );
}

/** @param {HandlerOptions} [options] */
export function highLevelPipelinesHandler({ fetcher } = {}) {
  /** @param {Request} request @param {Env} env @param {LocationParams} params */
  return async (request, env, params) => {
    const result = await linkedLocation(request, env, params);
    if (result.response) return result.response;
    try {
      const token = await ghlAccessToken(env, result.row, fetcher);
      const data = await ghlCall(`/opportunities/pipelines?locationId=${encodeURIComponent(result.row.location_id)}`, {
        token,
        fetcher
      });
      return jsonNoStore({ ok: true, pipelines: ghlPipelines(data) });
    } catch (error) {
      return ghlFailure(error);
    }
  };
}

export const listHighLevelPipelines = highLevelPipelinesHandler();

/** @param {Request} request @param {Env} env @param {LocationParams} params */
export async function saveHighLevelLocation(request, env, params) {
  const result = await linkedLocation(request, env, params);
  if (result.response) return result.response;
  const body = await request.json().catch(() => ({}));
  const host = ghlHost(body?.host);
  if (body?.host && !/^[a-z0-9.-]+\.[a-z]{2,}$/.test(host))
    return jsonNoStore({ error: "Pick one of your sites, like example.com.", field: "host" }, 400);
  const pipelineId = String(body?.pipelineId || "").slice(0, 100);
  const stageId = pipelineId ? String(body?.stageId || "").slice(0, 100) : "";
  const widgetLeads = Boolean(body?.widgetLeads);
  if (widgetLeads && !pipelineId)
    return jsonNoStore({ error: "Pick a pipeline so audit leads become opportunities.", field: "pipelineId" }, 400);
  const ownerEmail = result.access.ownerEmail;
  if (widgetLeads)
    await env.WAITLIST_DB.prepare(`UPDATE ghl_connections SET widget_leads = 0 WHERE owner_email = ?`)
      .bind(ownerEmail)
      .run();
  await env.WAITLIST_DB.prepare(
    `UPDATE ghl_connections SET target_host = ?, pipeline_id = ?, stage_id = ?, widget_leads = ?, updated_at = ? WHERE
      owner_email = ? AND location_id = ?`
  )
    .bind(host, pipelineId, stageId, widgetLeads ? 1 : 0, new Date().toISOString(), ownerEmail, result.row.location_id)
    .run();
  const row = await ghlConnection(env, ownerEmail, result.row.location_id);
  if (!row) return jsonNoStore({ error: "Connect that HighLevel sub-account first." }, 404);
  return jsonNoStore({ ok: true, location: locationResponse(/** @type {GhlRow} the row read back */ (row)) });
}

/** @param {HandlerOptions} [options] */
export function highLevelSummaryHandler({ fetcher } = {}) {
  /** @param {Request} request @param {Env} env @param {LocationParams} params */
  return async (request, env, params) => {
    const result = await linkedLocation(request, env, params);
    if (result.response) return result.response;
    if (!result.row.target_host) return jsonNoStore({ error: "Pick the site for this sub-account first." }, 400);
    const summary = await latestSummaryFor(
      env,
      result.access.ownerEmail,
      result.row.target_host,
      appOrigin(request, env)
    );
    if (!summary) return jsonNoStore({ error: "Run a full audit of that site first." }, 404);
    try {
      await pushGhlSummary(env, result.row, summary, fetcher);
      return jsonNoStore({ ok: true, summary });
    } catch (error) {
      if (!(error instanceof HighLevelError) || error.code !== "needs_reconnect")
        await markGhlError(
          env,
          result.row,
          `The latest score didn’t reach HighLevel: ${/** @type {Error | null | undefined} */ (error)?.message || "no answer"}`
        );
      return ghlFailure(error);
    }
  };
}

export const pushHighLevelSummary = highLevelSummaryHandler();

/** @param {Request} request @param {Env} env @param {LocationParams} params */
export async function deleteHighLevelLocation(request, env, params) {
  const access = await betaAccessStatus(request, env);
  if (!access.ok) return betaAccessResponse(access);
  const removed = await env.WAITLIST_DB.prepare(`DELETE FROM ghl_connections WHERE owner_email = ? AND location_id = ?`)
    .bind(access.ownerEmail, String(params.locationId || ""))
    .run();
  return jsonNoStore({ ok: true, removed: removed.meta?.changes || 0 });
}

/** @param {Request} request @param {Env} env */
export async function highLevelWebhook(request, env) {
  if (!env.GHL_WEBHOOK_PUBLIC_KEY) return jsonNoStore({ error: OFF_MESSAGE }, 503);
  const raw = await request.text();
  if (!(await verifyGhlSignature(env, raw, request.headers.get("x-ghl-signature"))))
    return jsonNoStore({ error: "Signature did not match." }, 401);
  /** @type {any} HighLevel's webhook body (vendor JSON) */
  let event;
  try {
    event = JSON.parse(raw);
  } catch {
    return jsonNoStore({ error: "Send a JSON body." }, 400);
  }
  const ignored = await claimGhlWebhook(env, event);
  if (ignored) return jsonNoStore({ ok: true, type: String(event?.type || ""), removed: 0, ignored });
  const removed = await removeGhlInstall(env, event);
  return jsonNoStore({ ok: true, type: String(event?.type || ""), removed });
}
