import { cleanText } from "./text.js";
import { GoogleApiError, googleFetch } from "./google-http.js";
import { tokenRequest } from "./google-oauth.js";
import { openSecret, openSecretWithKey, sealSecret, sealingKeyMatches, tokenContext } from "./google-secrets.js";

/** @typedef {{ owner_email: string, google_email: string | null, scopes: string | null, refresh_token_enc: string, status: string, last_error: string | null, created_at: string, updated_at: string, last_used_at?: string | null }} GoogleConnectionRow A google_connections row */
/** @typedef {{ token?: string, expiresAt?: number, pending?: Promise<string> }} HeldAccessToken */

const REVOKE_URL = "https://oauth2.googleapis.com/revoke";

/** @param {Env} env @param {string} ownerEmail @returns {Promise<GoogleConnectionRow | null>} */
export async function loadGoogleConnection(env, ownerEmail) {
  return env.WAITLIST_DB.prepare(`SELECT * FROM google_connections WHERE owner_email = ? LIMIT 1`)
    .bind(ownerEmail)
    .first();
}

/** @param {Env} env @param {string} ownerEmail @param {{ refreshToken: string, scope: string, googleEmail: string }} grant */
export async function saveGoogleConnection(env, ownerEmail, { refreshToken, scope, googleEmail }) {
  const now = new Date().toISOString();
  const sealed = await sealSecret(env, refreshToken, tokenContext(ownerEmail));
  const previous = await loadGoogleConnection(env, ownerEmail);
  if (previous?.google_email && googleEmail && previous.google_email.toLowerCase() !== googleEmail.toLowerCase()) {
    await env.WAITLIST_DB.prepare(`DELETE FROM google_site_links WHERE owner_email = ? AND auto = 1`)
      .bind(ownerEmail)
      .run();
  }
  await sealingKeyMatches(env);
  await env.WAITLIST_DB.prepare(
    `INSERT INTO google_connections (owner_email, google_email, scopes, refresh_token_enc, status, last_error,
      created_at, updated_at) VALUES (?, ?, ?, ?, 'active', NULL, ?, ?) ON CONFLICT(owner_email) DO UPDATE SET
      google_email = excluded.google_email, scopes = excluded.scopes, refresh_token_enc = excluded.refresh_token_enc,
      status = 'active', last_error = NULL, updated_at = excluded.updated_at`
  )
    .bind(ownerEmail, googleEmail, scope, sealed, now, now)
    .run();
}

/** @param {Env} env @param {string} ownerEmail @param {string} message */
async function markNeedsReconnect(env, ownerEmail, message) {
  forgetAccessToken(ownerEmail);
  await env.WAITLIST_DB.prepare(
    `UPDATE google_connections SET status = 'needs_reconnect', last_error = ?, updated_at = ? WHERE owner_email = ?
      AND status = 'active'`
  )
    .bind(cleanText(message, 240), new Date().toISOString(), ownerEmail)
    .run();
}

/** @param {Env} env @param {string} outcome */
async function recordTokenOutcome(env, outcome) {
  await env.WAITLIST_DB.prepare(
    `INSERT INTO google_token_outcomes (day, outcome, count) VALUES (?, ?, 1)
      ON CONFLICT (day, outcome) DO UPDATE SET count = count + 1`
  )
    .bind(new Date().toISOString().slice(0, 10), outcome)
    .run()
    .catch(() => {});
}

/** @param {Env} env @param {string} [day] */
export async function googleTokenOutcomes(env, day = new Date().toISOString().slice(0, 10)) {
  /** @type {D1Result<{ outcome: string, count: number | null }>} */
  const { results = [] } = await env.WAITLIST_DB.prepare(
    `SELECT outcome, count FROM google_token_outcomes WHERE day = ?`
  )
    .bind(day)
    .all();
  return Object.fromEntries(results.map((row) => [row.outcome, Number(row.count || 0)]));
}

const ACCESS_TOKEN_EARLY_MS = 5 * 60_000;
const ACCESS_TOKEN_FALLBACK_SECONDS = 3_000;
/** @type {Map<string, HeldAccessToken>} */
const accessTokens = new Map();

/** @param {string} ownerEmail drops the cached access token, so the next call asks Google again */
export function forgetAccessToken(ownerEmail) {
  const prefix = `${String(ownerEmail).toLowerCase()}\u0000`;
  for (const key of accessTokens.keys()) if (key.startsWith(prefix)) accessTokens.delete(key);
}

/** @param {any} env @param {any} connection @returns {Promise<string>} a Google access token for the connection.
 * One is reused until 5 minutes before it expires, and calls that arrive together share one refresh, so a burst of
 * Search Console or audit calls asks Google's token endpoint once, not once per call */
export async function accessTokenFor(env, connection) {
  if (connection.status && connection.status !== "active") {
    throw new GoogleApiError("Reconnect Google to keep pulling Search Console and GA4 data.", {
      code: "needs_reconnect"
    });
  }
  const key = `${String(connection.owner_email).toLowerCase()}\u0000${connection.refresh_token_enc}`;
  const held = accessTokens.get(key);
  if (held && (held.pending || Number(held.expiresAt) - ACCESS_TOKEN_EARLY_MS > Date.now()))
    return /** @type {Promise<string> | string} a held entry has pending or token */ (held.pending || held.token);
  const pending = refreshedAccessToken(env, connection).then(
    ({ token, expiresIn }) => {
      if (accessTokens.get(key)?.pending === pending)
        accessTokens.set(key, { token, expiresAt: Date.now() + expiresIn * 1000 });
      return token;
    },
    (error) => {
      if (accessTokens.get(key)?.pending === pending) accessTokens.delete(key);
      throw error;
    }
  );
  accessTokens.set(key, { pending });
  return pending;
}

