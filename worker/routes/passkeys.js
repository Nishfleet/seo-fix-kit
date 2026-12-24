import { jsonNoStore } from "../lib/http.js";
import { ssoRequiredForEmail } from "./sso.js";
import { loadAllowlist } from "../lib/ip-allowlist.js";
import {
  betaAccessResponse,
  betaAccessStatus,
  betaSessionTokenFromRequest,
  clearSessionCookies,
  createBetaSession
} from "../lib/auth.js";
import { PasskeyError, clientChallenge, newChallenge, verifyAssertion, verifyRegistration } from "../lib/passkeys.js";
import { checkQuotaSet, sha256Hex, requestNetworkHash } from "../lib/security.js";
import { cleanText, hourWindow, isoSecondsFromNow } from "../lib/text.js";
import { body, parseJsonBody, text, z } from "../lib/validation.js";
import {
  PASSKEY_HOLD_HOURS,
  ownersRequiringPasskey,
  passkeyHoldEnd,
  passkeyHoldsFor,
  strongSignIn
} from "../lib/workspace-security.js";
import { recordWorkspaceEvent } from "../lib/audit-log.js";
import { cancelPendingEmailChanges } from "../lib/email-change.js";
import {
  passkeyBlockedMessage,
  passkeyChangeMessage,
  teammateJoinedMessage,
  teammatePasskeyMessage
} from "../lib/account-emails.js";
import { dictionaryFor, localizeEmail, recipientLanguage } from "../lib/email-language.js";
import { sendWorkerEmail } from "../lib/email.js";
import { isEmailConfigured } from "../../shared/fulfillment.js";

const CHALLENGE_TTL_SECONDS = 5 * 60;
const MAX_PASSKEYS = 10;
const SESSION_ID_LENGTH = 16;

const field = () => text(16_384);
const RegisterBody = body({
  id: field(),
  rawId: field(),
  clientDataJSON: field(),
  authenticatorData: field(),
  publicKey: field(),
  publicKeyAlgorithm: z.coerce.number().int(),
  transports: z.array(z.string().max(20)).max(10).optional(),
  name: text(60)
});
const AssertionBody = body({
  id: field(),
  clientDataJSON: field(),
  authenticatorData: field(),
  signature: field()
});
const RenameBody = body({ name: text(60) });
const RevokeBody = body({ id: text(SESSION_ID_LENGTH) });
const RevokeAllBody = body({ includeThisDevice: z.boolean().optional(), keepApiKeys: z.boolean().optional() });

const CONNECTED_APP_SQL = `(scopes_json LIKE '%"mcp:oauth"%' OR scopes_json = '["extension"]')`;

const rpOf = (request) => {
  const url = new URL(request.url);
  return { id: url.hostname, origin: url.origin };
};

const pathId = (request, prefix) => {
  const id = decodeURIComponent(new URL(request.url).pathname.slice(prefix.length).split("/")[0] || "");
  return /^[A-Za-z0-9_-]{16,1400}$/.test(id) ? id : "";
};

async function issueChallenge(env, purpose, ownerEmail = "") {
  const challenge = newChallenge();
  await env.WAITLIST_DB.prepare(
    `INSERT INTO passkey_challenges (challenge, owner_email, purpose, expires_at) VALUES (?, ?, ?, ?)`
  )
    .bind(challenge, ownerEmail, purpose, isoSecondsFromNow(CHALLENGE_TTL_SECONDS))
    .run();
  return challenge;
}

async function consumeChallenge(env, challenge, purpose, ownerEmail = "") {
  if (!challenge) return false;
  const now = new Date().toISOString();
  const update = await env.WAITLIST_DB.prepare(
    `UPDATE passkey_challenges SET used_at = ? WHERE challenge = ? AND purpose = ? AND owner_email = ? AND used_at IS
      NULL AND expires_at > ?`
  )
    .bind(now, challenge, purpose, ownerEmail, now)
    .run();
  return Number(update?.meta?.changes || 0) === 1;
}

const passkeyError = (error) => {
  if (error instanceof PasskeyError) return jsonNoStore({ error: error.message }, 400);
  throw error;
};

