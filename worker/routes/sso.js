import { serialize as serializeCookie } from "cookie";
import { recordAccessEvent } from "../lib/access-events.js";
import { dnsRecordCheck } from "../lib/dns.js";
import { betaAccessResponse, betaAccessStatus, createBetaSession } from "../lib/auth.js";
import { cookieValue, json, jsonNoStore, secureHeaders } from "../lib/http.js";
import { AGENCY_WORKSPACE_OWNERS_SQL, hasAgencyWorkspace } from "../lib/paid-features.js";
import { checkQuotaSet, constantTimeEqual, requestIpHash, sha256Hex } from "../lib/security.js";
import {
  authorizationUrl,
  emailDomain,
  exchangeCode,
  isPublicEmailDomain,
  pkceChallenge,
  randomUrlToken,
  ssoProvider,
  ssoProviders,
  verifyIdToken
} from "../lib/sso.js";
import { hourWindow, isoSecondsFromNow, normalizeDnsTxt } from "../lib/text.js";
import { body, parseJsonBody, z } from "../lib/validation.js";

const SSO_STATE_COOKIE = "sfk_sso_state";
const SSO_STATE_TTL_SECONDS = 600;
const SsoSettingsBody = body({ requireSso: z.boolean() });

const callbackPath = (providerId) => `/api/sso/${providerId}/callback`;
const redirectUri = (request, providerId) => `${new URL(request.url).origin}${callbackPath(providerId)}`;

const stateCookie = (request, value, maxAge) =>
  serializeCookie(SSO_STATE_COOKIE, value, {
    path: "/api/sso",
    httpOnly: true,
    sameSite: "lax",
    maxAge,
    secure: new URL(request.url).protocol === "https:"
  });

function safeReturnPath(value) {
  const path = String(value || "").trim();
  if (path.length > 200) return "/beta";
  if (!/^\/beta(\/[A-Za-z0-9._/-]*)?$/.test(path) || path.includes("..") || path.includes("//")) return "/beta";
  return path;
}

function redirect(request, location, cookies = []) {
  const headers = secureHeaders({
    location: location.startsWith("http") ? location : `${new URL(request.url).origin}${location}`,
    "cache-control": "no-store",
    "referrer-policy": "no-referrer"
  });
  for (const cookie of cookies) headers.append("set-cookie", cookie);
  return new Response(null, { status: 303, headers });
}

const failed = (request, outcome) =>
  redirect(request, `/beta?sso=${encodeURIComponent(outcome)}`, [stateCookie(request, "", 0)]);

async function ssoDomainRow(env, domain) {
  if (!domain) return null;
  return env.WAITLIST_DB.prepare(
    `SELECT d.domain, d.owner_email, d.require_sso FROM sso_domains d
     JOIN (${AGENCY_WORKSPACE_OWNERS_SQL}) a ON a.owner_email = d.owner_email
     WHERE d.domain = ? AND d.verified_at IS NOT NULL LIMIT 1`
  )
    .bind(domain)
    .first();
}

async function ssoRequiredForEmail(env, email) {
  if (!ssoProviders(env).length) return false;
  const row = await ssoDomainRow(env, emailDomain(email));
  return Boolean(row && Number(row.require_sso) === 1);
}

async function agencySignInAllowed(env, email) {
  const row = await env.WAITLIST_DB.prepare(
    `SELECT 1 AS ok FROM (${AGENCY_WORKSPACE_OWNERS_SQL}) w WHERE w.owner_email = ?
     UNION ALL SELECT 1 FROM team_members t JOIN (${AGENCY_WORKSPACE_OWNERS_SQL}) a ON a.owner_email = t.owner_email
       WHERE t.member_email = ? AND t.status IN ('active', 'invited')
     UNION ALL SELECT 1 FROM sso_domains d JOIN (${AGENCY_WORKSPACE_OWNERS_SQL}) a ON a.owner_email = d.owner_email
       WHERE d.domain = ? AND d.verified_at IS NOT NULL
     LIMIT 1`
  )
    .bind(email, email, emailDomain(email))
    .first();
  return Boolean(row);
}

function getSsoProviders(request, env) {
  return jsonNoStore({
    ok: true,
    providers: ssoProviders(env).map((id) => ({ id, name: ssoProvider(env, id)?.name || id }))
  });
}

async function startQuota(request, env) {
  const hour = hourWindow(new Date());
  return checkQuotaSet(env, [
    {
      bucket: `sso-start:ip:${hour.key}:${await requestIpHash(request)}`,
      limit: 30,
      windowStart: hour.key,
      resetAt: hour.resetAt,
      error: "Too many sign-in attempts from this network. Try again in an hour."
    }
  ]);
}

