/** @typedef {{ signInMethod?: string, passkeyId?: string | null }} SessionSignIn How a session signed in */
/** @typedef {{ credential_id: string, name: string | null, held_until: string }} HeldPasskeyRow */

const CACHE_MS = 30_000;
/** @type {WeakMap<D1Database, Map<string, { on: boolean, at: number }>>} */
const caches = new WeakMap();

export const STRONG_SIGN_IN = new Set(["passkey", "sso"]);

/** @param {unknown} method */
export const strongSignIn = (method) => STRONG_SIGN_IN.has(String(method || ""));

/** @param {Env} env */
function cacheFor(env) {
  const db = env.WAITLIST_DB;
  if (!caches.has(db)) caches.set(db, new Map());
  return /** @type {Map<string, { on: boolean, at: number }>} set just above when missing */ (caches.get(db));
}

/** @param {Env} env @param {string | null | undefined} ownerEmail */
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
    if (!/no such table/i.test(String(/** @type {Error | undefined} */ (error)?.message))) throw error;
  }
  cache.set(ownerEmail, { on, at: Date.now() });
  return on;
}

/** @param {Env} env @param {string} ownerEmail @param {boolean} on @param {string} [actor] */
export async function saveRequirePasskey(env, ownerEmail, on, actor) {
  const now = new Date().toISOString();
  const holdUntil = new Date(Date.now() + PASSKEY_HOLD_HOURS * 3_600_000).toISOString();
  await env.WAITLIST_DB.prepare(
    `INSERT INTO workspace_security (owner_email, require_passkey, updated_at, updated_by, require_passkey_since,
      rule_hold_until) VALUES (?1, ?2, ?3, ?4, CASE WHEN ?2 = 1 THEN ?3 END, CASE WHEN ?2 = 1 THEN ?5 END)
      ON CONFLICT(owner_email) DO UPDATE SET
      require_passkey_since = CASE WHEN excluded.require_passkey <> 1 THEN NULL
        WHEN workspace_security.require_passkey = 1 THEN workspace_security.require_passkey_since
        ELSE excluded.updated_at END,
      rule_hold_until = CASE WHEN excluded.require_passkey <> 1 THEN NULL
        WHEN workspace_security.require_passkey = 1 THEN workspace_security.rule_hold_until
        ELSE excluded.rule_hold_until END,
      require_passkey = excluded.require_passkey, updated_at = excluded.updated_at, updated_by = excluded.updated_by`
  )
    .bind(ownerEmail, on ? 1 : 0, now, actor || ownerEmail, holdUntil)
    .run();
  cacheFor(env).delete(ownerEmail);
}

export const PASSKEY_HOLD_HOURS = 24;

/** @param {Env} env @param {{ sign_in_method?: string | null, passkey_id?: string | null } | null | undefined} row a beta_sessions row */
export async function effectiveSignIn(env, row) {
  const method = String(row?.sign_in_method || "");
  if (method !== "passkey" || !row?.passkey_id) return method || "email-link";
  /** @type {{ held_until: string | null } | null} */
  const key = await env.WAITLIST_DB.prepare(`SELECT held_until FROM passkeys WHERE credential_id = ?`)
    .bind(row.passkey_id)
    .first();
  return key?.held_until && key.held_until > new Date().toISOString() ? "passkey-held" : method;
}

export const HELD_FOR_OWNER = `(COALESCE(p.held_until, '') > ?2 OR (p.weak_origin = 1 AND
  COALESCE(m.passkey_hold_until, '') > ?2 AND p.created_at < m.passkey_hold_until) OR (p.weak_origin = 1 AND
  COALESCE(w.rule_hold_until, '') > ?2 AND p.created_at < w.require_passkey_since))`;

export const HOLD_END = `MAX(COALESCE(p.held_until, ''), COALESCE(m.passkey_hold_until, ''),
  CASE WHEN p.created_at < w.require_passkey_since THEN COALESCE(w.rule_hold_until, '') ELSE '' END)`;

export const MEMBER_FOR_OWNER = `LEFT JOIN team_members m ON m.owner_email = ?1 AND m.member_email = p.owner_email AND
  m.status = 'active' AND (m.revoked_at IS NULL OR m.revoked_at = '') LEFT JOIN workspace_security w ON
  w.owner_email = ?1`;