function deviceLabel(userAgent = "") {
  const ua = String(userAgent);
  const browser = /Edg\//.test(ua)
    ? "Edge"
    : /OPR\//.test(ua)
      ? "Opera"
      : /Firefox\//.test(ua)
        ? "Firefox"
        : /Chrome\//.test(ua)
          ? "Chrome"
          : /Safari\//.test(ua)
            ? "Safari"
            : "";
  const os = /iPhone|iPad/.test(ua)
    ? "iOS"
    : /Android/.test(ua)
      ? "Android"
      : /Mac OS X|Macintosh/.test(ua)
        ? "macOS"
        : /Windows/.test(ua)
          ? "Windows"
          : /CrOS/.test(ua)
            ? "ChromeOS"
            : /Linux/.test(ua)
              ? "Linux"
              : "";
  if (browser && os) return `${browser} on ${os}`;
  return browser || os || "Unknown device";
}

const passkeyResponse = (row) => ({
  id: row.credential_id,
  name: row.name || "Passkey",
  createdAt: row.created_at,
  lastUsedAt: row.last_used_at || null,
  ...(row.held_until && row.held_until > new Date().toISOString() ? { heldUntil: row.held_until } : {})
});

async function getAccountSecurity(request, env) {
  const access = await betaAccessStatus(request, env);
  if (!access.ok) return betaAccessResponse(access);
  const now = new Date().toISOString();
  const [passkeys, sessions, allowlist, holds, tokens] = await Promise.all([
    env.WAITLIST_DB.prepare(
      `SELECT credential_id, name, created_at, last_used_at, held_until FROM passkeys WHERE owner_email = ?
        ORDER BY created_at`
    )
      .bind(access.ownerEmail)
      .all(),
    env.WAITLIST_DB.prepare(
      `SELECT token_hash, created_at, last_seen_at, user_agent, country, sign_in_method FROM beta_sessions WHERE
        owner_email = ? AND revoked_at IS NULL AND expires_at > ? ORDER BY last_seen_at DESC LIMIT 50`
    )
      .bind(access.ownerEmail, now)
      .all(),
    loadAllowlist(env, access.ownerEmail),
    passkeyHoldsFor(env, access.ownerEmail).catch(() => new Map()),
    env.WAITLIST_DB.prepare(
      `SELECT SUM(CASE WHEN ${CONNECTED_APP_SQL} THEN 1 ELSE 0 END) AS apps, SUM(CASE WHEN ${CONNECTED_APP_SQL} THEN 0
        ELSE 1 END) AS keys FROM api_tokens WHERE owner_email = ? AND status = 'active'`
    )
      .bind(access.ownerEmail)
      .first()
  ]);
  return jsonNoStore({
    ok: true,
    allowedNetworks: allowlist.length,
    connectedApps: Number(tokens?.apps || 0),
    apiKeys: Number(tokens?.keys || 0),
    passkeys: passkeys.results.map((row) =>
      passkeyResponse({ ...row, held_until: holds.get(String(row.credential_id)) || null })
    ),
    sessions: sessions.results.map((row) => ({
      id: String(row.token_hash).slice(0, SESSION_ID_LENGTH),
      device: deviceLabel(row.user_agent),
      country: row.country || "",
      method: row.sign_in_method || "email-link",
      createdAt: row.created_at,
      lastSeenAt: row.last_seen_at,
      current: row.token_hash === access.sessionHash
    }))
  });
}

const STEP_UP = {
  error:
    "To add another passkey, sign in with one you already have. Lost it? Remove it below, then add a new one. We email you about every change.",
  code: "PASSKEY_STEP_UP"
};

const needsStepUp = (access, count) => count > 0 && !strongSignIn(access.signInMethod);

async function passkeyCount(env, ownerEmail) {
  const row = await env.WAITLIST_DB.prepare(`SELECT COUNT(*) AS n FROM passkeys WHERE owner_email = ?`)
    .bind(ownerEmail)
    .first();
  return Number(row?.n || 0);
}

