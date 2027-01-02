import { isEmailConfigured } from "../../../shared/fulfillment.js";
import { createBetaSession } from "../../lib/auth.js";
import { safeBetaReturnPath } from "../../../shared/public-check/check-handoff.js";
import { localizedAccessLinkMessage } from "../../lib/account-emails.js";
import { sendWorkerEmailWithRetry } from "../../lib/email.js";
import { jsonNoStore } from "../../lib/http.js";
import {
  checkQuotaSet,
  constantTimeEqual,
  releaseQuotaSet,
  randomToken,
  requestIpHash,
  sha256Hex,
  requestNetworkHash
} from "../../lib/security.js";
import {
  cleanAccessToken,
  cleanText,
  dayWindow,
  hourWindow,
  isoSecondsFromNow,
  normalizeEmail
} from "../../lib/text.js";
import { recordAccessEvent } from "../../lib/access-events.js";
import { ssoRequiredForEmail } from "../sso.js";
import { parseJsonBody } from "../../lib/validation.js";
import { fillWorkspaceLanguage } from "../../lib/workspace-settings.js";
import {
  AccessLinkRequestBody,
  AccessLinkVerifyBody,
  AccessCodeVerifyBody,
  funnelKeyFromRequest,
  landingPathFromRequest
} from "./bodies.js";
import { recordWaitlistLead, signInOrigin } from "./leads.js";

/** @typedef {{ token_hash: string, owner_email: string, expires_at: string, used_at?: string | null, code_hash?: string | null, code_attempts?: number | null }} AccessTokenRow An access_tokens row */
/** @typedef {{ funnelKey?: string, landingPath?: string, uiLanguage?: string }} TrackingInput The tracking fields every sign-in body carries */

export const ACCESS_LINK_TTL_SECONDS = 60 * 15;

const LIVE_ACCESS_CODES = 5;

const ACCESS_CODE_MAX_ATTEMPTS = 3;

const ACCESS_CODE_PATTERN = /^\d{6}$/;

function randomAccessCode() {
  const values = new Uint32Array(1);
  const limit = Math.floor(0x1_0000_0000 / 1_000_000) * 1_000_000;
  do crypto.getRandomValues(values);
  while (values[0] >= limit);
  return String(values[0] % 1_000_000).padStart(6, "0");
}

/** @param {string} tokenHash @param {string} code */
const accessCodeHash = (tokenHash, code) => sha256Hex(`access-code:${tokenHash}:${code}`);

/** @param {unknown} value */
const cleanAccessCode = (value) => String(value || "").replace(/[\s-]/g, "");

const ACCESS_EMAIL_FAILED = "We couldn't send the email. Try again in a minute, or sign in with Google.";

/** @param {Request} request @param {Env} env */
export async function requestAccessLink(request, env) {
  const parsed = await parseJsonBody(request, AccessLinkRequestBody);
  if (parsed.error) return jsonNoStore(parsed.error, 400);
  const body = parsed.data;
  if (body.company) return jsonNoStore({ ok: true, status: "requested" });

  const ownerEmail = normalizeEmail(body.email);
  if (!ownerEmail) return jsonNoStore({ error: "Enter a valid email address." }, 400);

  const quota = await accessLinkQuotaStatus(request, env, ownerEmail);
  if (!quota.ok) return jsonNoStore({ error: quota.error, resetAt: quota.resetAt }, 429);

  if (await ssoRequiredForEmail(env, ownerEmail)) {
    return jsonNoStore(
      { error: "Your team signs in with Google or Microsoft. Use one of the buttons above.", code: "SSO_REQUIRED" },
      403
    );
  }

  if (!isEmailConfigured(env)) {
    return jsonNoStore({ error: "Email sign-in is not set up yet. Sign in with an invite code instead." }, 503);
  }

  const now = new Date().toISOString();
  const funnelKey = funnelKeyFromRequest(request, body);
  const landingPath = landingPathFromRequest(body, "/beta");
  await recordWaitlistLead(request, env, ownerEmail, body, "self-serve-access", now);

  await recordAccessEvent(env, {
    step: "access_requested",
    funnelKey,
    ownerEmail,
    source: "self-serve-access",
    landingPath,
    request,
    metadata: { submitMs: body.timeToSubmitMs }
  });

  const token = randomToken();
  const tokenHash = await sha256Hex(token);
  const code = randomAccessCode();
  const expiresAt = isoSecondsFromNow(ACCESS_LINK_TTL_SECONDS);
  await env.WAITLIST_DB.prepare(
    `INSERT INTO access_tokens (token_hash, owner_email, purpose, created_at, expires_at, used_at, ip_hash, user_agent,
      code_hash) VALUES (?, ?, 'self_serve_access', ?, ?, NULL, ?, ?, ?)`
  )
    .bind(
      tokenHash,
      ownerEmail,
      now,
      expiresAt,
      await requestIpHash(request),
      cleanText(request.headers.get("user-agent") || "", 500),
      await accessCodeHash(tokenHash, code)
    )
    .run();

  const origin = signInOrigin(request, env);
  const returnTo = safeBetaReturnPath(body.returnTo);
  const accessUrl = `${origin}${returnTo}${returnTo.includes("?") ? "&" : "?"}access=${encodeURIComponent(token)}&email=${encodeURIComponent(ownerEmail)}`;
  try {
    await sendAccessLinkEmail(env, { ownerEmail, accessUrl, code, uiLanguage: body.uiLanguage });
  } catch {
    await env.WAITLIST_DB.prepare("DELETE FROM access_tokens WHERE token_hash = ?").bind(tokenHash).run();
    await releaseQuotaSet(env, quota.checks).catch(() => {});
    await recordAccessEvent(env, {
      step: "access_link_failed",
      funnelKey,
      ownerEmail,
      source: "self-serve-access",
      landingPath,
      request
    });
    return jsonNoStore({ error: ACCESS_EMAIL_FAILED, code: "EMAIL_SEND_FAILED" }, 503);
  }

  await recordAccessEvent(env, {
    step: "access_link_sent",
    funnelKey,
    ownerEmail,
    source: "self-serve-access",
    landingPath,
    request,
    metadata: { expiresAt }
  });

  return jsonNoStore({
    ok: true,
    status: "sent",
    message: "Check your email. We sent you a sign-in link and a code.",
    expiresAt
  });
}