/** @param {Env} env @param {string} ownerEmail @param {SessionSignIn} [session] */
export async function passkeyStateFor(env, ownerEmail, { signInMethod = "", passkeyId = "" } = {}) {
  if (signInMethod === "sso") return "strong";
  if (signInMethod !== "passkey" && signInMethod !== "passkey-held") return "weak";
  if (!passkeyId) return "strong";
  const row = await env.WAITLIST_DB.prepare(
    `SELECT a.decision, CASE WHEN ${HELD_FOR_OWNER} THEN 1 ELSE 0 END AS held FROM passkeys p ${MEMBER_FOR_OWNER}
      LEFT JOIN passkey_approvals a ON a.credential_id = p.credential_id AND a.owner_email = ?1
      WHERE p.credential_id = ?3 LIMIT 1`
  )
    .bind(ownerEmail, new Date().toISOString(), passkeyId)
    .first();
  if (!row) return "weak";
  if (row.decision === "blocked") return "blocked";
  if (row.decision === "approved") return "strong";
  return Number(row.held) === 1 ? "held" : "strong";
}

/** @param {Env} env @param {string} ownerEmail @param {string} memberEmail */
export async function heldPasskeysFor(env, ownerEmail, memberEmail) {
  /** @type {D1Result<HeldPasskeyRow>} */
  const rows = await env.WAITLIST_DB.prepare(
    `SELECT p.credential_id, p.name, ${HOLD_END} AS held_until FROM passkeys p ${MEMBER_FOR_OWNER} WHERE p.owner_email = ?3 AND ${HELD_FOR_OWNER}
      AND NOT EXISTS (SELECT 1 FROM passkey_approvals a WHERE a.credential_id = p.credential_id AND a.owner_email = ?1)
      LIMIT 20`
  )
    .bind(ownerEmail, new Date().toISOString(), memberEmail)
    .all();
  return rows.results || [];
}

/** @param {Env} env @param {string} memberEmail */
export async function passkeyHoldsFor(env, memberEmail) {
  const owners = await ownersRequiringPasskey(env, memberEmail);
  const lists = await Promise.all(owners.map((owner) => heldPasskeysFor(env, owner, memberEmail)));
  /** @type {Map<string, string>} */
  const holds = new Map();
  for (const row of lists.flat()) {
    const id = String(row.credential_id);
    if (!holds.has(id) || row.held_until > /** @type {string} has() just checked */ (holds.get(id)))
      holds.set(id, String(row.held_until));
  }
  return holds;
}

/** @param {Env} env @param {string} ownerEmail @param {string} credentialId */
export async function passkeyHoldEnd(env, ownerEmail, credentialId) {
  const row = await env.WAITLIST_DB.prepare(
    `SELECT ${HOLD_END} AS held_until FROM passkeys p ${MEMBER_FOR_OWNER} WHERE p.credential_id = ?3 AND
      ${HELD_FOR_OWNER} AND NOT EXISTS (SELECT 1 FROM passkey_approvals a WHERE a.credential_id = p.credential_id AND
      a.owner_email = ?1) LIMIT 1`
  )
    .bind(ownerEmail, new Date().toISOString(), credentialId)
    .first();
  return row?.held_until ? String(row.held_until) : "";
}

/** @param {Env} env @param {string} ownerEmail @param {SessionSignIn} [session] */
export async function passkeyGateFor(env, ownerEmail, session) {
  if (!(await requiresPasskey(env, ownerEmail))) return "";
  const state = await passkeyStateFor(env, ownerEmail, session);
  return state === "strong" ? "" : state;
}

/** @param {string} ownerEmail @param {string} [gate] */
export function passkeyRequiredMessage(ownerEmail, gate = "") {
  if (gate === "held")
    return `Your new passkey can open ${ownerEmail}'s workspace once they approve it, or ${PASSKEY_HOLD_HOURS} hours after you added it or joined.`;
  if (gate === "blocked")
    return `${ownerEmail} blocked this passkey for their workspace. Sign in with another passkey, or ask them.`;
  return `${ownerEmail} asks teammates to sign in with a passkey. Add one under Billing, Sign-in and security, then sign in with it to open this workspace.`;
}

/** @param {Env} env @param {string} memberEmail */
export async function ownersRequiringPasskey(env, memberEmail) {
  /** @type {D1Result<{ owner_email: string }>} */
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
