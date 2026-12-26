import { stringifySetCookie } from "cookie";
import { AMAZON_MARKETPLACES } from "../../shared/amazon-listings.js";
import { cookieValue } from "./http.js";
import { openJson, sealJson, secretBoxConfigured } from "./secret-box.js";
import { constantTimeEqual, randomToken } from "./security.js";
import { cleanText } from "./text.js";
import { safeFetch } from "../../shared/url-safety.js";

/** @typedef {Record<string, unknown>} VendorExtra Provider-specific connect options, such as Amazon's marketplace */
/** @typedef {{ label: string, env: Array<keyof EnvSecrets>, clientId: (env: Env) => string | undefined, clientSecret: (env: Env) => string | undefined, authorize: (extra?: VendorExtra) => string, token: string, scope?: string, basicAuth?: boolean, pkce?: boolean, codeParam?: string, sendRedirectOnRefresh?: boolean }} VendorSpec */
/** @typedef {{ accessToken: string, refreshToken: string, expiresAt: number }} VendorTokens */
/** @typedef {typeof vendorFetch} VendorFetcher */
/** @typedef {{ provider: string, state: string, verifier: string, ownerEmail: string, accessMode: string, reportId: string, extra: VendorExtra, expiresAt: number }} VendorPendingState The sealed state cookie set by startVendorOAuth */
/** @typedef {{ error: "expired" | "denied", pending?: VendorPendingState, code?: undefined, params?: undefined } | { error?: undefined, pending: VendorPendingState, code: string, params: URLSearchParams }} VendorStateResult */

export const VENDOR_STATE_COOKIE = "sfk_vendor_oauth";
export const VENDOR_CALLBACK_PREFIX = "/api/connect";
const STATE_TTL_SECONDS = 600;
const REQUEST_TIMEOUT_MS = 15_000;
const REFRESH_EARLY_MS = 60_000;

export const VENDOR_HOSTS = new Set([
  "api.pinterest.com",
  "api.etsy.com",
  "openapi.etsy.com",
  "api.amazon.com",
  "sellingpartnerapi-na.amazon.com",
  "sellingpartnerapi-eu.amazon.com",
  "sellingpartnerapi-fe.amazon.com",
  "gitlab.com"
]);

/** @type {Record<string, { sellerCentral: string }>} */
const MARKETPLACES_BY_ID = AMAZON_MARKETPLACES;

/** @type {Record<string, VendorSpec>} */
export const VENDORS = {
  pinterest: {
    label: "Pinterest",
    env: ["PINTEREST_APP_ID", "PINTEREST_APP_SECRET"],
    clientId: (env) => env.PINTEREST_APP_ID,
    clientSecret: (env) => env.PINTEREST_APP_SECRET,
    authorize: () => "https://www.pinterest.com/oauth/",
    token: "https://api.pinterest.com/v5/oauth/token",
    scope: "user_accounts:read,pins:read,boards:read",
    basicAuth: true
  },
  etsy: {
    label: "Etsy",
    env: ["ETSY_KEYSTRING", "ETSY_SHARED_SECRET"],
    clientId: (env) => env.ETSY_KEYSTRING,
    clientSecret: () => "",
    authorize: () => "https://www.etsy.com/oauth/connect",
    token: "https://api.etsy.com/v3/public/oauth/token",
    scope: "listings_r shops_r",
    pkce: true
  },
  amazon: {
    label: "Amazon Seller Central",
    env: ["AMAZON_SPAPI_CLIENT_ID", "AMAZON_SPAPI_CLIENT_SECRET", "AMAZON_SPAPI_APP_ID"],
    clientId: (env) => env.AMAZON_SPAPI_CLIENT_ID,
    clientSecret: (env) => env.AMAZON_SPAPI_CLIENT_SECRET,
    authorize: (extra) =>
      `https://${
        (
          MARKETPLACES_BY_ID[/** @type {string} a missing marketplace falls back to US */ (extra?.marketplace)] ||
          AMAZON_MARKETPLACES.US
        ).sellerCentral
      }/apps/authorize/consent`,
    token: "https://api.amazon.com/auth/o2/token",
    codeParam: "spapi_oauth_code"
  },
  gitlab: {
    label: "GitLab",
    env: ["GITLAB_CLIENT_ID", "GITLAB_CLIENT_SECRET"],
    clientId: (env) => env.GITLAB_CLIENT_ID,
    clientSecret: (env) => env.GITLAB_CLIENT_SECRET,
    authorize: () => "https://gitlab.com/oauth/authorize",
    token: "https://gitlab.com/oauth/token",
    scope: "api",
    pkce: true,
    sendRedirectOnRefresh: true
  }
};

export class VendorError extends Error {
  /** @param {string} message @param {number} [status] @param {string} [code] */
  constructor(message, status = 0, code = "") {
    super(message);
    this.name = "VendorError";
    this.status = status;
    this.code = code;
  }
}

/** @param {Env} env @param {string} provider */
export function vendorConfigured(env, provider) {
  const spec = VENDORS[provider];
  return Boolean(spec && secretBoxConfigured(env) && spec.env.every((key) => String(env[key] || "").trim()));
}

