import { getPath } from "hono/utils/url";
import { recordAccessEvent } from "./access-events.js";
import { isFounderEmail } from "./founder-access.js";
import { MCP_TOOL_HEADER, recordProductEvent } from "./product-events.js";
import { stringifySetCookie } from "cookie";
import { cookieValue, json, jsonNoStore } from "./http.js";
import { apiRateLimits, mcpInnerRequests, spendApiKeyMinute, spendApiKeyUnit } from "./api-key-caps.js";
import {
  checkQuotaSet,
  constantTimeEqual,
  randomToken,
  requestIpHash,
  sha256Hex,
  requestNetworkHash
} from "./security.js";
import { siteClaimInstructions, siteClaimResponse } from "./serializers.js";
import { cleanAccessMode, cleanText, hourWindow, isSafeUuid, isoSecondsFromNow, safeHostname } from "./text.js";
import { body, optionalEmail, parseJsonBody, text } from "./validation.js";
import { teamAccessDecision } from "../../shared/team-access.js";
import { effectiveSignIn, passkeyGateFor } from "./workspace-security.js";
import { READ_ONLY_SCOPE, readOnlyKeyAllows } from "../../shared/read-only-keys.js";
import {
  CMS_READ_SCOPE,
  CMS_SCOPE_MESSAGES,
  CMS_WRITE_SCOPE,
  cmsScopeFor,
  scopesAllowCms
} from "../../shared/cms-scopes.js";
import { ipAccessStatus } from "./ip-allowlist.js";
import { SSO_SESSION_METHODS, ssoRequiredForEmail } from "./sso-required.js";
import { memberHostsFor, siteScopeBlock } from "./team-sites.js";
import { workspaceSeats } from "./team-seats.js";
import { adminIdentityRequired, verifiedAdminIdentity } from "./admin-identity.js";

const AdminSessionBody = body({ token: text(4096), email: optionalEmail() });

// upstream: OWASP ASVS 5.0 V3.3.1 - over HTTPS session cookies carry the __Host-/__Secure- prefix; plain names stay for local http.
const SESSION_COOKIE = "sfk_beta_session";
const SECURE_SESSION_COOKIE = "__Host-sfk_session";

const ADMIN_SESSION_COOKIE = "sfk_admin_session";
const SECURE_ADMIN_SESSION_COOKIE = "__Secure-sfk_admin_session";

/** @typedef {{ token_hash: string, owner_email: string, invite_id: string | null, access_mode: string | null, expires_at: string, revoked_at: string | null, workspace_owner: string | null, last_seen_at: string | null, sign_in_method: string | null, passkey_id: string | null }} BetaSessionRow A beta_sessions row, as betaAccessStatus reads it */
/** @typedef {{ id: string, owner_email: string, token_hash: string, status: string, scopes_json: string, monthly_limit: number | null, last_used_at: string | null, expires_at: string | null, created_via_sso: number | null }} ApiTokenRow An api_tokens row, as apiAccessStatus reads it */
/** @typedef {{ actor_email: string, expires_at: string, revoked_at: string | null, verified_by: string | null }} AdminSessionRow An admin_sessions row */
/** @typedef {{ id: string, role: string }} MembershipRow */
/** @typedef {{ ok: false, status: number, error: string, code?: string, resetAt?: string, retryAfter?: number }} ApiAccessDenied */
/** @typedef {{ ok: false, status: number, error: string, code?: string, resetAt?: string, actorEmail?: string }} AdminAccessDenied */
/** @typedef {{ ok: true, ownerEmail: string, accessMode: "api", sessionHash: string, apiTokenId: string, readOnly: boolean, cms: { read: boolean, write: boolean } }} ApiAccess A request signed with a live API key */
/** @typedef {{ ok: true, actorEmail: string, verifiedBy: string }} AdminAccess */

/** @param {Request} request */
const sessionCookieName = (request) => (isHttps(request) ? SECURE_SESSION_COOKIE : SESSION_COOKIE);
/** @param {Request} request */
const adminCookieName = (request) => (isHttps(request) ? SECURE_ADMIN_SESSION_COOKIE : ADMIN_SESSION_COOKIE);
/** @param {Request} request */
const adminSessionToken = (request) =>
  cookieValue(request, SECURE_ADMIN_SESSION_COOKIE) || cookieValue(request, ADMIN_SESSION_COOKIE);

const BETA_SESSION_TTL_SECONDS = 60 * 60 * 24 * 7;

const ADMIN_SESSION_TTL_SECONDS = 60 * 60 * 2;

const ADMIN_IDENTITY_REQUIRED_ERROR =
  "Sign in to your own account with a passkey or an email link in this browser, then unlock admin again.";

/** @type {WeakMap<Request, string>} how the admin acting on a request was verified, for its audit rows */
const adminVerifiedBy = new WeakMap();

/** @param {Request} request
 * @param {string} [claimed] */