async function sendLocalized(env, to, build, tag) {
  try {
    const language = await recipientLanguage(env, to).catch(() => "en");
    const message = await localizeEmail(build, await dictionaryFor(env, language), language);
    await sendWorkerEmail(env, { to, ...message, tag });
  } catch (error) {
    console.error("Passkey change email failed", error?.message || "");
  }
}

const hoursUntil = (until) =>
  until ? Math.max(1, Math.ceil((Date.parse(until) - Date.now()) / 3_600_000) || PASSKEY_HOLD_HOURS) : 0;

async function announcePasskeyChange(env, request, { email, name, added, owners }) {
  const notices = owners.map((item) =>
    typeof item === "string"
      ? { owner: item, heldHours: 0 }
      : { owner: item.owner, heldHours: hoursUntil(item.waitsUntil) }
  );
  await Promise.all(
    notices.map(({ owner, heldHours }) =>
      recordWorkspaceEvent(env, request, {
        ownerEmail: owner,
        action: added ? "passkey.added" : "passkey.removed",
        target: `${name}, by teammate ${email}${heldHours ? `, waiting ${heldHours} h for approval` : ""}`,
        actor: email
      })
    )
  );
  if (!isEmailConfigured(env)) return;
  await Promise.all([
    sendLocalized(env, email, (t) => passkeyChangeMessage({ name, added, t }), "passkey-change"),
    ...notices.map(({ owner, heldHours }) =>
      sendLocalized(
        env,
        owner,
        (t) => teammatePasskeyMessage({ teammate: email, name, added, heldHours, t }),
        "teammate-passkey-change"
      )
    )
  ]);
}

export async function notifyTeammateJoined(env, ownerEmail, teammate, held) {
  if (isEmailConfigured(env))
    await sendLocalized(
      env,
      ownerEmail,
      (t) => teammateJoinedMessage({ teammate, held, heldHours: PASSKEY_HOLD_HOURS, t }),
      "teammate-joined"
    );
}

export async function notifyPasskeyBlocked(env, email, name, ownerEmail) {
  if (isEmailConfigured(env))
    await sendLocalized(env, email, (t) => passkeyBlockedMessage({ name, ownerEmail, t }), "passkey-change");
}

export async function endPasskeySessions(env, credentialId, ownerEmail) {
  await env.WAITLIST_DB.prepare(
    `UPDATE beta_sessions SET revoked_at = ? WHERE owner_email = ? AND revoked_at IS NULL AND (passkey_id = ? OR
      (sign_in_method = 'passkey' AND passkey_id IS NULL))`
  )
    .bind(new Date().toISOString(), ownerEmail, credentialId)
    .run();
}

async function passkeyRegisterOptions(request, env) {
  const access = await betaAccessStatus(request, env);
  if (!access.ok) return betaAccessResponse(access);
  const existing = await env.WAITLIST_DB.prepare(`SELECT credential_id FROM passkeys WHERE owner_email = ?`)
    .bind(access.ownerEmail)
    .all();
  if (existing.results.length >= MAX_PASSKEYS) {
    return jsonNoStore({ error: `You can add up to ${MAX_PASSKEYS} passkeys. Remove one first.` }, 400);
  }
  if (needsStepUp(access, existing.results.length)) return jsonNoStore(STEP_UP, 403);
  const rp = rpOf(request);
  const challenge = await issueChallenge(env, "register", access.ownerEmail);
  return jsonNoStore({
    ok: true,
    options: {
      challenge,
      rp: { id: rp.id, name: "SEO Fix Kit" },
      user: {
        id: (await sha256Hex(`passkey-user:${access.ownerEmail}`)).slice(0, 43),
        name: access.ownerEmail,
        displayName: access.ownerEmail
      },
      pubKeyCredParams: [-7, -8, -257].map((alg) => ({ type: "public-key", alg })),
      authenticatorSelection: { residentKey: "required", requireResidentKey: true, userVerification: "preferred" },
      excludeCredentials: existing.results.map((row) => ({ type: "public-key", id: row.credential_id })),
      attestation: "none",
      timeout: CHALLENGE_TTL_SECONDS * 1000
    }
  });
}