/** @param {string} url @param {RequestInit} [init] */
export function vendorFetch(url, init = {}) {
  const host = new URL(url).hostname;
  if (!VENDOR_HOSTS.has(host)) return Promise.reject(new VendorError(`Refusing to call ${host}.`));
  return safeFetch(url, {
    ...init,
    redirect: "manual",
    signal: init.signal || AbortSignal.timeout(REQUEST_TIMEOUT_MS)
  });
}

/** @param {Request} request @param {string} provider */
export const callbackUrl = (request, provider) =>
  `${new URL(request.url).origin}${VENDOR_CALLBACK_PREFIX}/${provider}/callback`;

/** @param {Request} request @param {string} value @param {number} maxAge */
const cookieFor = (request, value, maxAge) =>
  stringifySetCookie({
    name: VENDOR_STATE_COOKIE,
    value,
    path: VENDOR_CALLBACK_PREFIX,
    httpOnly: true,
    sameSite: "lax",
    maxAge,
    secure: new URL(request.url).protocol === "https:"
  });

/** @param {Request} request */
export const clearStateCookie = (request) => cookieFor(request, "", 0);

/** @param {ArrayBuffer | Uint8Array} bytes */
const base64Url = (bytes) =>
  btoa(String.fromCharCode(...new Uint8Array(bytes)))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");

async function pkce() {
  const verifier = base64Url(crypto.getRandomValues(new Uint8Array(32)));
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier));
  return { verifier, challenge: base64Url(digest) };
}

/** @param {Env} env @param {Request} request @param {string} provider
 * @param {{ ownerEmail: string, accessMode: string, reportId?: string, extra?: VendorExtra }} options */
export async function startVendorOAuth(env, request, provider, { ownerEmail, accessMode, reportId = "", extra = {} }) {
  const spec = VENDORS[provider];
  const state = randomToken();
  const { verifier, challenge } = spec.pkce ? await pkce() : { verifier: "", challenge: "" };
  const sealed = await sealJson(
    env,
    {
      provider,
      state,
      verifier,
      ownerEmail,
      accessMode,
      reportId,
      extra,
      expiresAt: Date.now() + STATE_TTL_SECONDS * 1000
    },
    "vendor-oauth-state"
  );
  const url = new URL(spec.authorize(extra));
  const params =
    provider === "amazon"
      ? {
          application_id: String(env.AMAZON_SPAPI_APP_ID || ""),
          state,
          redirect_uri: callbackUrl(request, provider),
          ...(env.AMAZON_SPAPI_DRAFT === "1" ? { version: "beta" } : {})
        }
      : {
          client_id: String(spec.clientId(env) || ""),
          redirect_uri: callbackUrl(request, provider),
          response_type: "code",
          scope: /** @type {string} every vendor but Amazon, handled above, sets a scope */ (spec.scope),
          state,
          ...(spec.pkce ? { code_challenge: challenge, code_challenge_method: "S256" } : {})
        };
  url.search = new URLSearchParams(params).toString();
  return { url: url.toString(), cookie: cookieFor(request, sealed, STATE_TTL_SECONDS) };
}

/** @param {Env} env @param {Request} request @param {string} provider @returns {Promise<VendorStateResult>} */
export async function readVendorState(env, request, provider) {
  const params = new URL(request.url).searchParams;
  /** @type {VendorPendingState | null} */
  let pending;
  try {
    pending = await openJson(env, cookieValue(request, VENDOR_STATE_COOKIE), "vendor-oauth-state");
  } catch {
    pending = null;
  }
  if (
    !pending?.ownerEmail ||
    pending.provider !== provider ||
    Number(pending.expiresAt || 0) < Date.now() ||
    !constantTimeEqual(params.get("state") || "", pending.state || "")
  )
    return { error: "expired" };
  if (params.get("error")) return { error: "denied", pending };
  const code = params.get(VENDORS[provider].codeParam || "code") || "";
  if (!code) return { error: "denied", pending };
  return { pending, code, params };
}

/** @param {Env} env @param {string} provider @param {Record<string, string>} form @param {VendorFetcher} [fetcher]
 * @returns {Promise<VendorTokens>} */
async function tokenCall(env, provider, form, fetcher = vendorFetch) {
  const spec = VENDORS[provider];
  /** @type {Record<string, string>} */
  const headers = { "content-type": "application/x-www-form-urlencoded", accept: "application/json" };
  const body = new URLSearchParams(form);
  if (spec.basicAuth) headers.authorization = `Basic ${btoa(`${spec.clientId(env)}:${spec.clientSecret(env)}`)}`;
  else {
    body.set("client_id", String(spec.clientId(env) || ""));
    if (spec.clientSecret(env)) body.set("client_secret", String(spec.clientSecret(env)));
  }
  let response;
  try {
    response = await fetcher(spec.token, { method: "POST", headers, body: body.toString() });
  } catch {
    throw new VendorError(`${spec.label} didn’t answer in time. Try again.`, 0, "network");
  }
  /** @type {any} the vendor's token response (vendor JSON) */
  const payload = await response.json().catch(() => ({}));
  if (!response.ok || !payload.access_token) {
    const code = String(payload.error || payload.code || "");
    throw new VendorError(
      cleanText(payload.error_description || payload.message || `${spec.label} answered ${response.status}.`, 200),
      response.status,
      code
    );
  }
  return {
    accessToken: String(payload.access_token),
    refreshToken: String(payload.refresh_token || form.refresh_token || ""),
    expiresAt: Date.now() + Math.max(60, Number(payload.expires_in || 3600)) * 1000
  };
}

