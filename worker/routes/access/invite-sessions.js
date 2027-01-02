import { aiVisibilityPlan } from "../../lib/ai-visibility.js";
import { hasFullReportAccess } from "../../lib/plan-access.js";
import { bingConfigured } from "../../lib/bing-webmaster.js";
import { ghlConfigured } from "../../lib/gohighlevel.js";
import { googleConfigured } from "../../lib/google-config.js";
import { microsoftAdsConfigured } from "../../lib/microsoft-ads.js";
import { openaiAdsConfigured } from "../../lib/openai-ads.js";
import {
  betaAccessResponse,
  betaAccessStatus,
  betaSessionTokenFromRequest,
  clearSessionCookies,
  createBetaSession,
  isFounderEmail,
  logAdminAction
} from "../../lib/auth.js";
import { recordWorkspaceEvent } from "../../lib/audit-log.js";
import { json, jsonNoStore } from "../../lib/http.js";
import { checkQuotaSet, constantTimeEqual, requestIpHash, sha256Hex, requestNetworkHash } from "../../lib/security.js";
import { cleanInviteCode, hourWindow } from "../../lib/text.js";
import { ssoRequiredForEmail } from "../sso.js";
import { parseJsonBody } from "../../lib/validation.js";
import { BetaLoginBody, funnelKeyFromRequest, landingPathFromRequest } from "./bodies.js";
import { ACCESS_PASSWORD_ACTION } from "./sign-in-links.js";

/** @typedef {{ id: string, owner_email: string, status: string, max_uses: number | null, used_count: number | null, expires_at: string | null }} BetaInviteRow A beta_invites row */
/** @typedef {{ ok: false, status: number, error: string }} InviteRefused */
/** @typedef {{ ok: true, inviteId: string | null, accessMode: string }} InviteAccepted */

export const DEFAULT_INVITE_TTL_DAYS = 14;

/** @param {Request} request @param {Env} env */
export async function betaLogin(request, env) {
  const parsed = await parseJsonBody(request, BetaLoginBody);
  if (parsed.error) return json(parsed.error, 400);
  const body = parsed.data;
  const ownerEmail = body.email;

  const rawInviteCode = cleanInviteCode(body.inviteCode);
  const inviteCodeHash = rawInviteCode ? await sha256Hex(rawInviteCode) : "";
  const loginQuota = await loginQuotaStatus(request, env, ownerEmail, inviteCodeHash);
  if (!loginQuota.ok) return jsonNoStore({ error: loginQuota.error, resetAt: loginQuota.resetAt }, 429);

  const invite = await inviteAccessStatus(request, env, ownerEmail, rawInviteCode, inviteCodeHash);
  if (!invite.ok) return betaAccessResponse(invite);
  if (invite.accessMode !== "founder-override" && (await ssoRequiredForEmail(env, ownerEmail))) {
    return jsonNoStore(
      { error: "Your team signs in with Google or Microsoft. Use one of the buttons above.", code: "SSO_REQUIRED" },
      403
    );
  }

  const session = await createBetaSession(request, env, {
    ownerEmail,
    inviteId: invite.inviteId,
    accessMode: invite.accessMode,
    signInMethod: "invite-code",
    source: invite.accessMode === "founder-override" ? "founder-override" : "invite",
    funnelKey: funnelKeyFromRequest(request, body),
    landingPath: landingPathFromRequest(body, "/beta"),
    metadata: { inviteId: invite.inviteId }
  });
  if (invite.accessMode === "founder-override")
    await recordWorkspaceEvent(env, request, { ownerEmail, action: "session.access_password" });
  const response = jsonNoStore({
    ok: true,
    status: "unlocked",
    ownerEmail,
    inviteId: invite.inviteId,
    accessMode: invite.accessMode,
    expiresAt: session.expiresAt
  });
  response.headers.append("set-cookie", session.cookie);
  return response;
}

/** @param {Env} env @returns {string[]} the Developers, Integrations rows this server can offer */
const offeredIntegrations = (env) =>
  [
    googleConfigured(env) ? "google" : "",
    bingConfigured(env) ? "bing" : "",
    microsoftAdsConfigured(env) ? "microsoft" : "",
    openaiAdsConfigured(env) ? "openai" : "",
    ghlConfigured(env) ? "highlevel" : "",
    "cms",
    "github"
  ].filter(Boolean);

/** @param {Env} env @param {string} ownerEmail
 * @returns {Promise<boolean | undefined>} whether the account tracks a site in AI visibility, so that page can draw the
 *   right loading shape on a browser that has never opened it; undefined when the lookup failed */
const tracksAiSites = (env, ownerEmail) =>
  env.WAITLIST_DB.prepare(`SELECT 1 FROM ai_visibility_sites WHERE owner_email = ? LIMIT 1`)
    .bind(ownerEmail)
    .first()
    .then(Boolean, () => undefined);

/** @param {Request} request @param {Env} env */
export async function betaSession(request, env) {
  const access = await betaAccessStatus(request, env);
  if (!access.ok) return betaAccessResponse(access);
  return jsonNoStore({
    ok: true,
    status: "active",
    ownerEmail: access.ownerEmail,
    userEmail: access.userEmail || access.ownerEmail,
    workspace: access.memberEmail ? { owner: access.ownerEmail, role: access.teamRole } : null,
    inviteId: access.inviteId,
    accessMode: access.accessMode,
    expiresAt: access.expiresAt,
    integrations: offeredIntegrations(env),
    reportsLocked: await hasFullReportAccess(env, access).then(
      (full) => !full,
      () => undefined
    ),
    aiSites: await tracksAiSites(env, access.ownerEmail),
    aiIncluded: await aiVisibilityPlan(env, access).then(
      (plan) => plan.included,
      () => undefined
    )
  });
}