async function weakOrigin(env, access) {
  if (access.signInMethod === "sso") return false;
  if (access.signInMethod !== "passkey" || !access.passkeyId) return true;
  const parent = await env.WAITLIST_DB.prepare(`SELECT weak_origin FROM passkeys WHERE credential_id = ?`)
    .bind(access.passkeyId)
    .first();
  return !parent || Number(parent.weak_origin) !== 0;
}

async function registerPasskey(request, env) {
  const access = await betaAccessStatus(request, env);
  if (!access.ok) return betaAccessResponse(access);
  const parsed = await parseJsonBody(request, RegisterBody);
  if (parsed.error) return jsonNoStore(parsed.error, 400);
  if (needsStepUp(access, await passkeyCount(env, access.ownerEmail))) return jsonNoStore(STEP_UP, 403);
  const challenge = clientChallenge(parsed.data);
  if (!(await consumeChallenge(env, challenge, "register", access.ownerEmail))) {
    return jsonNoStore({ error: "This passkey request expired. Try again." }, 400);
  }
  const rp = rpOf(request);
  let verified;
  try {
    verified = await verifyRegistration({ body: parsed.data, challenge, origin: rp.origin, rpId: rp.id });
  } catch (error) {
    return passkeyError(error);
  }
  const now = new Date().toISOString();
  const name = cleanText(parsed.data.name, 60) || deviceLabel(request.headers.get("user-agent"));
  const owners = await ownersRequiringPasskey(env, access.ownerEmail).catch(() => []);
  const weak = await weakOrigin(env, access);
  const addHold = owners.length > 0 && !strongSignIn(access.signInMethod);
  const heldUntil = addHold ? new Date(Date.now() + PASSKEY_HOLD_HOURS * 3_600_000).toISOString() : null;
  const insert = await env.WAITLIST_DB.prepare(
    `INSERT INTO passkeys (credential_id, owner_email, public_key, algorithm, sign_count, transports, name, created_at,
      held_until, weak_origin) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(credential_id) DO NOTHING`
  )
    .bind(
      verified.credentialId,
      access.ownerEmail,
      verified.publicKey,
      verified.algorithm,
      verified.signCount,
      verified.transports.join(","),
      name,
      now,
      heldUntil,
      weak ? 1 : 0
    )
    .run();
  if (Number(insert?.meta?.changes || 0) !== 1) {
    return jsonNoStore({ error: "This passkey is already saved." }, 409);
  }
  const holds = await Promise.all(
    owners.map((owner) => passkeyHoldEnd(env, owner, verified.credentialId).catch(() => heldUntil || ""))
  );
  const waitsUntil = holds.slice().sort().at(-1) || null;
  await announcePasskeyChange(env, request, {
    email: access.ownerEmail,
    name,
    added: true,
    owners: owners.map((owner, index) => ({ owner, waitsUntil: holds[index] }))
  });
  return jsonNoStore({
    ok: true,
    passkey: passkeyResponse({
      credential_id: verified.credentialId,
      name,
      created_at: now,
      last_used_at: null,
      held_until: waitsUntil
    })
  });
}

async function renamePasskey(request, env) {
  const access = await betaAccessStatus(request, env);
  if (!access.ok) return betaAccessResponse(access);
  const id = pathId(request, "/api/passkeys/");
  const parsed = await parseJsonBody(request, RenameBody);
  if (parsed.error) return jsonNoStore(parsed.error, 400);
  if (!parsed.data.name) return jsonNoStore({ error: "Give the passkey a name." }, 400);
  const update = await env.WAITLIST_DB.prepare(
    `UPDATE passkeys SET name = ? WHERE credential_id = ? AND owner_email = ?`
  )
    .bind(parsed.data.name, id, access.ownerEmail)
    .run();
  if (Number(update?.meta?.changes || 0) !== 1) return jsonNoStore({ error: "Passkey not found." }, 404);
  return jsonNoStore({ ok: true });
}

