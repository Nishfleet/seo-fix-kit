import { isEmailConfigured } from "../../shared/fulfillment.js";
import {
  apiAccessResponse,
  apiAccessStatus,
  betaAccessResponse,
  betaAccessStatus,
  betaSessionTokenFromRequest,
  clearSessionCookies,
  createBetaSession,
  isFounderEmail,
  logAdminAction
} from "../lib/auth.js";
import { recordWorkspaceEvent } from "../lib/audit-log.js";
import { fetchPublicUrl, resolvesToPrivateAddress } from "../../shared/url-safety.js";
import { safeBetaReturnPath } from "../../shared/public-check/check-handoff.js";
import { dnsRecordCheck } from "../lib/dns.js";
import { localizedAccessLinkMessage } from "../lib/account-emails.js";
import { sendWorkerEmailWithRetry } from "../lib/email.js";
import { json, jsonNoStore } from "../lib/http.js";
import {
  checkQuotaSet,
  constantTimeEqual,
  releaseQuotaSet,
  randomToken,
  requestIpHash,
  sha256Hex,
  requestNetworkHash
} from "../lib/security.js";
import { apiProjectResponse, siteClaimResponse, siteVerificationText } from "../lib/serializers.js";
import { BULK_SITE_MAX_ROWS, bulkClaimSites, claimSiteForOwner, parseSiteList } from "../lib/site-claims.js";
import {
  claimHostFromInput,
  cleanAccessToken,
  cleanInviteCode,
  cleanText,
  dayWindow,
  hourWindow,
  isoSecondsFromNow,
  normalizeDnsTxt,
  isSafeUuid,
  normalizeEmail,
  workerAppHost
} from "../lib/text.js";
import { recordAccessEvent, isBeaconStep } from "../lib/access-events.js";
import { ssoRequiredForEmail } from "./sso.js";
import { body, email, number, optionalEmail, parseJsonBody, text, z } from "../lib/validation.js";
import { filterVisible } from "../lib/team-sites.js";
import { stopHostWork } from "../lib/site-lifecycle.js";
import { fillWorkspaceLanguage } from "../lib/workspace-settings.js";

/** @typedef {import("../lib/serializers.js").SiteClaimRow & { id: string, host: string, verification_token: string }} ClaimRow A site_claims row; id, host and verification_token are NOT NULL */
/** @typedef {{ token_hash: string, owner_email: string, expires_at: string, used_at?: string | null, code_hash?: string | null, code_attempts?: number | null }} AccessTokenRow An access_tokens row */
/** @typedef {{ id: string, owner_email: string, status: string, max_uses: number | null, used_count: number | null, expires_at: string | null }} BetaInviteRow A beta_invites row */
/** @typedef {{ funnelKey?: string, landingPath?: string, uiLanguage?: string }} TrackingInput The tracking fields every sign-in body carries */
/** @typedef {{ utm?: Partial<Record<string, string>> | null, ref?: string, source?: string, landingPath?: string, timeToSubmitMs?: number, firstReferrer?: string, [field: string]: unknown }} LeadInput The waitlist and access-link body fields a lead row keeps */
/** @typedef {{ ok: false, status: number, error: string }} InviteRefused */
/** @typedef {{ ok: true, inviteId: string | null, accessMode: string }} InviteAccepted */
/** @typedef {(input: string, init?: RequestInit) => Promise<Response>} Fetcher */
/** @typedef {{ fetcher?: Fetcher, privateAddressResolver?: (hostname: string) => boolean | Promise<boolean> }} VerifyOptions */

const trackingFields = { funnelKey: text(64), landingPath: text(500), source: text(80), uiLanguage: text(8) };
const firstTouchFields = { ref: text(120), firstReferrer: text(500) };
const trackingAliases = /** @type {const} */ ({ funnel_key: "funnelKey", landing_path: "landingPath" });

const botTrapFields = {
  company: z.unknown().optional().transform(Boolean),
  timeToSubmitMs: number().transform((ms) => Math.round(ms || 0))
};

const utmTag = { source: text(120), medium: text(120), campaign: text(180), term: text(180), content: text(180) };
const utmFields = {
  utm: z.object(utmTag).partial().nullish(),
  ...Object.fromEntries(Object.entries(utmTag).map(([key, schema]) => [`utm_${key}`, schema]))
};