async function startSso(request, env, params) {
  const provider = ssoProvider(env, String(params?.provider || ""));
  if (!provider) return failed(request, "unavailable");
  if (!(await startQuota(request, env)).ok) return failed(request, "busy");
  const url = new URL(request.url);
  const state = randomUrlToken();
  const nonce = randomUrlToken();
  const verifier = randomUrlToken(48);
  const now = new Date().toISOString();
  await env.WAITLIST_DB.prepare(
    `INSERT INTO sso_states (state_hash, provider, verifier, nonce, return_to, created_at, expires_at, used_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, NULL)`
  )
    .bind(
      await sha256Hex(state),
      provider.id,
      verifier,
      nonce,
      safeReturnPath(url.searchParams.get("returnTo")),
      now,
      isoSecondsFromNow(SSO_STATE_TTL_SECONDS)
    )
    .run();
  const location = authorizationUrl(env, provider, {
    redirectUri: redirectUri(request, provider.id),
    state,
    nonce,
    challenge: await pkceChallenge(verifier),
    loginHint: String(url.searchParams.get("email") || "").slice(0, 254)
  });
  return redirect(request, location, [stateCookie(request, state, SSO_STATE_TTL_SECONDS)]);
}

async function consumeState(env, request, providerId, state) {
  const cookieState = cookieValue(request, SSO_STATE_COOKIE) || "";
  if (!state || !constantTimeEqual(state, cookieState)) return null;
  const stateHash = await sha256Hex(state);
  const now = new Date().toISOString();
  const row = await env.WAITLIST_DB.prepare(
    `SELECT state_hash, provider, verifier, nonce, return_to FROM sso_states
     WHERE state_hash = ? AND provider = ? AND used_at IS NULL AND expires_at > ? LIMIT 1`
  )
    .bind(stateHash, providerId, now)
    .first();
  if (!row) return null;
  const used = await env.WAITLIST_DB.prepare(
    `UPDATE sso_states SET used_at = ? WHERE state_hash = ? AND used_at IS NULL`
  )
    .bind(now, stateHash)
    .run();
  return Number(used.meta.changes) === 1 ? row : null;
}

async function finishSso(request, env, params) {
  const provider = ssoProvider(env, String(params?.provider || ""));
  if (!provider) return failed(request, "unavailable");
  const search = new URL(request.url).searchParams;
  const pending = await consumeState(env, request, provider.id, search.get("state") || "");
  if (!pending) return failed(request, "expired");
  if (search.get("error")) return failed(request, "denied");
  const code = search.get("code") || "";
  if (!code) return failed(request, "expired");
  let verified;
  try {
    const idToken = await exchangeCode(env, provider, {
      code,
      verifier: pending.verifier,
      redirectUri: redirectUri(request, provider.id)
    });
    verified = await verifyIdToken(env, provider, idToken, { nonce: pending.nonce });
  } catch (error) {
    console.error("SSO sign-in failed", provider.id, error instanceof Error ? error.message : "unknown");
    return failed(request, error?.name === "TimeoutError" ? `slow-${provider.id}` : "error");
  }
  if (!verified.ok) {
    console.error("SSO token rejected", provider.id, verified.reason);
    return failed(request, verified.reason === "unverified-email" ? "unverified" : "error");
  }
  const { email, hostedDomain } = verified.identity;
  if (!(await agencySignInAllowed(env, email))) return failed(request, "not-agency");
  const domainRule = await ssoDomainRow(env, emailDomain(email));
  if (domainRule && provider.id === "google" && hostedDomain !== domainRule.domain) {
    return failed(request, "workspace-required");
  }
  const session = await createBetaSession(request, env, {
    ownerEmail: email,
    inviteId: null,
    accessMode: "self-serve",
    signInMethod: domainRule ? "sso" : provider.id
  });
  await recordAccessEvent(env, {
    step: "session_created",
    ownerEmail: email,
    source: `sso-${provider.id}`,
    landingPath: pending.return_to,
    request,
    metadata: { accessMode: "self-serve", expiresAt: session.expiresAt }
  });
  return redirect(request, pending.return_to, [session.cookie, stateCookie(request, "", 0)]);
}

const verificationName = (domain) => `_seofixkit-sso.${domain}`;
const verificationValue = (token) => `seofixkit-sso=${token}`;