const claimedActor = (request, claimed = "") =>
  claimed || cleanText(request.headers.get("cf-access-authenticated-user-email") || "", 254);

/** @param {Request} request @param {Env} env */
async function createAdminSession(request, env) {
  const parsed = await parseJsonBody(request, AdminSessionBody);
  if (parsed.error) return jsonNoStore(parsed.error, 400);
  const expected = String(env.ADMIN_EXPORT_TOKEN || "");
  const provided = parsed.data.token;
  const identity = await verifiedAdminIdentity(request, env, betaSessionTokenFromRequest(request));
  const actorEmail = identity?.email || "unverified-admin";
  const claimed = claimedActor(request, parsed.data.email);
  const claimNote = claimed && claimed !== actorEmail ? `claimed ${claimed}` : "";
  if (identity) adminVerifiedBy.set(request, identity.verifiedBy);
  if (!expected || !constantTimeEqual(provided, expected)) {
    const quota = await adminFailureQuotaStatus(request, env);
    await logAdminAction(request, env, "create-admin-session", false, actorEmail, claimNote);
    return jsonNoStore(
      {
        error: quota.ok ? "Unauthorized" : quota.error,
        ...(!quota.ok && quota.resetAt ? { resetAt: quota.resetAt } : {})
      },
      quota.ok ? 401 : 429
    );
  }
  if (!identity && adminIdentityRequired(env)) {
    await logAdminAction(request, env, "create-admin-session", false, actorEmail, claimNote || "no verified identity");
    return jsonNoStore({ error: ADMIN_IDENTITY_REQUIRED_ERROR, code: "ADMIN_IDENTITY_REQUIRED" }, 403);
  }

  const token = randomToken();
  const tokenHash = await sha256Hex(token);
  const now = new Date().toISOString();
  const expiresAt = isoSecondsFromNow(ADMIN_SESSION_TTL_SECONDS);
  const verifiedBy = identity?.verifiedBy || "";
  await env.WAITLIST_DB.prepare(
    `INSERT INTO admin_sessions (token_hash, actor_email, created_at, expires_at, last_seen_at, revoked_at, ip_hash,
      user_agent, verified_by) VALUES (?, ?, ?, ?, ?, NULL, ?, ?, ?)`
  )
    .bind(
      tokenHash,
      actorEmail,
      now,
      expiresAt,
      now,
      await requestIpHash(request),
      cleanText(request.headers.get("user-agent") || "", 500),
      verifiedBy
    )
    .run();
  await logAdminAction(request, env, "create-admin-session", true, actorEmail, claimNote);
  const response = jsonNoStore({ ok: true, actorEmail, verifiedBy, expiresAt });
  response.headers.append("set-cookie", adminSessionCookie(request, token, ADMIN_SESSION_TTL_SECONDS));
  return response;
}

/** @param {Request} request @param {Env} env */
async function revokeAdminSession(request, env) {
  const token = adminSessionToken(request);
  if (token) {
    await env.WAITLIST_DB.prepare(`UPDATE admin_sessions SET revoked_at = ?, last_seen_at = ? WHERE token_hash = ?`)
      .bind(new Date().toISOString(), new Date().toISOString(), await sha256Hex(token))
      .run();
  }
  const response = jsonNoStore({ ok: true });
  response.headers.append(
    "set-cookie",
    stringifySetCookie({
      name: adminCookieName(request),
      value: "",
      path: "/admin",
      httpOnly: true,
      sameSite: "strict",
      maxAge: 0,
      secure: isHttps(request)
    })
  );
  return response;
}

/** @param {Env} env @param {{ ownerEmail: string, accessMode?: unknown }} access @param {string} targetUrl @param {{ allowLite?: boolean }} [options] */
async function auditAuthorizationStatus(env, access, targetUrl, { allowLite = false } = {}) {
  if (access.accessMode === "founder-override") return { ok: true };
  const host = safeHostname(targetUrl);
  if (!host) return { ok: false, status: 400, error: "Enter a valid public website URL." };
  const siblingHost = host.startsWith("www.") ? host.slice(4) : `www.${host}`;
  /** @type {{ id: string, host: string, status: string, verified_at: string | null } | null} */
  const row = await env.WAITLIST_DB.prepare(
    `SELECT id, host, status, verified_at FROM site_claims WHERE owner_email = ? AND host IN (?, ?) AND status =
      'verified' AND revoked_at IS NULL LIMIT 1`
  )
    .bind(access.ownerEmail, host, siblingHost)
    .first();
  if (row?.id) return { ok: true, site: siteClaimResponse(row) };
  const proved = await claimFromConnectedAccount(env, access.ownerEmail, host, siblingHost);
  if (proved) return { ok: true, site: siteClaimResponse(proved) };
  if (allowLite) return { ok: true, lite: true };
  return {
    ok: false,
    status: 403,
    code: "SITE_VERIFICATION_REQUIRED",
    error: `Verify ${host} to run a full audit. Until then, you can run a Quick check (up to 10 pages, with no competitors, keywords or extraction rules) without verification.`,
    site: siteClaimInstructions({ host, verification_token: "" })
  };
}