/** @param {Env} env @param {Request} request @param {string} provider @param {{ code: string, verifier: string }} grant @param {VendorFetcher} [fetcher] */
export function exchangeVendorCode(env, request, provider, { code, verifier }, fetcher = vendorFetch) {
  /** @type {Record<string, string>} */
  const form = { grant_type: "authorization_code", code };
  if (provider !== "amazon") form.redirect_uri = callbackUrl(request, provider);
  if (VENDORS[provider].pkce) form.code_verifier = verifier;
  return tokenCall(env, provider, form, fetcher);
}

/** @param {Env} env @param {string} provider @param {string} refreshToken @param {string} [redirectUri] @param {VendorFetcher} [fetcher] */
export function refreshVendorToken(env, provider, refreshToken, redirectUri = "", fetcher = vendorFetch) {
  /** @type {Record<string, string>} */
  const form = { grant_type: "refresh_token", refresh_token: refreshToken };
  if (VENDORS[provider].sendRedirectOnRefresh && redirectUri) form.redirect_uri = redirectUri;
  return tokenCall(env, provider, form, fetcher);
}

/** @param {unknown} ownerEmail @param {unknown} provider */
export const sealContext = (ownerEmail, provider) => `vendor:${ownerEmail}:${provider}`;

/** @param {Env} env @param {string} ownerEmail @param {string} provider @param {unknown} config @param {string} [label] */
export async function saveVendorConnection(env, ownerEmail, provider, config, label = "") {
  const now = new Date().toISOString();
  await env.WAITLIST_DB.prepare(
    `INSERT INTO vendor_connections (owner_email, provider, config_sealed, label, created_at, updated_at) VALUES (?, ?,
      ?, ?, ?, ?) ON CONFLICT(owner_email, provider) DO UPDATE SET config_sealed = excluded.config_sealed, label =
      excluded.label, updated_at = excluded.updated_at`
  )
    .bind(
      ownerEmail,
      provider,
      await sealJson(env, config, sealContext(ownerEmail, provider)),
      cleanText(label, 120),
      now,
      now
    )
    .run();
}

/** @param {Env} env @param {string} ownerEmail */
export async function listVendorConnections(env, ownerEmail) {
  /** @type {D1Result<{ provider: string, label: string, created_at: string }>} */
  const rows = await env.WAITLIST_DB.prepare(
    `SELECT provider, label, created_at FROM vendor_connections WHERE owner_email = ? ORDER BY provider`
  )
    .bind(ownerEmail)
    .all();
  return Object.fromEntries(
    (rows.results || []).map((row) => [row.provider, { label: row.label, connectedAt: row.created_at }])
  );
}

/** @param {Env} env @param {string} ownerEmail @param {string} provider */
export async function deleteVendorConnection(env, ownerEmail, provider) {
  await env.WAITLIST_DB.prepare(`DELETE FROM vendor_connections WHERE owner_email = ? AND provider = ?`)
    .bind(ownerEmail, provider)
    .run();
}

/** @param {Env} env @param {string} ownerEmail @param {string} provider @param {VendorFetcher} [fetcher]
 * @returns {Promise<any>} the sealed vendor config: tokens plus whatever the provider's connect step stored */
export async function vendorSession(env, ownerEmail, provider, fetcher = vendorFetch) {
  /** @type {{ config_sealed: string, label: string } | null} */
  const row = await env.WAITLIST_DB.prepare(
    `SELECT config_sealed, label FROM vendor_connections WHERE owner_email = ? AND provider = ? LIMIT 1`
  )
    .bind(ownerEmail, provider)
    .first();
  if (!row) return null;
  let config;
  try {
    config = await openJson(env, row.config_sealed, sealContext(ownerEmail, provider));
  } catch {
    throw new VendorError(`Reconnect ${VENDORS[provider].label}. Its saved sign-in can’t be read.`, 401, "reconnect");
  }
  if (config.refreshToken && Number(config.expiresAt || 0) - REFRESH_EARLY_MS < Date.now()) {
    try {
      const fresh = await refreshVendorToken(env, provider, config.refreshToken, "", fetcher);
      config = { ...config, ...fresh };
      await saveVendorConnection(env, ownerEmail, provider, config, row.label);
    } catch (error) {
      if (error instanceof VendorError && error.status >= 400 && error.status < 500)
        throw new VendorError(`Reconnect ${VENDORS[provider].label}. Its sign-in expired.`, 401, "reconnect");
      throw error;
    }
  }
  return config;
}
