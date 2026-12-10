const CACHE_MS = 30_000;
const caches = new WeakMap();

export const STRONG_SIGN_IN = new Set(["passkey", "sso"]);

export const strongSignIn = (method) => STRONG_SIGN_IN.has(String(method || ""));

function cacheFor(env) {
  const db = env.WAITLIST_DB;
  if (!caches.has(db)) caches.set(db, new Map());
  return caches.get(db);
}

export async function requiresPasskey(env, ownerEmail) {
  if (!env?.WAITLIST_DB || !ownerEmail) return false;
  const cache = cacheFor(env);
  const hit = cache.get(ownerEmail);
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.on;
  let on = false;
  try {
    const row = await env.WAITLIST_DB.prepare(`SELECT require_passkey FROM workspace_security WHERE owner_email = ?`)
      .bind(ownerEmail)
      .first();
    on = Number(row?.require_passkey) === 1;
  } catch (error) {
    if (!/no such table/i.test(String(error?.message))) throw error;
  }
  cache.set(ownerEmail, { on, at: Date.now() });
  return on;
}

export async function saveRequirePasskey(env, ownerEmail, on, actor) {
  const now = new Date().toISOString();
  await env.WAITLIST_DB.prepare(
    `INSERT INTO workspace_security (owner_email, require_passkey, updated_at, updated_by) VALUES (?, ?, ?, ?)
      ON CONFLICT(owner_email) DO UPDATE SET require_passkey = excluded.require_passkey,
      updated_at = excluded.updated_at, updated_by = excluded.updated_by`
  )
    .bind(ownerEmail, on ? 1 : 0, now, actor || ownerEmail)
    .run();
  cacheFor(env).delete(ownerEmail);
}

export const PASSKEY_HOLD_HOURS = 24;

export async function effectiveSignIn(env, row) {
  const method = String(row?.sign_in_method || "");
  if (method !== "passkey" || !row?.passkey_id) return method || "email-link";
  const key = await env.WAITLIST_DB.prepare(`SELECT held_until FROM passkeys WHERE credential_id = ?`)
    .bind(row.passkey_id)
    .first();
  return key?.held_until && key.held_until > new Date().toISOString() ? "passkey-held" : method;
}

export async function needsPasskeyFor(env, ownerEmail, method) {
  return !strongSignIn(method) && (await requiresPasskey(env, ownerEmail));
}

export function passkeyRequiredMessage(ownerEmail, method = "") {
  if (method === "passkey-held")
    return `Your new passkey can open ${ownerEmail}'s workspace once they approve it, or ${PASSKEY_HOLD_HOURS} hours after you added it.`;
  return `${ownerEmail} asks teammates to sign in with a passkey. Add one under Billing, Sign-in and security, then sign in with it to open this workspace.`;
}

export async function ownersRequiringPasskey(env, memberEmail) {
  const rows = await env.WAITLIST_DB.prepare(
    `SELECT owner_email FROM team_members WHERE member_email = ? AND status = 'active' AND
      (revoked_at IS NULL OR revoked_at = '') LIMIT 50`
  )
    .bind(memberEmail)
    .all();
  const owners = (rows.results || []).map((row) => String(row.owner_email));
  const on = await Promise.all(owners.map((owner) => requiresPasskey(env, owner)));
  return owners.filter((_, index) => on[index]);
}