async function deletePasskey(request, env) {
  const access = await betaAccessStatus(request, env);
  if (!access.ok) return betaAccessResponse(access);
  const id = pathId(request, "/api/passkeys/");
  const row = await env.WAITLIST_DB.prepare(`SELECT name FROM passkeys WHERE credential_id = ? AND owner_email = ?`)
    .bind(id, access.ownerEmail)
    .first();
  const removed = await env.WAITLIST_DB.prepare(`DELETE FROM passkeys WHERE credential_id = ? AND owner_email = ?`)
    .bind(id, access.ownerEmail)
    .run();
  if (Number(removed?.meta?.changes || 0) !== 1) return jsonNoStore({ error: "Passkey not found." }, 404);
  await endPasskeySessions(env, id, access.ownerEmail);
  await env.WAITLIST_DB.prepare(`DELETE FROM passkey_approvals WHERE credential_id = ?`).bind(id).run();
  await announcePasskeyChange(env, request, {
    email: access.ownerEmail,
    name: row?.name || "Passkey",
    added: false,
    owners: await ownersRequiringPasskey(env, access.ownerEmail).catch(() => [])
  });
  return jsonNoStore({ ok: true });
}

async function passkeyLoginQuota(request, env) {
  const hour = hourWindow(new Date());
  return checkQuotaSet(env, [
    {
      bucket: `passkey-login:ip:${hour.key}:${await requestNetworkHash(request, env)}`,
      limit: 30,
      windowStart: hour.key,
      resetAt: hour.resetAt,
      error: "Too many passkey sign-in attempts from this network. Use an email link, or try again in an hour."
    }
  ]);
}

async function passkeyLoginOptions(request, env) {
  const quota = await passkeyLoginQuota(request, env);
  if (!quota.ok) return jsonNoStore({ error: quota.error, resetAt: quota.resetAt }, 429);
  const challenge = await issueChallenge(env, "login");
  return jsonNoStore({
    ok: true,
    options: {
      challenge,
      rpId: rpOf(request).id,
      userVerification: "preferred",
      allowCredentials: [],
      timeout: CHALLENGE_TTL_SECONDS * 1000
    }
  });
}

async function passkeyLogin(request, env) {
  const parsed = await parseJsonBody(request, AssertionBody);
  if (parsed.error) return jsonNoStore(parsed.error, 400);
  const challenge = clientChallenge(parsed.data);
  if (!(await consumeChallenge(env, challenge, "login"))) {
    return jsonNoStore({ error: "This passkey request expired. Try again." }, 400);
  }
  const credential = await env.WAITLIST_DB.prepare(
    `SELECT credential_id, owner_email, public_key, algorithm, sign_count FROM passkeys WHERE credential_id = ? LIMIT 1`
  )
    .bind(parsed.data.id)
    .first();
  if (!credential?.credential_id) {
    return jsonNoStore(
      { error: "This passkey isn't linked to an account. Sign in with an email link, then add it under Billing." },
      401
    );
  }
  if (await ssoRequiredForEmail(env, credential.owner_email)) {
    return jsonNoStore(
      { error: "Your team signs in with Google or Microsoft. Use one of the buttons above.", code: "SSO_REQUIRED" },
      403
    );
  }
  const rp = rpOf(request);
  let verified;
  try {
    verified = await verifyAssertion({ body: parsed.data, credential, challenge, origin: rp.origin, rpId: rp.id });
  } catch (error) {
    if (error instanceof PasskeyError) return jsonNoStore({ error: error.message }, 401);
    throw error;
  }
  const now = new Date().toISOString();
  await env.WAITLIST_DB.prepare(`UPDATE passkeys SET sign_count = ?, last_used_at = ? WHERE credential_id = ?`)
    .bind(verified.signCount, now, credential.credential_id)
    .run();
  const session = await createBetaSession(request, env, {
    ownerEmail: credential.owner_email,
    inviteId: null,
    accessMode: "self-serve",
    signInMethod: "passkey",
    passkeyId: credential.credential_id
  });
  const response = jsonNoStore({
    ok: true,
    status: "unlocked",
    ownerEmail: credential.owner_email,
    accessMode: "self-serve",
    expiresAt: session.expiresAt
  });
  response.headers.append("set-cookie", session.cookie);
  return response;
}