async function domainRow(env, domain) {
  if (!domain) return null;
  return env.WAITLIST_DB.prepare(
    `SELECT owner_email, require_sso, verify_token, verified_at FROM sso_domains WHERE domain = ? LIMIT 1`
  )
    .bind(domain)
    .first();
}

async function settingsFor(env, access) {
  const domain = emailDomain(access.ownerEmail);
  const unlocked = await hasAgencyWorkspace(env, access.ownerEmail, access);
  const row = await domainRow(env, domain);
  const mine = Boolean(row && row.owner_email === access.ownerEmail);
  return {
    ok: true,
    providers: ssoProviders(env),
    unlocked,
    domain,
    eligible: Boolean(domain) && !isPublicEmailDomain(domain),
    claimedByOther: Boolean(row && !mine && row.verified_at),
    requireSso: Boolean(mine && Number(row.require_sso) === 1),
    verified: Boolean(mine && row.verified_at),
    verification: mine
      ? { type: "TXT", name: verificationName(domain), value: verificationValue(row.verify_token) }
      : null
  };
}

async function getSsoSettings(request, env) {
  const access = await betaAccessStatus(request, env);
  if (!access.ok) return betaAccessResponse(access);
  return jsonNoStore(await settingsFor(env, access));
}

async function saveSsoSettings(request, env) {
  const access = await betaAccessStatus(request, env);
  if (!access.ok) return betaAccessResponse(access);
  const parsed = await parseJsonBody(request, SsoSettingsBody);
  if (parsed.error) return json(parsed.error, 400);
  const current = await settingsFor(env, access);
  if (!current.unlocked) {
    return json({ error: "Single sign-on comes with Agency Workspace.", code: "PAID_FEATURE_LOCKED" }, 402);
  }
  if (!current.providers.length) {
    return json({ error: "Single sign-on isn’t switched on for SEO Fix Kit yet." }, 409);
  }
  if (!current.eligible) {
    return json({ error: "Single sign-on needs a company email domain, not a personal email address." }, 400);
  }
  if (current.claimedByOther) {
    return json({ error: `Another account already manages sign-in for ${current.domain}.` }, 409);
  }
  const now = new Date().toISOString();
  if (parsed.data.requireSso && current.verification) {
    await env.WAITLIST_DB.prepare(
      `UPDATE sso_domains SET require_sso = 1, updated_at = ? WHERE domain = ? AND owner_email = ?`
    )
      .bind(now, current.domain, access.ownerEmail)
      .run();
  } else if (parsed.data.requireSso) {
    await env.WAITLIST_DB.prepare(
      `INSERT INTO sso_domains (domain, owner_email, require_sso, verify_token, verified_at, created_at, updated_at)
       VALUES (?, ?, 1, ?, NULL, ?, ?)
       ON CONFLICT(domain) DO UPDATE SET owner_email = excluded.owner_email, require_sso = 1,
         verify_token = excluded.verify_token, verified_at = NULL, updated_at = excluded.updated_at
       WHERE sso_domains.verified_at IS NULL`
    )
      .bind(current.domain, access.ownerEmail, randomUrlToken(18), now, now)
      .run();
  } else {
    await env.WAITLIST_DB.prepare(`DELETE FROM sso_domains WHERE domain = ? AND owner_email = ?`)
      .bind(current.domain, access.ownerEmail)
      .run();
  }
  return jsonNoStore(await settingsFor(env, access));
}

async function verifySsoDomain(request, env) {
  const access = await betaAccessStatus(request, env);
  if (!access.ok) return betaAccessResponse(access);
  const current = await settingsFor(env, access);
  if (!current.unlocked) {
    return json({ error: "Single sign-on comes with Agency Workspace.", code: "PAID_FEATURE_LOCKED" }, 402);
  }
  if (!current.verification) {
    return json({ error: "Turn on single sign-on first to get your DNS record." }, 409);
  }
  if (current.verified) return jsonNoStore(current);
  const check = await dnsRecordCheck(current.verification.name, "TXT", (data) =>
    normalizeDnsTxt(data).includes(current.verification.value)
  );
  if (!check.ok) return json({ ...current, error: check.error }, 409);
  const now = new Date().toISOString();
  await env.WAITLIST_DB.prepare(
    `UPDATE sso_domains SET verified_at = ?, updated_at = ? WHERE domain = ? AND owner_email = ? AND verified_at IS NULL`
  )
    .bind(now, now, current.domain, access.ownerEmail)
    .run();
  return jsonNoStore(await settingsFor(env, access));
}

export { finishSso, getSsoProviders, getSsoSettings, saveSsoSettings, ssoRequiredForEmail, startSso, verifySsoDomain };