/** @param {LeadInput} body */
const utmTags = (body) => {
  const tags = Object.fromEntries(Object.keys(utmTag).map((key) => [key, body.utm?.[key] || body[`utm_${key}`] || ""]));
  if (!tags.source && body.ref) tags.source = body.ref;
  return tags;
};

const emailText = z.string({ error: "Enter a valid email address." }).max(320).nullish();

const WaitlistBody = body(
  { ...trackingFields, ...firstTouchFields, ...botTrapFields, ...utmFields, email: emailText },
  trackingAliases
);

const AccessLinkRequestBody = body(
  {
    ...trackingFields,
    ...firstTouchFields,
    ...botTrapFields,
    ...utmFields,
    email: emailText,
    returnTo: text(2400)
  },
  /** @type {const} */ ({ ...trackingAliases, ownerEmail: "email", return_to: "returnTo" })
);

const AccessLinkVerifyBody = body({ ...trackingFields, token: text(200) }, trackingAliases);
const AccessCodeVerifyBody = body(
  { ...trackingFields, email: emailText, code: text(20) },
  /** @type {const} */ ({ ...trackingAliases, ownerEmail: "email" })
);

const AccessBeaconBody = body(
  { ...trackingFields, step: text(40), email: optionalEmail(), timeOnPageMs: number() },
  trackingAliases
);

const BetaLoginBody = body(
  { ...trackingFields, email: email("Enter your beta email address."), inviteCode: text(200) },
  /** @type {const} */ ({ ...trackingAliases, password: "inviteCode" })
);

const SiteClaimBody = body({ host: text(500), id: text(80) }, { url: "host", claimId: "id" });
const SiteClaimBulkBody = body({
  text: z.string().max(20_000).optional(),
  hosts: z.array(z.unknown()).max(500).optional()
});

/** @param {Request} request @param {TrackingInput} [body] */
const funnelKeyFromRequest = (request, body) =>
  cleanText(body?.funnelKey || request?.headers?.get?.("x-seofixkit-funnel-key") || "", 64);

/** @param {TrackingInput} body @param {string} [fallback] */
const landingPathFromRequest = (body, fallback = "/") => cleanText(body?.landingPath || fallback, 500) || fallback;

const ACCESS_LINK_TTL_SECONDS = 60 * 15;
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

const DEFAULT_INVITE_TTL_DAYS = 14;

/** @param {Request} request @param {Env} env */
async function joinWaitlist(request, env) {
  const parsed = await parseJsonBody(request, WaitlistBody);
  if (parsed.error) return json(parsed.error, 400);
  const body = parsed.data;
  if (body.company) return json({ ok: true, status: "joined" });

  const email = normalizeEmail(body.email);
  if (!email) return json({ error: "Enter a valid email address." }, 400);

  const quota = await waitlistQuotaStatus(request, env);
  if (!quota.ok) return jsonNoStore({ error: quota.error, resetAt: quota.resetAt }, 429);

  const source = body.source || "locked-homepage";
  const landingPath = body.landingPath || "/";
  await recordWaitlistLead(request, env, email, body);

  await recordAccessEvent(env, {
    step: "beta_submit",
    funnelKey: funnelKeyFromRequest(request, body),
    ownerEmail: email,
    source,
    landingPath,
    request,
    metadata: { submitMs: body.timeToSubmitMs }
  });

  return json({ ok: true, status: "joined" });
}

const ACCESS_EMAIL_FAILED = "We couldn't send the email. Try again in a minute, or sign in with Google.";

