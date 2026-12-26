// upstream: https://modelcontextprotocol.io/specification/2025-11-25/basic/authorization (OAuth 2.1, PKCE, RFC 7591, RFC 9728)
import { stringifySetCookie } from "cookie";
import { betaAccessStatus } from "../lib/auth.js";
import { cookieValue, json, jsonNoStore, secureHeaders } from "../lib/http.js";
import { hasAnyPaidPlan } from "../lib/paid-features.js";
import { checkQuotaSet, sha256Hex } from "../lib/security.js";
import { hourWindow, randomHex } from "../lib/text.js";
import { plainPageHtml } from "../lib/plain-page.js";
import { betaLogout } from "./access.js";
import { insertApiToken, randomApiTokenSecret } from "./developer-api.js";
import { CMS_READ_SCOPE, CMS_WRITE_SCOPE } from "../../shared/cms-scopes.js";

/** @typedef {{ id: string, name: string, redirectUris: string[] }} OAuthClient */
/** @typedef {Record<string, string>} AuthorizeParams The authorize request's fields, each a string ("" when missing) */
/** @typedef {{ page: Response, redirect?: undefined, client?: undefined, redirectUri?: undefined } | { redirect: Response, page?: undefined, client?: undefined, redirectUri?: undefined } | { client: OAuthClient, redirectUri: string, page?: undefined, redirect?: undefined }} AuthorizeCheck */
/** @typedef {{ code_hash: string, client_id: string, owner_email: string, redirect_uri: string, code_challenge: string, expires_at: string, scope: string | null, via_sso: number | null }} OAuthCodeRow An oauth_codes row */

export const OAUTH_SCOPE = "seofixkit";
export const MCP_OAUTH_SCOPE = "mcp:oauth";
export const EXTENSION_SCOPE = "extension";
const CODE_TTL_SECONDS = 300;
const PENDING_COOKIE = "sfk_mcp_oauth";
const PENDING_TTL_SECONDS = 1800;
const RESUME_PATH = "/beta/connect-ai";
const MAX_OAUTH_KEYS = 10;
const ACCESS_TOKEN_SECONDS = 60 * 60;
const REFRESH_TOKEN_DAYS = 90;
const EXTENSION_TOKEN_DAYS = 90;
const LOOPBACK = new Set(["localhost", "127.0.0.1", "[::1]"]);

/** @type {Record<string, string>} */
const HTML_ESCAPES = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };

/** @param {unknown} value */
const escapeHtml = (value) => String(value ?? "").replace(/[&<>"']/g, (char) => HTML_ESCAPES[char]);

/** @param {Response} response */
const cors = (response) => {
  response.headers.set("access-control-allow-origin", "*");
  response.headers.set("access-control-allow-methods", "GET, POST, OPTIONS");
  response.headers.set("access-control-allow-headers", "authorization, content-type, mcp-protocol-version");
  response.headers.set("access-control-expose-headers", "www-authenticate");
  return response;
};

/** @param {unknown} value @param {number} [status] */
const oauthJson = (value, status = 200) => {
  const response = cors(json(value, status));
  response.headers.set("cache-control", "no-store");
  return response;
};

/** @param {string} error @param {string} description @param {number} [status] */
const oauthError = (error, description, status = 400) => oauthJson({ error, error_description: description }, status);

/** @param {string} origin */
export const resourceMetadataUrl = (origin) => `${origin}/.well-known/oauth-protected-resource`;

/** @param {Request} request @param {string} [error] */
export function mcpUnauthorized(request, error = "") {
  const origin = new URL(request.url).origin;
  const response = oauthJson(
    {
      error: error ? "invalid_token" : "unauthorized",
      error_description: error
        ? "This API key is invalid or revoked. Sign in again, or create a new key in your SEO Fix Kit account."
        : "Sign in to SEO Fix Kit. Your MCP client opens the sign-in page; or send Authorization: Bearer YOUR_API_KEY."
    },
    401
  );
  response.headers.set(
    "www-authenticate",
    `Bearer resource_metadata="${resourceMetadataUrl(origin)}", scope="${OAUTH_SCOPE}"${error ? ', error="invalid_token"' : ""}`
  );
  return response;
}

/** @param {Request} request @param {Env} env */
export function openAiAppsChallenge(request, env) {
  const token = String(env.OPENAI_APPS_CHALLENGE || "").trim();
  if (!/^[\w.-]{8,200}$/.test(token)) return new Response("Not found", { status: 404, headers: secureHeaders() });
  return new Response(token, {
    headers: secureHeaders({ "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" })
  });
}

export const oauthPreflight = () => cors(new Response(null, { status: 204, headers: secureHeaders() }));

/** @param {Request} request */
export function protectedResourceMetadata(request) {
  const origin = new URL(request.url).origin;
  const response = oauthJson({
    resource: `${origin}/mcp`,
    authorization_servers: [origin],
    scopes_supported: [OAUTH_SCOPE],
    bearer_methods_supported: ["header"],
    resource_name: "SEO Fix Kit",
    resource_documentation: `${origin}/docs/mcp`,
    resource_policy_uri: `${origin}/privacy`,
    resource_tos_uri: `${origin}/terms`
  });
  response.headers.set("cache-control", "public, max-age=3600");
  return response;
}

/** @param {Request} request */
export function authorizationServerMetadata(request) {
  const origin = new URL(request.url).origin;
  const response = oauthJson({
    issuer: origin,
    authorization_endpoint: `${origin}/oauth/authorize`,
    token_endpoint: `${origin}/oauth/token`,
    registration_endpoint: `${origin}/oauth/register`,
    scopes_supported: [OAUTH_SCOPE],
    response_types_supported: ["code"],
    response_modes_supported: ["query"],
    grant_types_supported: ["authorization_code", "refresh_token"],
    token_endpoint_auth_methods_supported: ["none"],
    code_challenge_methods_supported: ["S256"],
    authorization_response_iss_parameter_supported: true,
    service_documentation: `${origin}/docs/mcp`,
    op_policy_uri: `${origin}/privacy`,
    op_tos_uri: `${origin}/terms`
  });
  response.headers.set("cache-control", "public, max-age=3600");
  return response;
}

// upstream: RFC 8252 7.3 - loopback redirects may use any port; RFC 8252 7.1 - private-use URI schemes.
/** @param {unknown} value */
export function allowedRedirectUri(value) {
  const raw = String(value || "");
  if (!raw || raw.length > 500 || /[\s<>"]/.test(raw)) return false;
  let url;
  try {
    url = new URL(raw);
  } catch {
    return false;
  }
  if (url.hash || url.username || url.password) return false;
  if (url.protocol === "https:") return Boolean(url.hostname);
  if (url.protocol === "http:") return LOOPBACK.has(url.hostname);
  return (
    /^[a-z][a-z0-9+.-]*:$/.test(url.protocol) &&
    !/^(javascript|data|file|blob|vbscript|about|ftp|ws|wss):$/.test(url.protocol)
  );
}

/** @param {string} registered @param {string} requested */
export function redirectMatches(registered, requested) {
  if (registered === requested) return true;
  try {
    const left = new URL(registered);
    const right = new URL(requested);
    return (
      left.protocol === "http:" &&
      right.protocol === "http:" &&
      LOOPBACK.has(left.hostname) &&
      left.hostname === right.hostname &&
      left.pathname === right.pathname &&
      left.search === right.search
    );
  } catch {
    return false;
  }
}

/** @param {string} verifier */
export async function pkceS256(verifier) {
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier)));
  return btoa(String.fromCharCode(...digest))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

/** @param {Request} request @returns {Promise<Record<string, unknown>>} the JSON or form body's fields */
async function readForm(request) {
  const type = (request.headers.get("content-type") || "").toLowerCase();
  if (type.includes("application/json")) {
    const data = await request.json().catch(() => null);
    return data && typeof data === "object" ? data : {};
  }
  const text = await request.text().catch(() => "");
  return Object.fromEntries(new URLSearchParams(text));
}

/** @param {Request} request @param {Env} env */
export async function registerClient(request, env) {
  /** @type {{ redirect_uris?: unknown, client_name?: unknown } | null} */
  const data = await request.json().catch(() => null);
  if (!data || typeof data !== "object") return oauthError("invalid_client_metadata", "Send client metadata as JSON.");
  const uris = Array.isArray(data.redirect_uris) ? data.redirect_uris.map(String) : [];
  if (!uris.length || uris.length > 10 || !uris.every(allowedRedirectUri)) {
    return oauthError(
      "invalid_redirect_uri",
      "redirect_uris must be 1 to 10 https URLs, http loopback URLs, or an app's own scheme."
    );
  }
  const ip = request.headers.get("cf-connecting-ip") || "unknown";
  const hour = hourWindow(new Date());
  const limited = await checkQuotaSet(env, [
    {
      bucket: `oauth-register:${hour.key}:${await sha256Hex(ip)}`,
      limit: 30,
      windowStart: hour.key,
      resetAt: hour.resetAt,
      error: "Too many client registrations from this network. Try again in an hour."
    }
  ]);
  if (!limited.ok) return oauthError("temporarily_unavailable", limited.error, 429);
  const clientName =
    String(data.client_name || "")
      .replace(/[\u0000-\u001f<>]/g, "")
      .trim()
      .slice(0, 80) || "MCP client";
  const id = `mcp_${randomHex(16)}`;
  const now = new Date();
  await env.WAITLIST_DB.prepare(
    `INSERT INTO oauth_clients (id, client_name, redirect_uris_json, created_at) VALUES (?, ?, ?, ?)`
  )
    .bind(id, clientName, JSON.stringify(uris), now.toISOString())
    .run();
  return oauthJson(
    {
      client_id: id,
      client_id_issued_at: Math.floor(now.getTime() / 1000),
      client_name: clientName,
      redirect_uris: uris,
      grant_types: ["authorization_code", "refresh_token"],
      response_types: ["code"],
      token_endpoint_auth_method: "none",
      scope: OAUTH_SCOPE
    },
    201
  );
}

/** @param {Env} env @param {unknown} clientId @returns {Promise<OAuthClient | null>} */
async function loadClient(env, clientId) {
  if (!/^mcp_[a-f0-9]{32}$/.test(String(clientId || ""))) return null;
  /** @type {{ id: string, client_name: string, redirect_uris_json: string } | null} */
  const row = await env.WAITLIST_DB.prepare(`SELECT * FROM oauth_clients WHERE id = ? LIMIT 1`).bind(clientId).first();
  if (!row) return null;
  let redirectUris;
  try {
    redirectUris = JSON.parse(row.redirect_uris_json);
  } catch {
    redirectUris = [];
  }
  return { id: row.id, name: row.client_name, redirectUris: Array.isArray(redirectUris) ? redirectUris : [] };
}

/** @param {{ scope?: unknown }} params */
const isExtension = (params) =>
  String(params.scope || "")
    .split(" ")
    .includes(EXTENSION_SCOPE);

const AUTHORIZE_KEYS = [
  "response_type",
  "client_id",
  "redirect_uri",
  "state",
  "code_challenge",
  "code_challenge_method",
  "scope",
  "resource"
];

/** @param {string} title @param {string} bodyHtml @param {{ status?: number, formTarget?: string }} [options] */
function htmlPage(title, bodyHtml, { status = 200, formTarget = "" } = {}) {
  const headers = secureHeaders({
    "content-type": "text/html; charset=utf-8",
    "cache-control": "no-store",
    "x-robots-tag": "noindex, nofollow",
    "referrer-policy": "no-referrer"
  });
  if (formTarget) {
    headers.set(
      "content-security-policy",
      (headers.get("content-security-policy") || "").replace(/form-action [^;]+/, `form-action 'self' ${formTarget}`)
    );
  }
  const page = plainPageHtml({ title, body: bodyHtml });
  return new Response(page, { status, headers });
}

/** @param {string} message @param {number} [status] @param {{ scope?: unknown }} [params] */
const errorPage = (message, status = 400, params = {}) =>
  htmlPage(
    "Sign-in problem",
    `<h1>This sign-in link doesn't work</h1><p>${escapeHtml(message)}</p><p class="small">Start again from ${isExtension(params) ? "the SEO Fix Kit extension in Chrome" : "the app you were connecting"}.</p><div class="row"><a class="button secondary" href="mailto:support@seofixkit.com?subject=Sign-in%20problem">Contact support</a><a class="button primary" href="/beta">Go to SEO Fix Kit</a></div>`,
    { status }
  );

/** @param {string} target @param {Record<string, string>} params */
function redirectWithParams(target, params) {
  const url = new URL(target);
  for (const [key, value] of Object.entries(params)) if (value) url.searchParams.set(key, value);
  return new Response(null, {
    status: 303,
    headers: secureHeaders({ location: url.toString(), "cache-control": "no-store", "referrer-policy": "no-referrer" })
  });
}

/** @param {Env} env @param {AuthorizeParams} params @param {string} origin @returns {Promise<AuthorizeCheck>} */
async function validateAuthorize(env, params, origin) {
  const client = await loadClient(env, params.client_id);
  if (!client) {
    const message = String(params.client_id || "").trim()
      ? "SEO Fix Kit doesn't recognise the app in this link."
      : "This sign-in link is missing the app's details.";
    return { page: errorPage(message, 400, params) };
  }
  const redirectUri = String(params.redirect_uri || (client.redirectUris.length === 1 ? client.redirectUris[0] : ""));
  if (!client.redirectUris.some((registered) => redirectMatches(registered, redirectUri))) {
    return { page: errorPage("The app's return address doesn't match the one it registered.", 400, params) };
  }
  /** @param {string} error @param {string} description */
  const fail = (error, description) => ({
    redirect: redirectWithParams(redirectUri, {
      error,
      error_description: description,
      state: params.state,
      iss: origin
    })
  });
  if (params.response_type !== "code")
    return fail("unsupported_response_type", "Only response_type=code is supported.");
  if (!/^[A-Za-z0-9_-]{43,128}$/.test(String(params.code_challenge || "")) || params.code_challenge_method !== "S256") {
    return fail("invalid_request", "PKCE with code_challenge_method=S256 is required.");
  }
  return { client, redirectUri };
}

/** @param {URLSearchParams | Record<string, unknown>} source @returns {AuthorizeParams} */
function authorizeParams(source) {
  const fields =
    /** @type {Record<string, unknown> & { get?: (key: string) => string | null }} a URLSearchParams answers get, a parsed form answers by key */ (
      source
    );
  return Object.fromEntries(
    AUTHORIZE_KEYS.map((key) => [key, String((typeof fields.get === "function" ? fields.get(key) : fields[key]) ?? "")])
  );
}

const APP_NAME_LIMIT = 40;

/** @param {string} value */
export function connectingAppName(value) {
  const name = String(value || "")
    .replace(/[\p{C}\s]+/gu, " ")
    .trim();
  if (name.length <= APP_NAME_LIMIT) return name;
  const cut = name.slice(0, APP_NAME_LIMIT - 1);
  const boundary = Math.max(cut.lastIndexOf(" "), cut.lastIndexOf("-"));
  const kept = boundary >= 12 ? cut.slice(0, boundary) : cut;
  return `${kept.replace(/[\s,;:.(\-–—_/]+$/u, "")}…`;
}

/** @param {Request} request
 * @param {Env} env
 */
export async function pendingAuthorize(request, env) {
  const saved = cookieValue(request, PENDING_COOKIE);
  const none = () => jsonNoStore({ pending: false, app: "" });
  if (!saved || !/^[\w%.~=&+*-]+$/.test(saved)) return none();
  const params = authorizeParams(new URLSearchParams(saved));
  const checked = await validateAuthorize(env, params, new URL(request.url).origin);
  if (!checked.client || checked.page || checked.redirect) return none();
  return jsonNoStore({
    pending: true,
    app: isExtension(params) ? "the Chrome extension" : connectingAppName(checked.client.name)
  });
}

/** @param {Request} request @param {AuthorizeParams} params @param {URL} url */
function signInHandoff(request, params, url) {
  const query = new URLSearchParams(Object.entries(params).filter(([, value]) => value)).toString();
  if (!url.searchParams.has("hop")) {
    const next = `/oauth/authorize?${query}&hop=1`;
    return htmlPage(
      "Signing in",
      `<h1>Opening SEO Fix Kit…</h1><p><a href="${escapeHtml(next)}">Continue</a></p><meta http-equiv="refresh" content="0;url=${escapeHtml(next)}">`
    );
  }
  const headers = secureHeaders({ location: RESUME_PATH, "cache-control": "no-store" });
  headers.append(
    "set-cookie",
    stringifySetCookie({
      name: PENDING_COOKIE,
      value: query,
      path: "/",
      httpOnly: true,
      sameSite: "lax",
      maxAge: PENDING_TTL_SECONDS,
      secure: true
    })
  );
  return new Response(null, { status: 303, headers });
}

const TEAMMATE_MESSAGE =
  "Only the workspace owner can connect apps to this workspace. Ask the owner to connect it, or switch to your own workspace and try again.";

/** @param {Request} request @param {Env} env */
export async function authorizePage(request, env) {
  const url = new URL(request.url);
  const params = authorizeParams(url.searchParams);
  const checked = await validateAuthorize(env, params, url.origin);
  if (checked.page) return checked.page;
  if (checked.redirect) return checked.redirect;
  const access = await betaAccessStatus(request, env);
  if (access.code === "TEAM_ROLE") return errorPage(TEAMMATE_MESSAGE, 403, params);
  if (!access.ok) return signInHandoff(request, params, url);
  const paid = await hasAnyPaidPlan(env, access.ownerEmail, access);
  const target = new URL(checked.redirectUri);
  const returnsTo =
    target.protocol === "http:" || target.protocol === "https:"
      ? target.host
      : `the ${target.protocol.slice(0, -1)} app`;
  const formTarget = target.protocol === "http:" || target.protocol === "https:" ? target.origin : target.protocol;
  const hidden = Object.entries(params)
    .map(([key, value]) => `<input type="hidden" name="${key}" value="${escapeHtml(value)}">`)
    .join("");
  const cancel = new URL(checked.redirectUri);
  cancel.searchParams.set("error", "access_denied");
  if (params.state) cancel.searchParams.set("state", params.state);
  cancel.searchParams.set("iss", url.origin);
  const extension = isExtension(params);
  const signedInAs = `<p class="who">Signed in as <strong>${escapeHtml(access.ownerEmail)}</strong>. <button class="link" type="submit" form="switch-account">Not you? Use another account</button></p>`;
  const abilities = extension
    ? "<li>show the open problems, assignee and 28-day clicks for the page you're viewing</li><li>approve AI fixes and re-check that page</li>"
    : "<li>check pages and run audits of your verified sites</li><li>read your sites, reports, problems, fixes and big crawls, and your connected Search Console and Bing data</li><li>make the same changes you can make in your account, such as fixes, site settings and posts</li><li>change titles, descriptions and redirects on the sites you connected, each of which you can undo</li>";
  const response = htmlPage(
    extension ? "Connect the Chrome extension" : "Connect your AI assistant",
    `${
      extension
        ? `<h1>Connect the Chrome extension?</h1>
${signedInAs}
<p>An extension that calls itself "${escapeHtml(checked.client.name)}" wants to connect. Only allow it if you just clicked Connect account in the extension. It will be able to:</p>`
        : `<h1>Connect ${escapeHtml(checked.client.name)} to SEO Fix Kit?</h1>
${signedInAs}
<p>This app returns to <strong>${escapeHtml(returnsTo)}</strong>. Only allow it if you started this. It will be able to:</p>`
    }
<ul>${abilities}</ul>
${paid ? "" : `<p class="small">You're not on a paid plan yet, so it gets previews: scores and problem counts. <a href="/pricing">See plans</a></p>`}
<form id="switch-account" method="post" action="/oauth/authorize/switch-account">${hidden}</form>
<form method="post" action="/oauth/authorize">${hidden}${
      extension
        ? ""
        : '<p class="small"><label><input type="checkbox" name="cms_read_only" value="1"> Read-only (can\'t change connected sites)</label></p>'
    }<div class="row"><a class="button secondary" href="${escapeHtml(cancel.toString())}">Cancel</a><button type="submit">Allow</button></div></form>
<p class="small">Disconnect any time under <a href="/beta/developers">Developer API</a> in your account.${extension ? ` Extension ID: ${escapeHtml(returnsTo.split(".")[0])}.` : ""}</p>`,
    { formTarget }
  );
  response.headers.append(
    "set-cookie",
    stringifySetCookie({
      name: PENDING_COOKIE,
      value: "",
      path: "/",
      httpOnly: true,
      sameSite: "lax",
      maxAge: 0,
      secure: true
    })
  );
  return response;
}

/** @param {Request} request
 * @param {URL} url the request's own URL
 * @returns {boolean} true only when the browser says the form came from this origin: a matching Origin header, or, when a browser leaves Origin out, Sec-Fetch-Site same-origin */
export function sentFromOwnPage(request, url) {
  const origin = request.headers.get("origin");
  if (origin) return origin === url.origin;
  return request.headers.get("sec-fetch-site") === "same-origin";
}

/** @param {Request} request @param {Env} env */
export async function switchAuthorizeAccount(request, env) {
  const url = new URL(request.url);
  if (!sentFromOwnPage(request, url)) return errorPage("This form must be sent from SEO Fix Kit.", 403);
  const params = authorizeParams(await readForm(request));
  const checked = await validateAuthorize(env, params, url.origin);
  if (checked.page) return checked.page;
  if (checked.redirect) return checked.redirect;
  const signedOut = await betaLogout(request, env);
  const query = new URLSearchParams(Object.entries(params).filter(([, value]) => value)).toString();
  const headers = secureHeaders({ location: RESUME_PATH, "cache-control": "no-store" });
  for (const cookie of signedOut.headers.getSetCookie()) headers.append("set-cookie", cookie);
  headers.append(
    "set-cookie",
    stringifySetCookie({
      name: PENDING_COOKIE,
      value: query,
      path: "/",
      httpOnly: true,
      sameSite: "lax",
      maxAge: PENDING_TTL_SECONDS,
      secure: true
    })
  );
  return new Response(null, { status: 303, headers });
}

/** @param {Request} request */
export function resumeAuthorize(request) {
  const saved = cookieValue(request, PENDING_COOKIE);
  const target = saved && /^[\w%.~=&+*-]+$/.test(saved) ? `/oauth/authorize?${saved}&hop=1` : "/beta";
  return new Response(null, { status: 303, headers: secureHeaders({ location: target, "cache-control": "no-store" }) });
}

/** @param {Request} request @param {Env} env */
export async function approveAuthorize(request, env) {
  const url = new URL(request.url);
  if (!sentFromOwnPage(request, url)) return errorPage("This form must be sent from SEO Fix Kit.", 403);
  const form = await readForm(request);
  const params = authorizeParams(form);
  const checked = await validateAuthorize(env, params, url.origin);
  if (checked.page) return checked.page;
  if (checked.redirect) return checked.redirect;
  const access = await betaAccessStatus(request, env);
  if (access.code === "TEAM_ROLE") return errorPage(TEAMMATE_MESSAGE, 403, params);
  if (!access.ok) return signInHandoff(request, params, url);
  const code = randomHex(32);
  await env.WAITLIST_DB.prepare(
    `INSERT INTO oauth_codes (code_hash, client_id, owner_email, redirect_uri, code_challenge, expires_at, scope,
      via_sso) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  )
    .bind(
      await sha256Hex(code),
      checked.client.id,
      access.ownerEmail,
      checked.redirectUri,
      params.code_challenge,
      new Date(Date.now() + CODE_TTL_SECONDS * 1000).toISOString(),
      isExtension(params) ? EXTENSION_SCOPE : String(form.cms_read_only || "") === "1" ? CMS_READ_SCOPE : null,
      access.signInMethod === "sso" ? 1 : 0
    )
    .run();
  return redirectWithParams(checked.redirectUri, { code, state: params.state, iss: url.origin });
}

/** @param {string | null | undefined} granted the scope saved on the code or refresh token */
const mcpScopes = (granted) => (granted === CMS_READ_SCOPE ? [MCP_OAUTH_SCOPE] : [MCP_OAUTH_SCOPE, CMS_WRITE_SCOPE]);
const refreshExpiry = () => new Date(Date.now() + REFRESH_TOKEN_DAYS * 86_400_000).toISOString();
const accessExpiry = () => new Date(Date.now() + ACCESS_TOKEN_SECONDS * 1000).toISOString();
const newRefreshToken = () => `sfk_refresh_${randomHex(32)}`;

/** @param {Request} request @param {Env} env */
export async function exchangeToken(request, env) {
  const form = await readForm(request);
  if (form.grant_type === "refresh_token") return refreshAccessToken(env, form);
  if (form.grant_type !== "authorization_code") {
    return oauthError("unsupported_grant_type", "Only authorization_code and refresh_token grants are supported.");
  }
  const code = String(form.code || "");
  const verifier = String(form.code_verifier || "");
  if (!/^[a-f0-9]{64}$/.test(code) || !/^[A-Za-z0-9._~-]{43,128}$/.test(verifier)) {
    return oauthError("invalid_grant", "The code or code_verifier is missing or malformed.");
  }
  const codeHash = await sha256Hex(code);
  const now = new Date().toISOString();
  const spent = await env.WAITLIST_DB.prepare(
    `UPDATE oauth_codes SET used_at = ? WHERE code_hash = ? AND used_at IS NULL AND expires_at > ?`
  )
    .bind(now, codeHash, now)
    .run();
  if (Number(spent?.meta?.changes || 0) !== 1)
    return oauthError("invalid_grant", "This code expired or was already used.");
  /** @type {OAuthCodeRow | null} */
  const row = await env.WAITLIST_DB.prepare(`SELECT * FROM oauth_codes WHERE code_hash = ? LIMIT 1`)
    .bind(codeHash)
    .first();
  if (
    !row ||
    (form.client_id && form.client_id !== row.client_id) ||
    (form.redirect_uri && form.redirect_uri !== row.redirect_uri) ||
    (await pkceS256(verifier)) !== row.code_challenge
  ) {
    return oauthError("invalid_grant", "The code does not match this client, return address or code_verifier.");
  }
  const client = await loadClient(env, row.client_id);
  const extension = row.scope === EXTENSION_SCOPE;
  const tokenScope = extension ? EXTENSION_SCOPE : MCP_OAUTH_SCOPE;
  const label = `${client?.name || "MCP client"} (sign-in)`.slice(0, 80);
  const viaSso = Number(row.via_sso) === 1;
  const issued = extension
    ? await insertApiToken(env, row.owner_email, label, [EXTENSION_SCOPE], {
        only: true,
        viaSso,
        expiresInDays: EXTENSION_TOKEN_DAYS
      })
    : await insertApiToken(env, row.owner_email, label, mcpScopes(row.scope), {
        viaSso,
        expiresInSeconds: ACCESS_TOKEN_SECONDS
      });
  const refreshToken = extension ? "" : newRefreshToken();
  await env.WAITLIST_DB.prepare(
    `UPDATE api_tokens SET oauth_client_id = ?, refresh_hash = ?, refresh_expires_at = ? WHERE id = ?`
  )
    .bind(
      row.client_id,
      refreshToken ? await sha256Hex(refreshToken) : null,
      refreshToken ? refreshExpiry() : null,
      issued.row.id
    )
    .run();
  await env.WAITLIST_DB.prepare(
    `UPDATE api_tokens SET status = 'revoked', revoked_at = ?, updated_at = ? WHERE id IN (SELECT id FROM api_tokens
      WHERE owner_email = ? AND status = 'active' AND scopes_json LIKE '%"${tokenScope}"%' ORDER BY created_at
      DESC LIMIT -1 OFFSET ${MAX_OAUTH_KEYS})`
  )
    .bind(now, now, row.owner_email)
    .run();
  return oauthJson({
    access_token: issued.tokenSecret,
    token_type: "Bearer",
    expires_in: extension ? EXTENSION_TOKEN_DAYS * 86_400 : ACCESS_TOKEN_SECONDS,
    ...(refreshToken ? { refresh_token: refreshToken } : {}),
    scope: extension ? EXTENSION_SCOPE : OAUTH_SCOPE
  });
}

/** @param {Env} env worker env
 * @param {Record<string, unknown>} form the token request: refresh_token, and client_id when the client sends it
 * @returns {Promise<Response>} a new access token and a new refresh token; the one sent is spent, and sending a spent one again revokes the connection */
async function refreshAccessToken(env, form) {
  const presented = String(form.refresh_token || "");
  if (!/^sfk_refresh_[a-f0-9]{64}$/.test(presented))
    return oauthError("invalid_grant", "The refresh_token is missing or malformed.");
  const presentedHash = await sha256Hex(presented);
  const now = new Date().toISOString();
  /** @type {{ id: string, oauth_client_id: string | null, refresh_expires_at: string | null } | null} */
  const row = await env.WAITLIST_DB.prepare(
    `SELECT id, oauth_client_id, refresh_expires_at FROM api_tokens WHERE refresh_hash = ? AND status = 'active'
      AND revoked_at IS NULL LIMIT 1`
  )
    .bind(presentedHash)
    .first();
  if (!row) {
    await env.WAITLIST_DB.prepare(
      `UPDATE api_tokens SET status = 'revoked', revoked_at = ?, updated_at = ?, refresh_hash = NULL WHERE
        refresh_prev_hash = ? AND status = 'active'`
    )
      .bind(now, now, presentedHash)
      .run();
    return oauthError("invalid_grant", "This refresh token expired, was revoked or was already used. Sign in again.");
  }
  if (form.client_id && form.client_id !== row.oauth_client_id)
    return oauthError("invalid_grant", "This refresh token belongs to a different client.");
  if (!row.refresh_expires_at || row.refresh_expires_at <= now)
    return oauthError("invalid_grant", "This refresh token expired. Sign in again.");
  const accessToken = randomApiTokenSecret();
  const refreshToken = newRefreshToken();
  const rotated = await env.WAITLIST_DB.prepare(
    `UPDATE api_tokens SET token_hash = ?, token_prefix = ?, expires_at = ?, refresh_hash = ?, refresh_prev_hash = ?,
      refresh_expires_at = ?, updated_at = ? WHERE id = ? AND refresh_hash = ? AND status = 'active'`
  )
    .bind(
      await sha256Hex(accessToken),
      `${accessToken.slice(0, 12)}...${accessToken.slice(-4)}`,
      accessExpiry(),
      await sha256Hex(refreshToken),
      presentedHash,
      refreshExpiry(),
      now,
      row.id,
      presentedHash
    )
    .run();
  if (Number(rotated?.meta?.changes || 0) !== 1)
    return oauthError("invalid_grant", "This refresh token was already used. Sign in again.");
  return oauthJson({
    access_token: accessToken,
    token_type: "Bearer",
    expires_in: ACCESS_TOKEN_SECONDS,
    refresh_token: refreshToken,
    scope: OAUTH_SCOPE
  });
}
