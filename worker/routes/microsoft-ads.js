import { stringifySetCookie } from "cookie";
import { paidDataCovers } from "../lib/spend-budget.js";
import { recordWorkspaceEvent } from "../lib/audit-log.js";
import { betaAccessResponse, betaAccessStatus } from "../lib/auth.js";
import { openSecret, pkcePair, randomState, sealSecret } from "../lib/google.js";
import { cookieValue, jsonNoStore, secureHeaders } from "../lib/http.js";
import {
  MICROSOFT_CALLBACK_PATH,
  MICROSOFT_STATE_COOKIE,
  MicrosoftAdsError,
  deleteMicrosoftConnection,
  exchangeMicrosoftCode,
  loadMicrosoftConnection,
  microsoftAdsConfigured,
  microsoftAuthorizationUrl,
  microsoftStateContext,
  saveMicrosoftConnection
} from "../lib/microsoft-ads.js";
import { DATA_CONNECTION_MESSAGE } from "../lib/paid-features.js";
import { constantTimeEqual } from "../lib/security.js";

const STATE_TTL_SECONDS = 600;
const SITES_PATH = "/beta/sites";

/** @param {Request} request
 * @param {string} value
 * @param {number} maxAge */
const stateCookie = (request, value, maxAge) =>
  stringifySetCookie({
    name: MICROSOFT_STATE_COOKIE,
    value,
    path: MICROSOFT_CALLBACK_PATH,
    httpOnly: true,
    sameSite: "lax",
    maxAge,
    secure: new URL(request.url).protocol === "https:"
  });

/** @param {Request} request */
const redirectUri = (request) => `${new URL(request.url).origin}${MICROSOFT_CALLBACK_PATH}`;

/** @param {Request} request
 * @param {string} outcome */
function backToSites(request, outcome) {
  const location = `${new URL(request.url).origin}${SITES_PATH}?microsoft=${encodeURIComponent(outcome)}`;
  const headers = secureHeaders({ location, "cache-control": "no-store", "referrer-policy": "no-referrer" });
  headers.append("set-cookie", stateCookie(request, "", 0));
  return new Response(null, { status: 303, headers });
}

/** @param {Request} request
 * @param {Env} env */
export async function getMicrosoftAdsStatus(request, env) {
  const access = await betaAccessStatus(request, env);
  if (!access.ok) return betaAccessResponse(access);
  const configured = microsoftAdsConfigured(env);
  const connection = configured ? await loadMicrosoftConnection(env, access.ownerEmail) : null;
  return jsonNoStore({
    configured,
    eligible: await paidDataCovers(env, access.ownerEmail || "", access),
    lockedMessage: DATA_CONNECTION_MESSAGE,
    connection: connection
      ? {
          email: connection.microsoft_email || "",
          status: connection.status,
          lastError: connection.status === "active" ? "" : connection.last_error || "",
          connectedAt: connection.created_at,
          lastUsedAt: connection.last_used_at || null
        }
      : null
  });
}

/** @param {Request} request
 * @param {Env} env */
export async function startMicrosoftAdsConnect(request, env) {
  const access = await betaAccessStatus(request, env);
  if (!access.ok) return betaAccessResponse(access);
  if (!microsoftAdsConfigured(env))
    return jsonNoStore(
      { error: "Microsoft Advertising isn't switched on yet.", code: "MICROSOFT_NOT_CONFIGURED" },
      503
    );
  if (!(await paidDataCovers(env, access.ownerEmail || "", access)))
    return jsonNoStore({ error: DATA_CONNECTION_MESSAGE, code: "PAID_FEATURE_LOCKED" }, 402);
  const state = randomState();
  const { verifier, challenge } = await pkcePair();
  const sealed = await sealSecret(
    env,
    JSON.stringify({
      state,
      verifier,
      ownerEmail: access.ownerEmail,
      accessMode: access.accessMode,
      expiresAt: Date.now() + STATE_TTL_SECONDS * 1000
    }),
    microsoftStateContext()
  );
  const response = jsonNoStore({
    ok: true,
    url: microsoftAuthorizationUrl(env, { redirectUri: redirectUri(request), state, challenge })
  });
  response.headers.append("set-cookie", stateCookie(request, sealed, STATE_TTL_SECONDS));
  return response;
}

/** @param {Request} request
 * @param {Env} env
 * @param {{ fetcher?: typeof import("../../shared/url-safety.js").safeFetch }} [options] */
export async function finishMicrosoftAdsConnect(request, env, { fetcher } = {}) {
  if (!microsoftAdsConfigured(env)) return backToSites(request, "unavailable");
  const params = new URL(request.url).searchParams;
  const opened = await openSecret(env, cookieValue(request, MICROSOFT_STATE_COOKIE), microsoftStateContext());
  let pending;
  try {
    pending = opened ? JSON.parse(opened) : null;
  } catch {
    pending = null;
  }
  if (
    !pending?.ownerEmail ||
    !pending.verifier ||
    Number(pending.expiresAt || 0) < Date.now() ||
    !constantTimeEqual(params.get("state") || "", pending.state || "")
  )
    return backToSites(request, "expired");
  if (params.get("error")) return backToSites(request, "denied");
  const code = params.get("code") || "";
  if (!code) return backToSites(request, "expired");
  if (!(await paidDataCovers(env, pending.ownerEmail, { accessMode: pending.accessMode })))
    return backToSites(request, "locked");
  try {
    const grant = await exchangeMicrosoftCode(
      env,
      { code, verifier: pending.verifier, redirectUri: redirectUri(request) },
      fetcher
    );
    if (!grant.refreshToken) return backToSites(request, "error");
    await saveMicrosoftConnection(env, pending.ownerEmail, grant);
    await recordWorkspaceEvent(env, request, { ownerEmail: pending.ownerEmail, action: "microsoft_ads.connected" });
    return backToSites(request, "connected");
  } catch (error) {
    console.error(
      "Microsoft Ads connect failed",
      error instanceof MicrosoftAdsError ? error.code || error.status : "unknown"
    );
    return backToSites(request, "error");
  }
}

/** @param {Request} request
 * @param {Env} env */
export async function deleteMicrosoftAdsConnection(request, env) {
  const access = await betaAccessStatus(request, env);
  if (!access.ok) return betaAccessResponse(access);
  await deleteMicrosoftConnection(env, access.ownerEmail);
  return jsonNoStore({ ok: true });
}