/** @param {Request} request @param {Env} env */
async function requestAccessLink(request, env) {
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
async function verifyAccessLink(request, env) {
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
async function verifyAccessCode(request, env) {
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
async function sendAccessLinkEmail(env, { ownerEmail, accessUrl, code, uiLanguage = "" }) {
  const expiresMinutes = Math.max(1, Math.round(ACCESS_LINK_TTL_SECONDS / 60));
  const message = await localizedAccessLinkMessage(env, { ownerEmail, accessUrl, code, expiresMinutes, uiLanguage });
  return sendWorkerEmailWithRetry(env, { to: ownerEmail, ...message });
}

/** @param {Request} request @param {Env} env @param {string} email @param {LeadInput} [body] @param {string} [sourceFallback] @param {string} [now] */
async function recordWaitlistLead(
  request,
  env,
  email,
  body = {},
  sourceFallback = "locked-homepage",
  now = new Date().toISOString()
) {
  const utm = utmTags(body);
  /** @param {string} column */
  const keep = (column) =>
    `CASE WHEN COALESCE(waitlist_leads.${column}, '') <> '' THEN waitlist_leads.${column} ELSE excluded.${column} END`;
  await env.WAITLIST_DB.prepare(
    `INSERT INTO waitlist_leads (email, source, utm_source, utm_medium, utm_campaign, utm_term, utm_content,
      landing_path, submit_ms, referrer, user_agent, country, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?,
      ?, ?, ?, ?, ?, ?) ON CONFLICT(email) DO UPDATE SET source = excluded.source, utm_source = ${keep("utm_source")},
      utm_medium = ${keep("utm_medium")}, utm_campaign = ${keep("utm_campaign")}, utm_term = ${keep("utm_term")},
      utm_content = ${keep("utm_content")}, landing_path = ${keep("landing_path")}, submit_ms = excluded.submit_ms,
      referrer = ${keep("referrer")}, user_agent = excluded.user_agent, country = excluded.country, updated_at =
      excluded.updated_at`
  )
    .bind(
      email,
      body.source || sourceFallback,
      utm.source,
      utm.medium,
      utm.campaign,
      utm.term,
      utm.content,
      body.landingPath || "/",
      body.timeToSubmitMs,
      externalReferrer(body.firstReferrer, request),
      cleanText(request.headers.get("user-agent") || "", 500),
      cleanText(request.cf?.country || "", 8),
      now,
      now
    )
    .run();
}

/** @param {string | undefined} firstReferrer @param {Request} request */
function externalReferrer(firstReferrer, request) {
  const own = new URL(request.url).hostname.replace(/^www\./, "");
  for (const candidate of [firstReferrer, request.headers.get("referer")]) {
    try {
      const url = new URL(candidate || "");
      if (!/^https?:$/.test(url.protocol)) continue;
      if (url.hostname.replace(/^www\./, "") === own) continue;
      return cleanText(url.origin + url.pathname, 500);
    } catch {
      continue;
    }
  }
  return "";
}

/** @param {Request} request @param {Env} env */
function signInOrigin(request, env) {
  const url = new URL(request.url);
  if (workerAppHost(url.host, env) || ["localhost", "127.0.0.1"].includes(url.hostname)) return url.origin;
  return String(env.SEOFIXKIT_APP_ORIGIN || "https://seofixkit.com").replace(/\/+$/, "");
}

/** @param {Request} request @param {Env} env */
async function betaLogin(request, env) {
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

/** @param {Request} request @param {Env} env */
async function betaSession(request, env) {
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
    expiresAt: access.expiresAt
  });
}

/** @param {Request} request @param {Env} env */
async function betaLogout(request, env) {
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

/** @param {Request} request @param {Env} env */
async function listSiteClaims(request, env) {
  const access = await betaAccessStatus(request, env);
  if (!access.ok) return betaAccessResponse(access);

  /** @type {D1Result<ClaimRow>} */
  const rows = await env.WAITLIST_DB.prepare(
    `SELECT * FROM site_claims WHERE owner_email = ? AND revoked_at IS NULL ORDER BY updated_at DESC LIMIT 50`
  )
    .bind(access.ownerEmail)
    .all();

  return jsonNoStore({
    ok: true,
    sites: filterVisible(access, rows.results, (row) => row.host).map(siteClaimResponse)
  });
}

/** @param {Request} request @param {Env} env */
async function createSiteClaim(request, env) {
  const access = await betaAccessStatus(request, env);
  if (!access.ok) return betaAccessResponse(access);

  const parsed = await parseJsonBody(request, SiteClaimBody);
  if (parsed.error) return jsonNoStore(parsed.error, 400);
  const claim = await claimSiteForOwner(env, access.ownerEmail, parsed.data.host, {
    unlimited: access.accessMode === "founder-override"
  });
  if ("error" in claim)
    return jsonNoStore({ error: claim.error, ...(claim.code ? { code: claim.code } : {}) }, claim.code ? 402 : 400);
  return jsonNoStore({ ok: true, site: siteClaimResponse(claim.row) });
}

/** @param {Request} request @param {Env} env */
async function createSiteClaimsBulk(request, env) {
  const access = await betaAccessStatus(request, env);
  if (!access.ok) return betaAccessResponse(access);

  const parsed = await parseJsonBody(request, SiteClaimBulkBody);
  if (parsed.error) return jsonNoStore(parsed.error, 400);
  const entries = parseSiteList(parsed.data.text, parsed.data.hosts);
  if (!entries.length) return jsonNoStore({ error: "Add at least one domain, one per line." }, 400);
  if (entries.length > BULK_SITE_MAX_ROWS)
    return jsonNoStore({ error: `Add up to ${BULK_SITE_MAX_ROWS} domains at a time.` }, 400);
  const outcome = await bulkClaimSites(env, access.ownerEmail, entries, {
    unlimited: access.accessMode === "founder-override"
  });
  return jsonNoStore({
    ok: true,
    results: outcome.results.map(({ row, ...result }) => ({ ...result, site: row ? siteClaimResponse(row) : null })),
    summary: outcome.summary,
    limit: outcome.limit
  });
}

/** @param {Env} env @param {string} ownerEmail @param {unknown} rawHost */
async function removeOwnerSite(env, ownerEmail, rawHost) {
  const host = String(rawHost || "")
    .trim()
    .toLowerCase()
    .replace(/^www\./, "");
  if (!/^[a-z0-9.-]+\.[a-z]{2,}$/.test(host)) return null;
  const now = new Date().toISOString();
  const revoked = await env.WAITLIST_DB.prepare(
    `UPDATE site_claims SET revoked_at = ?, updated_at = ? WHERE owner_email = ? AND host IN (?, ?) AND revoked_at IS NULL`
  )
    .bind(now, now, ownerEmail, host, `www.${host}`)
    .run();
  if (Number(revoked?.meta?.changes || 0) === 0) return null;
  const stopped = await stopHostWork(env, ownerEmail, host, { now });
  return {
    ok: true,
    host,
    stopped: Object.fromEntries(Object.entries(stopped).map(([key, list]) => [key, list.length]))
  };
}

/** @param {Request} request @param {Env} env */
async function removeSite(request, env) {
  const access = await betaAccessStatus(request, env);
  if (!access.ok) return betaAccessResponse(access);
  const raw = decodeURIComponent(new URL(request.url).pathname.split("/").pop() || "");
  const removed = await removeOwnerSite(env, access.ownerEmail, raw);
  if (!removed) return json({ error: "That site was not found." }, 404);
  return jsonNoStore(removed);
}

/** @param {Request} request @param {Env} env */
async function apiRemoveSite(request, env) {
  const access = await apiAccessStatus(request, env);
  if (!access.ok) return apiAccessResponse(access);
  const id = decodeURIComponent(new URL(request.url).pathname.match(/^\/v1\/projects\/([^/]+)$/)?.[1] || "");
  /** @type {{ host: string } | null} */
  const row = isSafeUuid(id)
    ? await env.WAITLIST_DB.prepare(
        `SELECT host FROM site_claims WHERE id = ? AND owner_email = ? AND revoked_at IS NULL LIMIT 1`
      )
        .bind(id, access.ownerEmail)
        .first()
    : null;
  if (!row?.host) return jsonNoStore({ error: "Site not found." }, 404);
  /** @param {unknown} value */
  const bare = (value) =>
    String(value || "")
      .trim()
      .toLowerCase()
      .replace(/^https?:\/\//, "")
      .replace(/^www\./, "")
      .replace(/[/?#].*$/, "");
  const confirm = new URL(request.url).searchParams.get("confirm_host");
  if (confirm !== null && bare(confirm) !== bare(row.host))
    return jsonNoStore(
      {
        error: `confirm_host doesn't match this site (${row.host}). Confirm the domain and try again.`,
        code: "CONFIRM_MISMATCH"
      },
      409
    );
  const removed = await removeOwnerSite(env, access.ownerEmail, row.host);
  if (!removed) return jsonNoStore({ error: "Site not found." }, 404);
  return jsonNoStore(removed);
}

/** @param {Request} request @param {Env} env */
async function verifySiteClaim(request, env) {
  const access = await betaAccessStatus(request, env);
  if (!access.ok) return betaAccessResponse(access);

  const parsed = await parseJsonBody(request, SiteClaimBody);
  if (parsed.error) return jsonNoStore(parsed.error, 400);
  const claimId = parsed.data.id;
  const host = claimHostFromInput(parsed.data.host);
  /** @type {ClaimRow | null} */
  const row = claimId
    ? await env.WAITLIST_DB.prepare(
        `SELECT * FROM site_claims WHERE id = ? AND owner_email = ? AND revoked_at IS NULL LIMIT 1`
      )
        .bind(claimId, access.ownerEmail)
        .first()
    : host
      ? await env.WAITLIST_DB.prepare(
          `SELECT * FROM site_claims WHERE host = ? AND owner_email = ? AND revoked_at IS NULL ORDER BY created_at DESC
            LIMIT 1`
        )
          .bind(host, access.ownerEmail)
          .first()
      : null;

  if (!row?.id)
    return jsonNoStore(
      { error: "That site verification was not found. Start verification again from your account." },
      404
    );

  const now = new Date().toISOString();
  if (await checkSiteClaim(env, row, now)) {
    /** @type {ClaimRow | null} */
    const updated = await env.WAITLIST_DB.prepare(`SELECT * FROM site_claims WHERE id = ? LIMIT 1`)
      .bind(row.id)
      .first();
    if (!updated)
      return jsonNoStore(
        { error: "That site verification was not found. Start verification again from your account." },
        404
      );
    return jsonNoStore({ ok: true, verified: true, site: siteClaimResponse(updated) });
  }

  await env.WAITLIST_DB.prepare(`UPDATE site_claims SET last_checked_at = ?, updated_at = ? WHERE id = ?`)
    .bind(now, now, row.id)
    .run();
  /** @type {ClaimRow | null} */
  const updated = await env.WAITLIST_DB.prepare(`SELECT * FROM site_claims WHERE id = ? LIMIT 1`).bind(row.id).first();
  if (!updated)
    return jsonNoStore(
      { error: "That site verification was not found. Start verification again from your account." },
      404
    );
  return jsonNoStore({
    ok: true,
    verified: false,
    site: siteClaimResponse(/** @type {ClaimRow} selected by the id just read */ (updated)),
    message:
      "We couldn’t find the tag, DNS record or file yet. Leave it in place: we keep checking every 15 minutes for a week and verify the site as soon as it shows up."
  });
}

/** @param {Request} request @param {Env} env */
async function apiVerifySite(request, env) {
  const access = await apiAccessStatus(request, env);
  if (!access.ok) return apiAccessResponse(access);
  const id = decodeURIComponent(new URL(request.url).pathname.match(/^\/v1\/projects\/([^/]+)\/verify$/)?.[1] || "");
  /** @type {ClaimRow | null} */
  const row = isSafeUuid(id)
    ? await env.WAITLIST_DB.prepare(
        `SELECT * FROM site_claims WHERE id = ? AND owner_email = ? AND revoked_at IS NULL LIMIT 1`
      )
        .bind(id, access.ownerEmail)
        .first()
    : null;
  if (!row?.id) return jsonNoStore({ error: "Site not found." }, 404);
  const now = new Date().toISOString();
  const verified = row.status === "verified" || (await checkSiteClaim(env, row, now));
  if (!verified)
    await env.WAITLIST_DB.prepare(`UPDATE site_claims SET last_checked_at = ?, updated_at = ? WHERE id = ?`)
      .bind(now, now, row.id)
      .run();
  /** @type {ClaimRow | null} */
  const updated = await env.WAITLIST_DB.prepare(`SELECT * FROM site_claims WHERE id = ? LIMIT 1`).bind(row.id).first();
  if (!updated) return jsonNoStore({ error: "Site not found." }, 404);
  return jsonNoStore({
    ok: true,
    verified,
    project: apiProjectResponse(/** @type {ClaimRow} selected by the id just read */ (updated)),
    ...(verified
      ? {}
      : {
          message: "Not verified yet. Add the DNS record, meta tag or file in project.verification, then check again."
        })
  });
}

/** @param {Env} env @param {ClaimRow} row @param {string} now */
async function checkSiteClaim(env, row, now) {
  const [metaVerified, dnsVerified, fileVerified] = await Promise.all([
    verifySiteClaimMetaTag(row.host, row.verification_token),
    verifySiteClaimDns(row.host, row.verification_token),
    verifySiteClaimHttpsFile(row.host, row.verification_token)
  ]);
  if (!metaVerified.ok && !dnsVerified.ok && !fileVerified.ok) return false;
  const method = metaVerified.ok ? "meta-tag" : dnsVerified.ok ? "dns-txt" : "https-file";
  await env.WAITLIST_DB.prepare(
    `UPDATE site_claims SET status = 'verified', verification_method = ?, verified_at = COALESCE(verified_at, ?),
      last_checked_at = ?, updated_at = ? WHERE id = ?`
  )
    .bind(method, now, now, now, row.id)
    .run();
  return true;
}

/** @param {Env} env @param {{ now?: Date, limit?: number }} [options] */
async function recheckPendingSiteClaims(env, { now = new Date(), limit = 20 } = {}) {
  const iso = now.toISOString();
  const since = new Date(now.getTime() - 7 * 86_400_000).toISOString();
  const quiet = new Date(now.getTime() - 10 * 60_000).toISOString();
  /** @type {D1Result<ClaimRow>} */
  const pending = await env.WAITLIST_DB.prepare(
    `SELECT * FROM site_claims WHERE status = 'pending' AND revoked_at IS NULL AND created_at >= ? AND (last_checked_at
      IS NULL OR last_checked_at <= ?) ORDER BY COALESCE(last_checked_at, created_at) LIMIT ?`
  )
    .bind(since, quiet, limit)
    .all();
  const { results = [] } = pending;
  let verified = 0;
  for (const row of results) {
    if (await checkSiteClaim(env, row, iso)) verified += 1;
    else {
      await env.WAITLIST_DB.prepare(`UPDATE site_claims SET last_checked_at = ? WHERE id = ?`).bind(iso, row.id).run();
    }
  }
  return { checked: results.length, verified };
}

/** @param {string} host @param {string} token @param {VerifyOptions} [options] */
async function verifySiteClaimMetaTag(
  host,
  token,
  { fetcher, privateAddressResolver = resolvesToPrivateAddress } = {}
) {
  try {
    const { response } = await fetchPublicUrl(
      fetcher,
      `https://${host}/`,
      {
        headers: { accept: "text/html", "user-agent": "SEOFixKit-Verify/1.0 (+https://seofixkit.com/bot)" },
        signal: AbortSignal.timeout(10_000)
      },
      { privateAddressResolver }
    );
    if (!response.ok) return { ok: false };
    const html = await readSmallText(response, 512 * 1024);
    const tags = html.match(/<meta\b[^>]*>/gi) || [];
    const matched = tags.some(
      (tag) =>
        /name\s*=\s*["']?seofixkit-site-verification["']?/i.test(tag) &&
        new RegExp(`content\\s*=\\s*["']?${token.replace(/[^A-Za-z0-9_-]/g, "")}["'\\s/>]`).test(tag)
    );
    return { ok: matched };
  } catch {
    return { ok: false };
  }
}

/** @param {string} host @param {string} token */
const verifySiteClaimDns = (host, token) =>
  dnsRecordCheck(`_seofixkit.${host}`, "TXT", (/** @type {any} DNS-over-HTTPS answer (vendor JSON) */ data) =>
    normalizeDnsTxt(data).includes(siteVerificationText(token))
  );

/** @param {string} host @param {string} token @param {VerifyOptions} [options] */
async function verifySiteClaimHttpsFile(
  host,
  token,
  { fetcher, privateAddressResolver = resolvesToPrivateAddress } = {}
) {
  const expected = siteVerificationText(token);
  try {
    const { response } = await fetchPublicUrl(
      fetcher,
      `https://${host}/.well-known/seofixkit.txt`,
      { headers: { accept: "text/plain" }, signal: AbortSignal.timeout(10_000) },
      { privateAddressResolver }
    );
    if (!response.ok)
      return {
        ok: false,
        error: "The verification file was not found. Upload it to the path shown, then check again."
      };
    const text = await readSmallText(response, 8192);
    return text.includes(expected)
      ? { ok: true }
      : {
          ok: false,
          error:
            "The verification file is there, but its contents do not match. Copy the exact token shown, then check again."
        };
  } catch {
    return {
      ok: false,
      error:
        "We could not reach your site to read the verification file. Make sure the site is online, then check again."
    };
  }
}

/** @param {Response} response @param {number} maxBytes */
async function readSmallText(response, maxBytes) {
  const reader = response.body?.getReader?.();
  if (!reader) return "";
  /** @type {Uint8Array[]} */
  const chunks = [];
  let total = 0;
  while (total < maxBytes) {
    const { done, value } = await reader.read();
    if (done) break;
    if (!value) continue;
    const remaining = maxBytes - total;
    chunks.push(value.slice(0, remaining));
    total += Math.min(value.byteLength, remaining);
    if (value.byteLength > remaining) break;
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder().decode(bytes);
}

function randomInviteCode() {
  const bytes = new Uint8Array(12);
  crypto.getRandomValues(bytes);
  return [...bytes].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

/** @param {Request} request @param {Env} env */
async function waitlistQuotaStatus(request, env) {
  const hour = hourWindow(new Date());
  const ipHash = await requestNetworkHash(request, env);
  return checkQuotaSet(env, [
    {
      bucket: `waitlist:ip:${hour.key}:${ipHash}`,
      limit: 20,
      windowStart: hour.key,
      resetAt: hour.resetAt,
      error: "Too many waitlist sign-ups from this network. Try again in an hour."
    }
  ]);
}

/** @param {Request} request @param {Env} env @param {string} [ownerEmail] @param {string} [inviteCodeHash] */
async function loginQuotaStatus(request, env, ownerEmail = "", inviteCodeHash = "") {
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

/** @param {Request} request @param {Env} env @param {string} [ownerEmail] */
async function accessLinkQuotaStatus(request, env, ownerEmail = "") {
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

/** @type {Readonly<InviteRefused>} */
const INVITE_NOT_FOUND = Object.freeze({
  ok: false,
  status: 401,
  error: "That invite code was not found. Check it for typos, or sign in with an email link."
});

/** @param {Request} request @param {Env} env @param {string} ownerEmail @param {string} inviteCode @param {string} inviteCodeHash
 * @returns {Promise<InviteAccepted | Readonly<InviteRefused>>} */
async function inviteAccessStatus(request, env, ownerEmail, inviteCode, inviteCodeHash) {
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

/** @param {Request} request @param {Env} env */
async function recordAccessBeacon(request, env) {
  const parsed = await parseJsonBody(request, AccessBeaconBody);
  if (parsed.error) return new Response(null, { status: 204 });
  const body = parsed.data;
  const step = body.step;
  if (!isBeaconStep(step)) return jsonNoStore({ error: "Unknown step." }, 400);
  const quota = await accessBeaconQuotaStatus(request, env);
  if (!quota.ok) return new Response(null, { status: 204 });
  const ownerEmail = body.email;
  await recordAccessEvent(env, {
    step,
    funnelKey: funnelKeyFromRequest(request, body),
    ownerEmail,
    source: body.source || "spa-beacon",
    landingPath: landingPathFromRequest(body, "/"),
    request,
    metadata: { beacon: true, timeOnPageMs: body.timeOnPageMs === undefined ? null : Math.round(body.timeOnPageMs) }
  });
  return new Response(null, { status: 204 });
}

/** @param {Request} request @param {Env} env */
async function accessBeaconQuotaStatus(request, env) {
  const hour = hourWindow(new Date());
  const ipHash = await requestNetworkHash(request, env);
  return checkQuotaSet(env, [
    {
      bucket: `beacon:ip:${hour.key}:${ipHash}`,
      limit: 240,
      windowStart: hour.key,
      resetAt: hour.resetAt,
      error: "Too many activation beacons from this network."
    }
  ]);
}

export {
  apiVerifySite,
  dnsRecordCheck,
  recheckPendingSiteClaims,
  ACCESS_LINK_TTL_SECONDS,
  DEFAULT_INVITE_TTL_DAYS,
  accessBeaconQuotaStatus,
  accessLinkQuotaStatus,
  betaLogin,
  betaLogout,
  betaSession,
  createSiteClaim,
  createSiteClaimsBulk,
  inviteAccessStatus,
  joinWaitlist,
  listSiteClaims,
  loginQuotaStatus,
  removeSite,
  apiRemoveSite,
  randomInviteCode,
  readSmallText,
  recordAccessBeacon,
  verifyAccessCode,
  recordWaitlistLead,
  requestAccessLink,
  safeBetaReturnPath,
  sendAccessLinkEmail,
  verifyAccessLink,
  verifySiteClaim,
  verifySiteClaimDns,
  verifySiteClaimMetaTag,
  verifySiteClaimHttpsFile,
  waitlistQuotaStatus
};