const HOST_UNBOUND_PROVIDERS = ["contentful", "sanity", "strapi", "storyblok", "payload", "datocms"];

/** @param {Env} env @param {string} ownerEmail @param {string[]} hosts */
async function ownershipProof(env, ownerEmail, hosts) {
  const marks = hosts.map(() => "?").join(", ");
  /** @type {{ host: string | null } | null} */
  const google = await env.WAITLIST_DB.prepare(
    `SELECT l.target_host AS host FROM google_site_links l JOIN google_connections c ON c.owner_email = l.owner_email
      AND c.status = 'active' WHERE l.owner_email = ? AND l.target_host IN (${marks}) AND l.gsc_site_url != '' LIMIT 1`
  )
    .bind(ownerEmail, ...hosts)
    .first();
  if (google?.host) return { host: String(google.host), method: "search-console" };
  /** @type {{ host: string | null, provider: string } | null} */
  const cms = await env.WAITLIST_DB.prepare(
    `SELECT site_host AS host, provider FROM fix_connections WHERE owner_email = ? AND site_host IN (${marks})
      AND provider NOT IN (${HOST_UNBOUND_PROVIDERS.map(() => "?").join(", ")}) LIMIT 1`
  )
    .bind(ownerEmail, ...hosts, ...HOST_UNBOUND_PROVIDERS)
    .first();
  if (cms?.host) return { host: String(cms.host), method: `cms-${cms.provider}` };
  return null;
}

/** @param {Env} env @param {string} ownerEmail @param {string} host @param {string} siblingHost */
async function claimFromConnectedAccount(env, ownerEmail, host, siblingHost) {
  const proof = await ownershipProof(env, ownerEmail, [host, siblingHost]);
  if (!proof) return null;
  const now = new Date().toISOString();
  /** @type {{ id: string } | null} */
  const pending = await env.WAITLIST_DB.prepare(
    `SELECT id FROM site_claims WHERE owner_email = ? AND host IN (?, ?) AND revoked_at IS NULL ORDER BY created_at DESC LIMIT 1`
  )
    .bind(ownerEmail, host, siblingHost)
    .first();
  const id = pending?.id || crypto.randomUUID();
  if (pending?.id) {
    await env.WAITLIST_DB.prepare(
      `UPDATE site_claims SET status = 'verified', verification_method = ?, verified_at = COALESCE(verified_at, ?),
        last_checked_at = ?, updated_at = ? WHERE id = ?`
    )
      .bind(proof.method, now, now, now, id)
      .run();
  } else {
    await env.WAITLIST_DB.prepare(
      `INSERT INTO site_claims (id, owner_email, host, verification_token, status, verification_method, created_at,
        updated_at, verified_at, last_checked_at) VALUES (?, ?, ?, ?, 'verified', ?, ?, ?, ?, ?)`
    )
      .bind(id, ownerEmail, host, randomToken(), proof.method, now, now, now, now)
      .run();
  }
  /** @type {import("./serializers.js").SiteClaimRow | null} */
  const claim = await env.WAITLIST_DB.prepare(`SELECT * FROM site_claims WHERE id = ? LIMIT 1`).bind(id).first();
  return claim;
}

/** @param {Request} request */
function bearerToken(request) {
  const auth = request.headers.get("authorization") || "";
  return auth.toLowerCase().startsWith("bearer ") ? auth.slice(7).trim() : "";
}

/** @param {Request} request @param {Env} env */
function isAdminAuthorized(request, env) {
  const expected = String(env.ADMIN_EXPORT_TOKEN || "");
  return Boolean(expected) && constantTimeEqual(bearerToken(request), expected);
}

const grantedAccess = new WeakMap();

/** @param {Request} request @param {unknown} access the access object betaAccessStatus hands back for this request */
function grantAccess(request, access) {
  grantedAccess.set(request, access);
  return request;
}