/** @param {Request} request @param {Env} env */
export async function verifyAccessLink(request, env) {
  const parsed = await parseJsonBody(request, AccessLinkVerifyBody);
  if (parsed.error) return jsonNoStore(parsed.error, 400);
  const body = parsed.data;
  const token = cleanAccessToken(body.token);
  if (!token)
    return jsonNoStore({ error: "This sign-in link is not valid. Request a new one on the sign-in page." }, 400);

  const tokenHash = await sha256Hex(token);
  const now = new Date().toISOString();
  /** @type {AccessTokenRow | null} */
  const row = await env.WAITLIST_DB.prepare(
    `SELECT token_hash, owner_email, expires_at, used_at FROM access_tokens WHERE token_hash = ? LIMIT 1`
  )
    .bind(tokenHash)
    .first();

  if (!row?.token_hash || row.used_at || row.expires_at <= now) {
    return jsonNoStore(
      { error: "This sign-in link expired or was already used. Request a new one on the sign-in page." },
      401
    );
  }

  const update = await env.WAITLIST_DB.prepare(
    `UPDATE access_tokens SET used_at = ? WHERE token_hash = ? AND used_at IS NULL AND expires_at > ?`
  )
    .bind(now, tokenHash, now)
    .run();

  if (Number(update?.meta?.changes || 0) !== 1) {
    return jsonNoStore(
      { error: "This sign-in link expired or was already used. Request a new one on the sign-in page." },
      401
    );
  }

  return signInWithToken(request, env, body, row);
}

/** @param {Request} request @param {Env} env @param {TrackingInput} body @param {AccessTokenRow} row */
async function signInWithToken(request, env, body, row) {
  await recordAccessEvent(env, {
    step: "access_link_verified",
    funnelKey: funnelKeyFromRequest(request, body),
    ownerEmail: row.owner_email,
    source: "self-serve-access",
    landingPath: landingPathFromRequest(body, "/beta"),
    request,
    metadata: { expiresAt: row.expires_at }
  });

  const session = await createBetaSession(request, env, {
    ownerEmail: row.owner_email,
    inviteId: null,
    accessMode: "self-serve",
    source: "self-serve-access",
    funnelKey: funnelKeyFromRequest(request, body),
    landingPath: landingPathFromRequest(body, "/beta")
  });
  if (body.uiLanguage && body.uiLanguage !== "en")
    await fillWorkspaceLanguage(env, row.owner_email, body.uiLanguage).catch(() => "");
  const response = jsonNoStore({
    ok: true,
    status: "unlocked",
    ownerEmail: row.owner_email,
    accessMode: "self-serve",
    expiresAt: session.expiresAt
  });
  response.headers.append("set-cookie", session.cookie);
  return response;
}