/** @param {Request} request @param {Env} env */
export async function betaLogout(request, env) {
  const token = betaSessionTokenFromRequest(request);
  if (token && env.WAITLIST_DB) {
    const tokenHash = await sha256Hex(token);
    await env.WAITLIST_DB.prepare(`UPDATE beta_sessions SET revoked_at = ?, last_seen_at = ? WHERE token_hash = ?`)
      .bind(new Date().toISOString(), new Date().toISOString(), tokenHash)
      .run();
  }

  const response = jsonNoStore({ ok: true, status: "locked" });
  for (const cookie of clearSessionCookies()) response.headers.append("set-cookie", cookie);
  return response;
}

export function randomInviteCode() {
  const bytes = new Uint8Array(12);
  crypto.getRandomValues(bytes);
  return [...bytes].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

/** @param {Request} request @param {Env} env @param {string} [ownerEmail] @param {string} [inviteCodeHash] */
export async function loginQuotaStatus(request, env, ownerEmail = "", inviteCodeHash = "") {
  const hour = hourWindow(new Date());
  const ipHash = await requestNetworkHash(request, env);
  const checks = [
    {
      bucket: `login:ip:${hour.key}:${ipHash}`,
      limit: 20,
      windowStart: hour.key,
      resetAt: hour.resetAt,
      error: "Too many sign-in attempts from this network. Try again in an hour."
    }
  ];
  if (ownerEmail) {
    checks.push({
      bucket: `login:email:${hour.key}:${await sha256Hex(ownerEmail)}`,
      limit: 10,
      windowStart: hour.key,
      resetAt: hour.resetAt,
      error: "Too many sign-in attempts for this email. Try again in an hour."
    });
  }
  if (inviteCodeHash) {
    checks.push({
      bucket: `login:invite:${hour.key}:${inviteCodeHash.slice(0, 32)}`,
      limit: 10,
      windowStart: hour.key,
      resetAt: hour.resetAt,
      error: "Too many sign-in attempts with this invite code. Try again in an hour."
    });
  }
  return checkQuotaSet(env, checks);
}

/** @type {Readonly<InviteRefused>} */
const INVITE_NOT_FOUND = Object.freeze({
  ok: false,
  status: 401,
  error: "That invite code was not found. Check it for typos, or sign in with an email link."
});

/** @param {Request} request @param {Env} env @param {string} ownerEmail @param {string} inviteCode @param {string} inviteCodeHash
 * @returns {Promise<InviteAccepted | Readonly<InviteRefused>>} */
export async function inviteAccessStatus(request, env, ownerEmail, inviteCode, inviteCodeHash) {
  if (!inviteCode) {
    return { ok: false, status: 401, error: "Enter your invite code, or sign in with an email link instead." };
  }

  const accessPassword = String(env.BETA_ACCESS_PASSWORD || "");
  if (accessPassword && constantTimeEqual(inviteCode, accessPassword)) {
    const founder = await isFounderEmail(env, ownerEmail);
    await logAdminAction(request, env, ACCESS_PASSWORD_ACTION, founder, ownerEmail, founder ? "" : "refused");
    if (founder) return { ok: true, inviteId: null, accessMode: "founder-override" };
    return INVITE_NOT_FOUND;
  }

  const now = new Date().toISOString();
  /** @type {BetaInviteRow | null} */
  const row = await env.WAITLIST_DB.prepare(
    `SELECT id, owner_email, status, max_uses, used_count, expires_at FROM beta_invites WHERE code_hash = ? LIMIT 1`
  )
    .bind(inviteCodeHash)
    .first();

  if (!row?.id || row.status !== "active") return INVITE_NOT_FOUND;
  if (row.owner_email !== ownerEmail) {
    return {
      ok: false,
      status: 401,
      error: "This invite code belongs to a different email address. Sign in with that address."
    };
  }
  if (row.expires_at && row.expires_at <= now) {
    return { ok: false, status: 401, error: "This invite code expired. Sign in with an email link instead." };
  }
  if (Number(row.used_count || 0) >= Number(row.max_uses || 1)) {
    return { ok: false, status: 401, error: "This invite code was already used. Sign in with an email link instead." };
  }

  const ipHash = await requestIpHash(request);
  const update = await env.WAITLIST_DB.prepare(
    `UPDATE beta_invites SET used_count = used_count + 1, used_at = ?, last_used_ip_hash = ?, status = CASE WHEN
      used_count + 1 >= max_uses THEN 'used' ELSE status END WHERE id = ? AND status = 'active' AND used_count <
      max_uses AND (expires_at IS NULL OR expires_at > ?)`
  )
    .bind(now, ipHash, row.id, now)
    .run();

  if (Number(update?.meta?.changes || 0) !== 1) {
    return { ok: false, status: 401, error: "This invite code was already used. Sign in with an email link instead." };
  }

  return { ok: true, inviteId: row.id, accessMode: "invite" };
}