/** @param {Request} request env stays untyped until worker/routes/cms-fixes.js stops declaring its env as object */
async function betaAccessStatus(request, env) {
  const granted = grantedAccess.get(request);
  if (granted) return granted;
  const token = betaSessionTokenFromRequest(request);
  if (!token)
    return {
      ok: false,
      status: 401,
      code: "SIGNED_OUT",
      error: "Sign in to continue. This browser has no active session."
    };

  const tokenHash = await sha256Hex(token);
  const now = new Date().toISOString();
  /** @type {BetaSessionRow | null} */
  const row = await env.WAITLIST_DB.prepare(
    `SELECT token_hash, owner_email, invite_id, access_mode, expires_at, revoked_at, workspace_owner, last_seen_at,
      sign_in_method, passkey_id FROM beta_sessions WHERE token_hash = ? LIMIT 1`
  )
    .bind(tokenHash)
    .first();

  if (!row?.token_hash || row.revoked_at || row.expires_at <= now) {
    return { ok: false, status: 401, code: "SIGNED_OUT", error: "Your session expired. Sign in again to continue." };
  }
  const founder = await isFounderEmail(env, row.owner_email);
  if (!founder && row.access_mode === "founder-override" && FOUNDER_ONLY_METHODS.has(String(row.sign_in_method))) {
    await env.WAITLIST_DB.prepare(`UPDATE beta_sessions SET revoked_at = ? WHERE token_hash = ? AND revoked_at IS NULL`)
      .bind(now, tokenHash)
      .run();
    return { ok: false, status: 401, code: "SIGNED_OUT", error: "Your session expired. Sign in again to continue." };
  }

  const signInMethod = await effectiveSignIn(env, row);
  if (!SSO_SESSION_METHODS.has(signInMethod) && (await ssoRequiredForEmail(env, row.owner_email)))
    return {
      ok: false,
      status: 401,
      code: "SSO_REQUIRED",
      error: "Your team signs in with Google or Microsoft. Sign in again with single sign-on."
    };
  let member = row.workspace_owner ? await activeMembership(env, row.workspace_owner, row.owner_email) : null;

  let blockedWorkspace = "";
  if (
    member &&
    !(
      await ipAccessStatus(
        request,
        env,
        /** @type {string} member is only set when there is a workspace_owner */ (row.workspace_owner)
      )
    ).ok
  ) {
    blockedWorkspace = String(row.workspace_owner);
    member = null;
  }
  let passkeyRequiredBy = "";
  if (
    member &&
    (await passkeyGateFor(
      env,
      /** @type {string} member is only set when there is a workspace_owner */ (row.workspace_owner),
      { signInMethod, passkeyId: row.passkey_id }
    ))
  ) {
    passkeyRequiredBy = String(row.workspace_owner);
    member = null;
  }
  if (!member) {
    const ip = await ipAccessStatus(request, env, row.owner_email);
    if (!ip.ok) return ip;
  }
  const workspaceOwner = member ? row.workspace_owner : null;
  if (seenLongAgo(row.last_seen_at, now) || (row.workspace_owner || null) !== workspaceOwner)
    await env.WAITLIST_DB.prepare(`UPDATE beta_sessions SET last_seen_at = ?, workspace_owner = ? WHERE token_hash = ?`)
      .bind(now, workspaceOwner, tokenHash)
      .run();

  let accessMode = cleanAccessMode(row.access_mode || (row.invite_id ? "invite" : "self-serve"));
  if (accessMode !== "founder-override" && accessMode !== "support" && founder) {
    accessMode = "founder-override";
    await env.WAITLIST_DB.prepare(`UPDATE beta_sessions SET access_mode = ? WHERE token_hash = ?`)
      .bind(accessMode, tokenHash)
      .run();
  }
  const own = {
    ok: true,
    ownerEmail: row.owner_email,
    userEmail: row.owner_email,
    inviteId: row.invite_id || null,
    accessMode,
    sessionHash: row.token_hash,
    expiresAt: row.expires_at,
    signInMethod,
    passkeyId: row.passkey_id || null,
    ...(blockedWorkspace ? { blockedWorkspace } : {}),
    ...(passkeyRequiredBy ? { passkeyRequiredBy } : {})
  };
  if (!member) return own;
  const decision = teamAccessDecision({ path: getPath(request), method: request.method, role: member.role });
  if (!decision.ok) return { ok: false, status: 403, code: "TEAM_ROLE", error: decision.error };
  const hosts = await memberHostsFor(env, String(row.workspace_owner), row.owner_email);
  const allowedHosts = hosts.length ? hosts : null;
  const blocked = await siteScopeBlock(request, env, allowedHosts);
  if (blocked) return blocked;
  return {
    ...own,
    ownerEmail: String(row.workspace_owner),
    memberEmail: row.owner_email,
    teamRole: member.role,
    allowedHosts,
    inviteId: null
  };
}

/** @param {Env} env @param {string} ownerEmail @param {string} memberEmail */
async function activeMembership(env, ownerEmail, memberEmail) {
  if (!ownerEmail || !memberEmail || ownerEmail === memberEmail) return null;
  /** @type {MembershipRow | null} */
  const row = await env.WAITLIST_DB.prepare(
    `SELECT id, role FROM team_members WHERE owner_email = ? AND member_email = ? AND status = 'active' AND
      (revoked_at IS NULL OR revoked_at = '') LIMIT 1`
  )
    .bind(ownerEmail, memberEmail)
    .first();
  if (!row) return null;
  return (await workspaceSeats(env, ownerEmail)).seated.has(String(row.id)) ? row : null;
}