/** @param {Request} request @param {Env} env */
export async function verifyAccessCode(request, env) {
  const parsed = await parseJsonBody(request, AccessCodeVerifyBody);
  if (parsed.error) return jsonNoStore(parsed.error, 400);
  const body = parsed.data;
  const ownerEmail = normalizeEmail(body.email);
  const code = cleanAccessCode(body.code);
  if (!ownerEmail || !ACCESS_CODE_PATTERN.test(code))
    return jsonNoStore({ error: "Enter the 6-digit code from the email." }, 400);

  const quota = await accessCodeQuotaStatus(request, env, ownerEmail);
  if (!quota.ok) return jsonNoStore({ error: quota.error, resetAt: quota.resetAt }, 429);

  const now = new Date().toISOString();
  /** @type {D1Result<AccessTokenRow & { code_hash: string }>} */
  const liveRows = await env.WAITLIST_DB.prepare(
    `SELECT token_hash, owner_email, expires_at, code_hash, code_attempts FROM access_tokens
      WHERE owner_email = ? AND purpose = 'self_serve_access' AND used_at IS NULL AND expires_at > ?
        AND code_hash IS NOT NULL
      ORDER BY created_at DESC LIMIT ?`
  )
    .bind(ownerEmail, now, LIVE_ACCESS_CODES)
    .all();
  const { results: live = [] } = liveRows;
  const expired = "This code expired or was already used. Send yourself a new one.";
  if (!live.length) return jsonNoStore({ error: expired }, 401);

  /** @type {(AccessTokenRow & { code_hash: string }) | null} */
  let row = null;
  for (const candidate of live) {
    if (constantTimeEqual(await accessCodeHash(candidate.token_hash, code), candidate.code_hash)) row = candidate;
  }
  if (!row) {
    row = live[0];
    const attempts = Number(row.code_attempts || 0) + 1;
    await env.WAITLIST_DB.prepare(
      `UPDATE access_tokens SET code_attempts = ?, used_at = CASE WHEN ? >= ? THEN ? ELSE used_at END
        WHERE token_hash = ? AND used_at IS NULL`
    )
      .bind(attempts, attempts, ACCESS_CODE_MAX_ATTEMPTS, now, row.token_hash)
      .run();
    const left = ACCESS_CODE_MAX_ATTEMPTS - attempts;
    return jsonNoStore(
      {
        error:
          left > 0
            ? `That code isn't right. ${left === 1 ? "1 try" : `${left} tries`} left.`
            : "That code isn't right, and this one is now used up. Send yourself a new one."
      },
      401
    );
  }

  const update = await env.WAITLIST_DB.prepare(
    `UPDATE access_tokens SET used_at = ? WHERE token_hash = ? AND used_at IS NULL AND expires_at > ?`
  )
    .bind(now, row.token_hash, now)
    .run();
  if (Number(update?.meta?.changes || 0) !== 1) return jsonNoStore({ error: expired }, 401);
  await env.WAITLIST_DB.prepare(
    `UPDATE access_tokens SET used_at = ? WHERE owner_email = ? AND purpose = 'self_serve_access' AND used_at IS NULL
      AND code_hash IS NOT NULL`
  )
    .bind(now, ownerEmail)
    .run();
  return signInWithToken(request, env, body, row);
}

/** @param {Request} request @param {Env} env @param {string} ownerEmail */
async function accessCodeQuotaStatus(request, env, ownerEmail) {
  const hour = hourWindow(new Date());
  const day = dayWindow(new Date());
  return checkQuotaSet(env, [
    {
      bucket: `access-code:ip:${hour.key}:${await requestNetworkHash(request, env)}`,
      limit: 20,
      windowStart: hour.key,
      resetAt: hour.resetAt,
      error: "Too many sign-in codes tried from this network. Try again in an hour."
    },
    {
      bucket: `access-code:email:${day.key}:${await sha256Hex(ownerEmail)}`,
      limit: 10,
      windowStart: day.key,
      resetAt: day.resetAt,
      error: "Too many sign-in codes tried for this email today. Use the link in the email instead."
    }
  ]);
}

/** @param {Env} env @param {{ ownerEmail: string, accessUrl: string, code: string, uiLanguage?: string }} message */
export async function sendAccessLinkEmail(env, { ownerEmail, accessUrl, code, uiLanguage = "" }) {
  const expiresMinutes = Math.max(1, Math.round(ACCESS_LINK_TTL_SECONDS / 60));
  const message = await localizedAccessLinkMessage(env, { ownerEmail, accessUrl, code, expiresMinutes, uiLanguage });
  return sendWorkerEmailWithRetry(env, { to: ownerEmail, ...message });
}

/** @param {Request} request @param {Env} env @param {string} [ownerEmail] */
export async function accessLinkQuotaStatus(request, env, ownerEmail = "") {
  const checks = await accessLinkQuotaChecks(request, env, ownerEmail);
  const result = await checkQuotaSet(env, checks);
  return result.ok ? { ...result, checks } : result;
}

/** @param {Request} request @param {Env} env @param {string} [ownerEmail] */
async function accessLinkQuotaChecks(request, env, ownerEmail = "") {
  const hour = hourWindow(new Date());
  const ipHash = await requestNetworkHash(request, env);
  const checks = [
    {
      bucket: `access:ip:${hour.key}:${ipHash}`,
      limit: 8,
      windowStart: hour.key,
      resetAt: hour.resetAt,
      error: "Too many sign-in links requested from this network. Try again in an hour."
    }
  ];
  if (ownerEmail) {
    checks.push({
      bucket: `access:email:${hour.key}:${await sha256Hex(ownerEmail)}`,
      limit: 3,
      windowStart: hour.key,
      resetAt: hour.resetAt,
      error: "Too many sign-in links requested for this email. Use the latest link we sent, or try again in an hour."
    });
  }
  return checks;
}

/** @type {string} admin_audit_log action for every sign-in with BETA_ACCESS_PASSWORD; success = 1 for a founder account, 0 when refused */
export const ACCESS_PASSWORD_ACTION = "access-password-sign-in";
