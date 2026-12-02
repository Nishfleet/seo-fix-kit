import { betaAccessResponse, betaAccessStatus } from "../lib/auth.js";
import {
  BingApiError,
  bingConfigured,
  deleteBingConnection,
  listBingSites,
  loadBingConnection,
  normalizeBingApiKey,
  saveBingConnection
} from "../lib/bing-webmaster.js";
import { jsonNoStore } from "../lib/http.js";
import { hasPaidFixPack, PAID_FEATURE_MESSAGE } from "../lib/paid-features.js";
import { body, parseJsonBody, text } from "../lib/validation.js";

const NOT_CONFIGURED = "Bing Webmaster connections are not set up on this server yet. Use the CSV import for now.";
const KeyBody = body({ apiKey: text(200) });

/** @param {Record<string, any> | null} connection */
function connectionResponse(connection) {
  if (!connection) return null;
  return {
    status: connection.status,
    keyHint: connection.key_hint || "",
    lastError: connection.status === "active" ? "" : connection.last_error || "",
    connectedAt: connection.created_at,
    lastUsedAt: connection.last_used_at || null
  };
}

/** @param {Request} request
 * @param {Env} env
 */
export async function getBingWebmasterStatus(request, env) {
  const access = await betaAccessStatus(request, env);
  if (!access.ok) return betaAccessResponse(access);
  const configured = bingConfigured(env);
  return jsonNoStore({
    configured,
    eligible: await hasPaidFixPack(env, access.ownerEmail || "", access),
    lockedMessage: PAID_FEATURE_MESSAGE,
    connection: configured ? connectionResponse(await loadBingConnection(env, access.ownerEmail)) : null
  });
}

/** @param {Request} request
 * @param {Env} env
 */
export async function saveBingWebmasterKey(request, env) {
  const access = await betaAccessStatus(request, env);
  if (!access.ok) return betaAccessResponse(access);
  if (!bingConfigured(env)) return jsonNoStore({ error: NOT_CONFIGURED, code: "BING_NOT_CONFIGURED" }, 503);
  if (!(await hasPaidFixPack(env, access.ownerEmail || "", access))) {
    return jsonNoStore({ error: PAID_FEATURE_MESSAGE, code: "PAID_FEATURE_LOCKED" }, 402);
  }
  const parsed = await parseJsonBody(request, KeyBody);
  if (parsed.error) return jsonNoStore(parsed.error, 400);
  const apiKey = normalizeBingApiKey(parsed.data.apiKey);
  if (!apiKey) {
    return jsonNoStore(
      { error: "Paste the API key from Bing Webmaster Tools, Settings, API access.", field: "apiKey" },
      400
    );
  }
  let sites;
  try {
    sites = await listBingSites(apiKey);
  } catch (error) {
    if (error instanceof BingApiError && error.invalidKey) {
      return jsonNoStore({ error: "Bing did not accept that API key. Check it and try again.", field: "apiKey" }, 400);
    }
    return jsonNoStore({ error: "Bing Webmaster Tools did not answer. Try again.", code: "BING_UNAVAILABLE" }, 502);
  }
  await saveBingConnection(env, access.ownerEmail, apiKey);
  return jsonNoStore({
    ok: true,
    connection: connectionResponse(await loadBingConnection(env, access.ownerEmail)),
    sites: sites.filter((site) => site.verified).map((site) => site.siteUrl)
  });
}

/** @param {Request} request
 * @param {Env} env
 */
export async function deleteBingWebmasterConnection(request, env) {
  const access = await betaAccessStatus(request, env);
  if (!access.ok) return betaAccessResponse(access);
  if (!env.WAITLIST_DB) return jsonNoStore({ error: NOT_CONFIGURED }, 503);
  await deleteBingConnection(env, access.ownerEmail);
  return jsonNoStore({ ok: true });
}