/** @param {Env} env @param {string} memberEmail */
async function workspacesFor(env, memberEmail) {
  /** @type {D1Result<{ id: string, owner_email: string, role: string | null, updated_at: string }>} */
  const rows = await env.WAITLIST_DB.prepare(
    `SELECT id, owner_email, role, updated_at FROM team_members WHERE member_email = ? AND status = 'active' AND
      (revoked_at IS NULL OR revoked_at = '') ORDER BY updated_at DESC LIMIT 20`
  )
    .bind(memberEmail)
    .all();
  const seated = await Promise.all(
    (rows.results || []).map(async (item) =>
      (await workspaceSeats(env, String(item.owner_email))).seated.has(String(item.id))
    )
  );
  return (rows.results || [])
    .filter((_, index) => seated[index])
    .map((item) => ({ owner: String(item.owner_email), role: String(item.role || "editor") }));
}

/** @param {Env} env @param {string} tokenHash @param {string} userEmail @param {unknown} workspaceOwner */
async function setSessionWorkspace(env, tokenHash, userEmail, workspaceOwner) {
  const target = String(workspaceOwner || "")
    .trim()
    .toLowerCase();
  if (target && target !== userEmail && !(await activeMembership(env, target, userEmail)))
    return { ok: false, status: 403, error: "You aren't a teammate in that workspace any more." };
  await env.WAITLIST_DB.prepare(`UPDATE beta_sessions SET workspace_owner = ? WHERE token_hash = ?`)
    .bind(target && target !== userEmail ? target : null, tokenHash)
    .run();
  return { ok: true, workspace: target && target !== userEmail ? target : "" };
}

/** @param {{ error: string, code?: string, status: number }} access a betaAccessStatus answer that is not ok */
function betaAccessResponse(access) {
  const response = jsonNoStore({ error: access.error, ...(access.code ? { code: access.code } : {}) }, access.status);
  if (access.status === 401) {
    for (const cookie of clearSessionCookies()) response.headers.append("set-cookie", cookie);
  }
  return response;
}

const EXTENSION_API_PREFIX = "/api/extension/";

/** @param {string} scopesJson */
function extensionOnlyKey(scopesJson) {
  try {
    const scopes = JSON.parse(scopesJson || "[]");
    return Array.isArray(scopes) && scopes.length === 1 && scopes[0] === "extension";
  } catch {
    return false;
  }
}

export { READ_ONLY_SCOPE, readOnlyKeyAllows };

/** @param {string} scopesJson @returns {string[]} */
function parseScopes(scopesJson) {
  try {
    const scopes = JSON.parse(scopesJson || "[]");
    return Array.isArray(scopes) ? scopes.map(String) : [];
  } catch {
    return [];
  }
}

/** @param {string} scopesJson */
function readOnlyKey(scopesJson) {
  try {
    const scopes = JSON.parse(scopesJson || "[]");
    return Array.isArray(scopes) && scopes.includes(READ_ONLY_SCOPE);
  } catch {
    return false;
  }
}

/** @param {Request} request env stays untyped until worker/routes/cms-fixes.js stops declaring its env as object
 * @returns {Promise<ApiAccess | ApiAccessDenied>} */
async function apiAccessStatus(request, env) {
  const bearer = bearerToken(request);
  if (!bearer)
    return { ok: false, status: 401, error: "API key required. Send it as Authorization: Bearer YOUR_API_KEY." };
  const tokenHash = await sha256Hex(bearer);
  const now = new Date().toISOString();
  /** @type {ApiTokenRow | null} */
  const row = await env.WAITLIST_DB.prepare(
    `SELECT id, owner_email, token_hash, status, scopes_json, monthly_limit, last_used_at, expires_at, created_via_sso FROM
      api_tokens WHERE token_hash = ? AND status = 'active'
      AND revoked_at IS NULL LIMIT 1`
  )
    .bind(tokenHash)
    .first();
  if (!row?.id)
    return {
      ok: false,
      status: 401,
      error: "API key is invalid or revoked. Create a new key in your SEO Fix Kit account."
    };
  if (row.expires_at && row.expires_at <= now)
    return {
      ok: false,
      status: 401,
      code: "API_KEY_EXPIRED",
      error: `This API key expired on ${row.expires_at.slice(0, 10)}. Create a new key in your SEO Fix Kit account.`
    };
  const ip = await ipAccessStatus(request, env, row.owner_email);
  if (!ip.ok) return ip;
  if (!Number(row.created_via_sso) && (await ssoRequiredForEmail(env, row.owner_email)))
    return {
      ok: false,
      status: 403,
      code: "SSO_REQUIRED",
      error: "Your team requires single sign-on. Sign in with Google or Microsoft, then create a new API key."
    };
  const pathname = getPath(request);
  if (extensionOnlyKey(row.scopes_json) && !pathname.startsWith(EXTENSION_API_PREFIX))
    return {
      ok: false,
      status: 403,
      error: "This key belongs to the Chrome extension and only works there. Create an API key for other uses."
    };
  if (readOnlyKey(row.scopes_json) && !readOnlyKeyAllows(request.method, pathname))
    return {
      ok: false,
      status: 403,
      code: "READ_ONLY_KEY",
      error:
        "This API key is read-only, so it can't change anything: no fixes, rollbacks, audits, site changes or posts. Use a read-write key for this."
    };
  const scopes = parseScopes(row.scopes_json);
  const cmsScope = cmsScopeFor(request.method, pathname);
  if (cmsScope && !scopesAllowCms(scopes, cmsScope))
    return { ok: false, status: 403, code: "API_KEY_SCOPE", error: CMS_SCOPE_MESSAGES[cmsScope] };
  if (seenLongAgo(row.last_used_at, now))
    await env.WAITLIST_DB.prepare(`UPDATE api_tokens SET last_used_at = ?, updated_at = ? WHERE id = ?`)
      .bind(now, now, row.id)
      .run();
  if (!mcpInnerRequests.has(request)) {
    const minute = await spendApiKeyMinute(env, row);
    if (!minute.ok)
      return {
        ok: false,
        status: 429,
        code: "API_KEY_RATE_LIMIT",
        error: minute.error,
        retryAfter: minute.retryAfter
      };
  }
  if (pathname !== "/mcp") {
    const spent = await spendApiKeyUnit(env, row);
    apiRateLimits.set(request, spent);
    if (!spent.ok)
      return {
        ok: false,
        status: 429,
        code: "API_KEY_MONTHLY_LIMIT",
        error: /** @type {string} spendApiKeyUnit sets error whenever ok is false */ (spent.error),
        resetAt: spent.resetAt.toISOString()
      };
    await recordProductEvent(env, row.owner_email, request.headers.has(MCP_TOOL_HEADER) ? "mcp_call" : "api_call");
  }
  return {
    ok: true,
    ownerEmail: row.owner_email,
    accessMode: "api",
    sessionHash: row.token_hash,
    apiTokenId: row.id,
    readOnly: readOnlyKey(row.scopes_json),
    cms: { read: scopesAllowCms(scopes, CMS_READ_SCOPE), write: scopesAllowCms(scopes, CMS_WRITE_SCOPE) }
  };
}