async function revokeSession(request, env) {
  const access = await betaAccessStatus(request, env);
  if (!access.ok) return betaAccessResponse(access);
  const parsed = await parseJsonBody(request, RevokeBody);
  if (parsed.error) return jsonNoStore(parsed.error, 400);
  const id = parsed.data.id;
  if (!/^[a-f0-9]{16}$/.test(id)) return jsonNoStore({ error: "Session not found." }, 404);
  const now = new Date().toISOString();
  const update = await env.WAITLIST_DB.prepare(
    `UPDATE beta_sessions SET revoked_at = ? WHERE owner_email = ? AND substr(token_hash, 1, 16) = ? AND revoked_at IS
      NULL`
  )
    .bind(now, access.ownerEmail, id)
    .run();
  if (Number(update?.meta?.changes || 0) < 1) return jsonNoStore({ error: "Session not found." }, 404);
  const signedOut = access.sessionHash.startsWith(id);
  const response = jsonNoStore({ ok: true, signedOut });
  if (signedOut) for (const cookie of clearSessionCookies()) response.headers.append("set-cookie", cookie);
  return response;
}

async function revokeAllSessions(request, env) {
  const access = await betaAccessStatus(request, env);
  if (!access.ok) return betaAccessResponse(access);
  const parsed = await parseJsonBody(request, RevokeAllBody);
  if (parsed.error) return jsonNoStore(parsed.error, 400);
  const everywhere = parsed.data.includeThisDevice !== false;
  const token = betaSessionTokenFromRequest(request);
  const keep = everywhere || !token ? "" : await sha256Hex(token);
  const now = new Date().toISOString();
  const userEmail = access.userEmail || access.ownerEmail;
  const update = await env.WAITLIST_DB.prepare(
    `UPDATE beta_sessions SET revoked_at = ? WHERE owner_email = ? AND revoked_at IS NULL AND token_hash != ?`
  )
    .bind(now, userEmail, keep)
    .run();
  const ended = everywhere ? await endEveryOtherWayIn(env, userEmail, now, !parsed.data.keepApiKeys) : null;
  const response = jsonNoStore({
    ok: true,
    revoked: Number(update?.meta?.changes || 0),
    ...(ended || {}),
    signedOut: everywhere
  });
  if (everywhere) for (const cookie of clearSessionCookies()) response.headers.append("set-cookie", cookie);
  return response;
}

/** @param {any} env worker env
 * @param {string} email the signed-in person's own email
 * @param {string} now ISO time
 * @param {boolean} apiKeysToo also revoke API keys made by hand
 * @returns {Promise<{ appsDisconnected: number, apiKeysRevoked: number, emailChangeCancelled: boolean }>} what ended */
async function endEveryOtherWayIn(env, email, now, apiKeysToo) {
  const revokeTokens = (where) =>
    env.WAITLIST_DB.prepare(
      `UPDATE api_tokens SET status = 'revoked', revoked_at = ?, updated_at = ?, refresh_hash = NULL WHERE
        owner_email = ? AND status = 'active' AND ${where}`
    )
      .bind(now, now, email)
      .run();
  const apps = await revokeTokens(CONNECTED_APP_SQL);
  const keys = apiKeysToo ? await revokeTokens(`NOT ${CONNECTED_APP_SQL}`) : null;
  const cancelled = await cancelPendingEmailChanges(env, email, now);
  return {
    appsDisconnected: Number(apps?.meta?.changes || 0),
    apiKeysRevoked: Number(keys?.meta?.changes || 0),
    emailChangeCancelled: cancelled > 0
  };
}

export {
  deletePasskey,
  deviceLabel,
  getAccountSecurity,
  passkeyLogin,
  passkeyLoginOptions,
  passkeyRegisterOptions,
  registerPasskey,
  renamePasskey,
  revokeAllSessions,
  revokeSession
};
