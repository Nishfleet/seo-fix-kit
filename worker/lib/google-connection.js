import { cleanText } from "./text.js";
import { GoogleApiError, googleFetch } from "./google-http.js";
import { tokenRequest } from "./google-oauth.js";
import { openSecret, openSecretWithKey, sealSecret, sealingKeyMatches, tokenContext } from "./google-secrets.js";

const REVOKE_URL = "https://oauth2.googleapis.com/revoke";

export async function loadGoogleConnection(env, ownerEmail) {
  return env.WAITLIST_DB.prepare(`SELECT * FROM google_connections WHERE owner_email = ? LIMIT 1`)
    .bind(ownerEmail)
    .first();
}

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

async function markNeedsReconnect(env, ownerEmail, message) {
  await env.WAITLIST_DB.prepare(
    `UPDATE google_connections SET status = 'needs_reconnect', last_error = ?, updated_at = ? WHERE owner_email = ?
      AND status = 'active'`
  )
    .bind(cleanText(message, 240), new Date().toISOString(), ownerEmail)
    .run();
}

async function recordTokenOutcome(env, outcome) {
  await env.WAITLIST_DB.prepare(
    `INSERT INTO google_token_outcomes (day, outcome, count) VALUES (?, ?, 1)
      ON CONFLICT (day, outcome) DO UPDATE SET count = count + 1`
  )
    .bind(new Date().toISOString().slice(0, 10), outcome)
    .run()
    .catch(() => {});
}

export async function googleTokenOutcomes(env, day = new Date().toISOString().slice(0, 10)) {
  const { results = [] } = await env.WAITLIST_DB.prepare(
    `SELECT outcome, count FROM google_token_outcomes WHERE day = ?`
  )
    .bind(day)
    .all();
  return Object.fromEntries(results.map((row) => [row.outcome, Number(row.count || 0)]));
}

export async function accessTokenFor(env, connection) {
  if (connection.status && connection.status !== "active") {
    throw new GoogleApiError("Reconnect Google to keep pulling Search Console and GA4 data.", {
      code: "needs_reconnect"
    });
  }
  const context = tokenContext(connection.owner_email);
  const { plain: refreshToken, previousKey } = await openSecretWithKey(env, connection.refresh_token_enc, context);
  if (previousKey) {
    await env.WAITLIST_DB.prepare(`UPDATE google_connections SET refresh_token_enc = ? WHERE owner_email = ?`)
      .bind(await sealSecret(env, refreshToken, context), connection.owner_email)
      .run()
      .catch((error) => console.error("Google token re-seal failed", error?.message));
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
      return String(payload.access_token || "");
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

export async function disconnectGoogle(env, ownerEmail) {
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

export async function retryPendingGoogleRevokes(env, now = new Date()) {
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