/** @template {any[]} R
 * @param {(request: Request, env: any, access: any, ...rest: R) => Promise<Response>} handler runs only after the
 * API key checks out, so a caller without a key always gets 401 and never a 400 about the route's inputs.
 * @returns {(request: Request, env: any, ...rest: R) => Promise<Response>}
 */
function withApiAccess(handler) {
  return async (request, env, ...rest) => {
    const access = await apiAccessStatus(request, env);
    if (!access.ok) return apiAccessResponse(access);
    return handler(request, env, access, ...rest);
  };
}

/** @param {ApiAccessDenied} access */
function apiAccessResponse(access) {
  const response = jsonNoStore(
    {
      error: access.error,
      ...(access.code ? { code: access.code } : {}),
      ...(access.resetAt ? { reset_at: access.resetAt } : {})
    },
    access.status
  );
  const wait =
    access.retryAfter || (access.resetAt ? Math.ceil((Date.parse(access.resetAt) - Date.now()) / 1000) : NaN);
  if (access.status === 429 && wait > 0) response.headers.set("retry-after", String(wait));
  return response;
}

/** @param {Request} request @param {Env} env */
async function adminFailureQuotaStatus(request, env) {
  const hour = hourWindow(new Date());
  const ipHash = await requestNetworkHash(request, env);
  return checkQuotaSet(env, [
    {
      bucket: `admin-fail:ip:${hour.key}:${ipHash}`,
      limit: 20,
      windowStart: hour.key,
      resetAt: hour.resetAt,
      error: "Too many admin sign-in attempts from this network. Try again in an hour."
    }
  ]);
}

/** @param {Request} request @param {Env} env @param {string} action @returns {Promise<AdminAccess | AdminAccessDenied>} */
async function adminAccessStatus(request, env, action) {
  const required = adminIdentityRequired(env);
  const session = await adminSessionStatus(request, env);
  if (session.ok && (session.verifiedBy || !required)) {
    if (session.verifiedBy) adminVerifiedBy.set(request, session.verifiedBy);
    return { ok: true, actorEmail: session.actorEmail, verifiedBy: session.verifiedBy };
  }
  const bearer = isAdminAuthorized(request, env);
  const identity = bearer ? await verifiedAdminIdentity(request, env, "") : null;
  const actorEmail = identity?.email || (session.ok ? session.actorEmail : "bearer-admin");
  if (identity) adminVerifiedBy.set(request, identity.verifiedBy);
  if (bearer && (identity || !required)) return { ok: true, actorEmail, verifiedBy: identity?.verifiedBy || "" };
  const quota = await adminFailureQuotaStatus(request, env);
  await logAdminAction(request, env, action, false, actorEmail, claimedActor(request));
  if (!quota.ok) return { ok: false, status: 429, error: quota.error, resetAt: quota.resetAt, actorEmail };
  if ((session.ok || bearer) && required)
    return {
      ok: false,
      status: 403,
      error: ADMIN_IDENTITY_REQUIRED_ERROR,
      code: "ADMIN_IDENTITY_REQUIRED",
      actorEmail
    };
  return { ok: false, status: 401, error: "Unauthorized", actorEmail };
}

