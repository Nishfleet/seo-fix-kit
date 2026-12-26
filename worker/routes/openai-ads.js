import { betaAccessResponse, betaAccessStatus } from "../lib/auth.js";
import { paidDataCovers } from "../lib/spend-budget.js";
import { jsonNoStore } from "../lib/http.js";
import {
  OpenaiAdsError,
  deleteOpenaiAdsConnection,
  fetchOpenaiAdAccount,
  loadOpenaiAdsConnection,
  normalizeOpenaiAdsKey,
  openaiAdsClient,
  openaiAdsConfigured,
  saveOpenaiAdsConnection
} from "../lib/openai-ads.js";
import { DATA_CONNECTION_MESSAGE } from "../lib/paid-features.js";
import { body, parseJsonBody, text } from "../lib/validation.js";

/** @typedef {import("../lib/openai-ads.js").OpenaiAdsConnectionRow} OpenaiAdsConnectionRow */

const KeyBody = body({ apiKey: text(320) });

function connectionResponse(/** @type {OpenaiAdsConnectionRow | null} */ connection) {
  if (!connection) return null;
  return {
    status: connection.status,
    keyHint: connection.key_hint || "",
    accountName: connection.account_name || "",
    lastError: connection.status === "active" ? "" : connection.last_error || "",
    connectedAt: connection.created_at,
    lastUsedAt: connection.last_used_at || null
  };
}

export async function getOpenaiAdsStatus(/** @type {Request} */ request, /** @type {Env} */ env) {
  const access = await betaAccessStatus(request, env);
  if (!access.ok) return betaAccessResponse(access);
  const configured = openaiAdsConfigured(env);
  return jsonNoStore({
    configured,
    eligible: await paidDataCovers(env, access.ownerEmail || "", access),
    lockedMessage: DATA_CONNECTION_MESSAGE,
    connection: configured ? connectionResponse(await loadOpenaiAdsConnection(env, access.ownerEmail)) : null
  });
}

export async function saveOpenaiAdsKey(
  /** @type {Request} */ request,
  /** @type {Env} */ env,
  /** @type {{ fetcher?: import("../lib/openai-ads.js").OpenaiFetcher }} */ { fetcher } = {}
) {
  const access = await betaAccessStatus(request, env);
  if (!access.ok) return betaAccessResponse(access);
  if (!openaiAdsConfigured(env))
    return jsonNoStore({ error: "OpenAI Ads isn't switched on yet.", code: "OPENAI_ADS_NOT_CONFIGURED" }, 503);
  if (!(await paidDataCovers(env, access.ownerEmail || "", access)))
    return jsonNoStore({ error: DATA_CONNECTION_MESSAGE, code: "PAID_FEATURE_LOCKED" }, 402);
  const parsed = await parseJsonBody(request, KeyBody);
  if (parsed.error) return jsonNoStore(parsed.error, 400);
  const apiKey = normalizeOpenaiAdsKey(parsed.data.apiKey);
  if (!apiKey)
    return jsonNoStore(
      { error: "Paste the API key from OpenAI Ads Manager, Settings, API keys.", field: "apiKey" },
      400
    );
  let account;
  try {
    account = await fetchOpenaiAdAccount(openaiAdsClient(apiKey, fetcher));
  } catch (error) {
    if (error instanceof OpenaiAdsError && error.invalidKey)
      return jsonNoStore(
        { error: "OpenAI Ads did not accept that key. Check it and try again.", field: "apiKey" },
        400
      );
    return jsonNoStore({ error: "OpenAI Ads did not answer. Try again.", code: "OPENAI_ADS_UNAVAILABLE" }, 502);
  }
  await saveOpenaiAdsConnection(env, access.ownerEmail, apiKey, account);
  return jsonNoStore({
    ok: true,
    connection: connectionResponse(await loadOpenaiAdsConnection(env, access.ownerEmail))
  });
}

export async function deleteOpenaiAdsKey(/** @type {Request} */ request, /** @type {Env} */ env) {
  const access = await betaAccessStatus(request, env);
  if (!access.ok) return betaAccessResponse(access);
  await deleteOpenaiAdsConnection(env, access.ownerEmail);
  return jsonNoStore({ ok: true });
}