/** @param {Env} env @param {{ owner_email: string, refresh_token_enc: string }} connection
 * @returns {Promise<{ token: string, expiresIn: number }>} */
async function refreshedAccessToken(env, connection) {
  const context = tokenContext(connection.owner_email);
  const { plain: refreshToken, previousKey } = await openSecretWithKey(env, connection.refresh_token_enc, context);
  if (previousKey) {
    await env.WAITLIST_DB.prepare(`UPDATE google_connections SET refresh_token_enc = ? WHERE owner_email = ?`)
      .bind(await sealSecret(env, refreshToken, context), connection.owner_email)
      .run()
      .catch((/** @type {{ message?: string } | undefined} */ error) =>
        console.error("Google token re-seal failed", error?.message)
      );
  }
  let reason = "The saved Google sign-in can no longer be read. Reconnect.";
  if (refreshToken) {
    try {
      const payload = await tokenRequest(env, { grant_type: "refresh_token", refresh_token: refreshToken });
      await env.WAITLIST_DB.prepare(`UPDATE google_connections SET last_used_at = ? WHERE owner_email = ?`)
        .bind(new Date().toISOString(), connection.owner_email)
        .run();
      await recordTokenOutcome(env, "ok");
      await sealingKeyMatches(env);
      const expiresIn = Number(payload.expires_in);
      return {
        token: String(payload.access_token || ""),
        expiresIn: expiresIn > 0 ? expiresIn : ACCESS_TOKEN_FALLBACK_SECONDS
      };
    } catch (error) {
      const code = error instanceof GoogleApiError ? error.code : "";
      await recordTokenOutcome(env, ["invalid_grant", "invalid_client"].includes(code) ? code : "network");
      if (code !== "invalid_grant") throw error;
      reason = "Google access was revoked or expired. Reconnect.";
    }
  } else {
    await recordTokenOutcome(env, "unreadable");
    if (!(await sealingKeyMatches(env))) {
      throw new GoogleApiError("Google data is unavailable for a moment. Try again later.", {
        code: "sealing_key_changed"
      });
    }
  }
  await markNeedsReconnect(env, connection.owner_email, reason);
  throw new GoogleApiError("Reconnect Google to keep pulling Search Console and GA4 data.", {
    code: "needs_reconnect"
  });
}

const PENDING_REVOKE_CONTEXT = "google-pending-revoke";
const PENDING_REVOKE_MAX_ATTEMPTS = 6;
const PENDING_REVOKE_BATCH = 20;

/** @param {string} refreshToken */
function revokeAtGoogle(refreshToken) {
  return googleFetch(REVOKE_URL, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ token: refreshToken }).toString()
  }).then(
    (response) => response.ok || response.status === 400,
    () => false
  );
}

/** @param {Env} env @param {string} ownerEmail */
export async function disconnectGoogle(env, ownerEmail) {
  forgetAccessToken(ownerEmail);
  const connection = await loadGoogleConnection(env, ownerEmail);
  const refreshToken = connection && (await openSecret(env, connection.refresh_token_enc, tokenContext(ownerEmail)));
  const revokedAtGoogle = refreshToken ? await revokeAtGoogle(refreshToken) : false;
  const now = new Date();
  const pending =
    refreshToken && !revokedAtGoogle
      ? [
          env.WAITLIST_DB.prepare(
            `INSERT INTO google_pending_revokes (id, token_enc, attempts, next_attempt_at, created_at)
              VALUES (?, ?, 0, ?, ?)`
          ).bind(
            crypto.randomUUID(),
            await sealSecret(env, refreshToken, PENDING_REVOKE_CONTEXT),
            new Date(now.getTime() + 60 * 60 * 1000).toISOString(),
            now.toISOString()
          )
        ]
      : [];
  await env.WAITLIST_DB.batch([
    ...pending,
    env.WAITLIST_DB.prepare(`DELETE FROM google_site_links WHERE owner_email = ?`).bind(ownerEmail),
    env.WAITLIST_DB.prepare(`DELETE FROM google_connections WHERE owner_email = ?`).bind(ownerEmail)
  ]);
  return { revokedAtGoogle, revokeRetrying: pending.length > 0 };
}

/** @param {Env} env @param {Date} [now] */
export async function retryPendingGoogleRevokes(env, now = new Date()) {
  /** @type {D1Result<{ id: string, token_enc: string, attempts: number | null }>} */
  const { results = [] } = await env.WAITLIST_DB.prepare(
    `SELECT id, token_enc, attempts FROM google_pending_revokes WHERE next_attempt_at <= ? ORDER BY next_attempt_at
      LIMIT ${PENDING_REVOKE_BATCH}`
  )
    .bind(now.toISOString())
    .all();
  let revoked = 0;
  for (const row of results) {
    const refreshToken = await openSecret(env, row.token_enc, PENDING_REVOKE_CONTEXT);
    const done = refreshToken ? await revokeAtGoogle(refreshToken) : false;
    const attempts = Number(row.attempts || 0) + 1;
    if (done) revoked += 1;
    if (done || !refreshToken || attempts >= PENDING_REVOKE_MAX_ATTEMPTS) {
      await env.WAITLIST_DB.prepare(`DELETE FROM google_pending_revokes WHERE id = ?`).bind(row.id).run();
      continue;
    }
    await env.WAITLIST_DB.prepare(`UPDATE google_pending_revokes SET attempts = ?, next_attempt_at = ? WHERE id = ?`)
      .bind(attempts, new Date(now.getTime() + 2 ** attempts * 60 * 60 * 1000).toISOString(), row.id)
      .run();
  }
  return { checked: results.length, revoked };
}