/** @param {Request} request @param {Env} env @returns {Promise<AdminAccess | { ok: false }>} */
async function adminSessionStatus(request, env) {
  const token = adminSessionToken(request);
  if (!token) return { ok: false };
  const tokenHash = await sha256Hex(token);
  const now = new Date().toISOString();
  /** @type {AdminSessionRow | null} */
  const row = await env.WAITLIST_DB.prepare(
    `SELECT actor_email, expires_at, revoked_at, verified_by FROM admin_sessions WHERE token_hash = ? LIMIT 1`
  )
    .bind(tokenHash)
    .first();
  if (!row?.actor_email || row.revoked_at || row.expires_at <= now) return { ok: false };
  await env.WAITLIST_DB.prepare(`UPDATE admin_sessions SET last_seen_at = ? WHERE token_hash = ?`)
    .bind(now, tokenHash)
    .run();
  return { ok: true, actorEmail: row.actor_email, verifiedBy: String(row.verified_by || "") };
}

/** @param {AdminAccessDenied} admin */
const adminDeniedJson = (admin) =>
  jsonNoStore(
    {
      error: admin.error,
      ...(admin.code ? { code: admin.code } : {}),
      ...(admin.resetAt ? { resetAt: admin.resetAt } : {})
    },
    admin.status
  );

