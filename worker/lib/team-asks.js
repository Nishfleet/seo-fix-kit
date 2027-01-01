import { passkeyStateFor } from "./workspace-security.js";

/** @typedef {{ owner: string, passkeyHeld?: boolean, hasPasskey: boolean }} PasskeyGate */

/** @description The team invites waiting for this person's answer.
 * @param {Env} env @param {string} userEmail
 */
export async function teamInvitesFor(env, userEmail) {
  /** @type {D1Result<{ owner_email: string, role: string }>} */
  const rows = await env.WAITLIST_DB.prepare(
    `SELECT owner_email, role FROM team_members WHERE member_email = ? AND status = 'invited' AND
      (revoked_at IS NULL OR revoked_at = '') ORDER BY created_at DESC LIMIT 20`
  )
    .bind(userEmail)
    .all();
  return (rows.results || []).map((row) => ({ owner: String(row.owner_email), role: String(row.role) }));
}

/** @description The first team workspace this session needs a passkey to open, newest membership first as the
 * workspace list orders them. It leaves seat limits to that list: counting a team's seats takes several database
 * rounds, and Home drops the card when the list answers without the workspace.
 * @param {Env} env @param {string} userEmail @param {Parameters<typeof passkeyStateFor>[2]} session
 * @returns {Promise<PasskeyGate | null>}
 */
async function passkeyGate(env, userEmail, session) {
  /** @type {D1Result<{ owner_email: string }>} */
  const ruled = await env.WAITLIST_DB.prepare(
    `SELECT m.owner_email FROM team_members m JOIN workspace_security w ON w.owner_email = m.owner_email AND
      w.require_passkey = 1 WHERE m.member_email = ? AND m.status = 'active' AND
      (m.revoked_at IS NULL OR m.revoked_at = '') ORDER BY m.updated_at DESC LIMIT 20`
  )
    .bind(userEmail)
    .all();
  const owners = (ruled.results || []).map((row) => String(row.owner_email));
  if (!owners.length) return null;
  const [states, held] = await Promise.all([
    Promise.all(owners.map((owner) => passkeyStateFor(env, owner, session))),
    env.WAITLIST_DB.prepare(`SELECT 1 AS found FROM passkeys WHERE owner_email = ? LIMIT 1`).bind(userEmail).first()
  ]);
  const at = states.findIndex((state) => state !== "strong");
  if (at < 0) return null;
  return { owner: owners[at], ...(states[at] === "held" ? { passkeyHeld: true } : {}), hasPasskey: Boolean(held) };
}

/** @description What Home's team cards ask the person, carried with the account summary so they arrive with the page.
 * @param {Env} env @param {{ ownerEmail: string, userEmail?: string, signInMethod?: string, passkeyId?: string | null }} access
 */
export async function teamAsks(env, access) {
  const userEmail = access.userEmail || access.ownerEmail;
  const [invites, gate] = await Promise.all([teamInvitesFor(env, userEmail), passkeyGate(env, userEmail, access)]);
  return { invites, gate };
}