/** @param {Request} request @param {Env} env @param {string} action @param {boolean} success @param {string} [actorEmail] @param {string} [detail] */
async function logAdminAction(request, env, action, success, actorEmail = "", detail = "") {
  try {
    await env.WAITLIST_DB.prepare(
      `INSERT INTO admin_audit_log (id, action, success, actor_email, ip_hash, user_agent, detail, created_at,
        actor_verified_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
      .bind(
        crypto.randomUUID(),
        cleanText(action, 80),
        success ? 1 : 0,
        cleanText(actorEmail, 254),
        await requestIpHash(request),
        cleanText(request.headers.get("user-agent") || "", 500),
        cleanText(detail, 500),
        new Date().toISOString(),
        adminVerifiedBy.get(request) || ""
      )
      .run();
  } catch (error) {
    console.error("Auth audit write failed", error);
  }
}

/** @type {Set<string | undefined>} the sign-in methods a session row may record */
const SIGN_IN_METHODS = new Set([
  "email-link",
  "passkey",
  "sso",
  "google",
  "microsoft",
  "invite-code",
  "founder",
  "support",
  "shopify"
]);

/** @param {Request} request */
const requestCountry = (request) => {
  const country = String(request.cf?.country || request.headers.get("cf-ipcountry") || "").toUpperCase();
  return /^[A-Z]{2}$/.test(country) && country !== "XX" && country !== "T1" ? country : "";
};

/** @param {Env} env @param {string} userEmail */
async function defaultWorkspaceFor(env, userEmail) {
  try {
    /** @type {{ found: number } | null} */
    const own = await env.WAITLIST_DB.prepare(`SELECT 1 AS found FROM audit_reports WHERE owner_email = ? LIMIT 1`)
      .bind(userEmail)
      .first();
    if (own?.found) return null;
    const [latest] = await workspacesFor(env, userEmail);
    return latest?.owner || null;
  } catch {
    return null;
  }
}

/** @type {Record<string, string>} access_events source for a session when the route names none */
/** @type {Record<string, string>} */
const SESSION_SOURCES = { passkey: "passkey", support: "support", founder: "support" };

/** @type {Set<string>} sign-in methods that may only carry founder access: the access password and admin-made sessions */
const FOUNDER_ONLY_METHODS = new Set(["invite-code", "founder"]);

/** @param {Request} request
 * @param {any} env worker env
 * @param {{ ownerEmail: string, inviteId?: string | null, accessMode?: string, signInMethod?: string, passkeyId?: string | null, ttlSeconds?: number, source?: string, funnelKey?: string, landingPath?: string, metadata?: Record<string, any> }} access the new session; ttlSeconds shortens it below the 7-day default; source and the rest describe its access_events session_created row
 * @returns {Promise<{ expiresAt: string, cookie: string }>} the expiry and the Set-Cookie value */
async function createBetaSession(request, env, access) {
  const token = randomToken();
  const tokenHash = await sha256Hex(token);
  const now = new Date().toISOString();
  const ttlSeconds = Math.min(
    Math.max(Number(access.ttlSeconds) || BETA_SESSION_TTL_SECONDS, 60),
    BETA_SESSION_TTL_SECONDS
  );
  const expiresAt = isoSecondsFromNow(ttlSeconds);
  const support = access.accessMode === "support";
  const storedMode =
    !support && (await isFounderEmail(env, access.ownerEmail))
      ? "founder-override"
      : cleanAccessMode(access.accessMode);
  const workspaceOwner = await defaultWorkspaceFor(env, access.ownerEmail);
  await env.WAITLIST_DB.prepare(
    `INSERT INTO beta_sessions (token_hash, owner_email, created_at, expires_at, last_seen_at, ip_hash, user_agent,
      invite_id, access_mode, country, sign_in_method, workspace_owner, passkey_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?,
      ?, ?)`
  )
    .bind(
      tokenHash,
      access.ownerEmail,
      now,
      expiresAt,
      now,
      await requestIpHash(request),
      cleanText(request.headers.get("user-agent") || "", 500),
      access.inviteId || null,
      storedMode,
      requestCountry(request),
      SIGN_IN_METHODS.has(access.signInMethod) ? access.signInMethod : "email-link",
      workspaceOwner,
      access.passkeyId || null
    )
    .run();

  await recordAccessEvent(env, {
    step: "session_created",
    funnelKey: access.funnelKey || "",
    ownerEmail: access.ownerEmail,
    source:
      access.source ||
      SESSION_SOURCES[/** @type {string} an unset method finds no source, as before */ (access.signInMethod)] ||
      "self-serve-access",
    landingPath: access.landingPath || "/beta",
    request,
    metadata: { accessMode: storedMode, ...(access.metadata || {}), expiresAt }
  });
  return { expiresAt, cookie: sessionCookie(request, token, ttlSeconds) };
}

/** @param {Request} request */
function betaSessionTokenFromRequest(request) {
  const headerToken = request.headers.get("x-beta-session") || "";
  if (headerToken) return headerToken.trim();
  return cookieValue(request, SECURE_SESSION_COOKIE) || cookieValue(request, SESSION_COOKIE);
}

/** @param {Request} request */
const isHttps = (request) => Boolean(request) && new URL(request.url).protocol === "https:";

/** @param {Request} request @param {string} token @param {number} maxAge */
const sessionCookie = (request, token, maxAge) =>
  stringifySetCookie({
    name: sessionCookieName(request),
    value: token,
    path: "/",
    httpOnly: true,
    sameSite: "strict",
    maxAge,
    secure: isHttps(request)
  });

const clearSessionCookies = () => [
  stringifySetCookie({
    name: SECURE_SESSION_COOKIE,
    value: "",
    path: "/",
    httpOnly: true,
    sameSite: "strict",
    maxAge: 0,
    secure: true
  }),
  stringifySetCookie({ name: SESSION_COOKIE, value: "", path: "/", httpOnly: true, sameSite: "strict", maxAge: 0 })
];

/** @param {Request} request @param {string} token @param {number} maxAge */
const adminSessionCookie = (request, token, maxAge) =>
  stringifySetCookie({
    name: adminCookieName(request),
    value: token,
    path: "/admin",
    httpOnly: true,
    sameSite: "strict",
    maxAge,
    secure: isHttps(request)
  });

const revokeOwnedRoute =
  /** @param {string} prefix @param {string} table @param {string} notFound @param {{ revokedAt?: boolean, live?: string, api?: boolean }} [options] */
  (prefix, table, notFound, { revokedAt = true, live = "status = 'active'", api = false } = {}) =>
    /** @param {Request} request @param {Env} env */
    async (request, env) => {
      const access = api ? await apiAccessStatus(request, env) : await betaAccessStatus(request, env);
      if (!access.ok) return api ? apiAccessResponse(access) : betaAccessResponse(access);
      const id = decodeURIComponent(new URL(request.url).pathname.slice(prefix.length));
      if (!isSafeUuid(id)) return json({ error: notFound }, 404);
      const now = new Date().toISOString();
      const updated = await env.WAITLIST_DB.prepare(
        `UPDATE ${table} SET status = 'revoked',${revokedAt ? " revoked_at = ?," : ""} updated_at = ? WHERE id = ? AND owner_email = ? AND ${live}`
      )
        .bind(...(revokedAt ? [now, now] : [now]), id, access.ownerEmail)
        .run();
      if (Number(updated?.meta?.changes || 0) !== 1) return json({ error: notFound }, 404);
      return jsonNoStore({ ok: true, id, status: "revoked" });
    };

const SEEN_WRITE_MS = 5 * 60_000;
/** @param {string | null} seen @param {string} now */
const seenLongAgo = (seen, now) =>
  !seen || Date.parse(now) - Date.parse(seen) >= SEEN_WRITE_MS || !Number.isFinite(Date.parse(seen));

export { isFounderEmail };

export {
  grantAccess,
  adminAccessStatus,
  adminDeniedJson,
  apiAccessResponse,
  apiAccessStatus,
  auditAuthorizationStatus,
  HOST_UNBOUND_PROVIDERS,
  betaAccessResponse,
  betaAccessStatus,
  betaSessionTokenFromRequest,
  clearSessionCookies,
  createAdminSession,
  createBetaSession,
  logAdminAction,
  revokeAdminSession,
  revokeOwnedRoute,
  setSessionWorkspace,
  withApiAccess,
  workspacesFor
};
