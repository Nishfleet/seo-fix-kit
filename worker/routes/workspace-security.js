import { betaAccessResponse, betaAccessStatus } from "../lib/auth.js";
import { recordWorkspaceEvent } from "../lib/audit-log.js";
import { jsonNoStore } from "../lib/http.js";
import { body, parseJsonBody, z } from "../lib/validation.js";
import {
  HELD_FOR_OWNER,
  HOLD_END,
  MEMBER_FOR_OWNER,
  requiresPasskey,
  saveRequirePasskey
} from "../lib/workspace-security.js";
import { notifyPasskeyBlocked } from "./passkeys.js";

const TeamSignInBody = body({ requirePasskey: z.boolean() });
const HeldPasskeyBody = body({ decision: z.enum(["approve", "block"]) });

const ACTIVE_TEAMMATES = `SELECT member_email FROM team_members WHERE owner_email = ?1 AND status = 'active' AND
  (revoked_at IS NULL OR revoked_at = '')`;

/** @param {Env} env @param {string} ownerEmail */
async function teamSignInResponse(env, ownerEmail) {
  const now = new Date().toISOString();
  const [on, rows, held] = await Promise.all([
    requiresPasskey(env, ownerEmail),
    env.WAITLIST_DB.prepare(
      `SELECT t.member_email, (SELECT COUNT(*) FROM passkeys p ${MEMBER_FOR_OWNER} LEFT JOIN passkey_approvals a ON
        a.credential_id = p.credential_id AND a.owner_email = ?1 WHERE p.owner_email = t.member_email AND
        (a.decision = 'approved' OR (a.decision IS NULL AND NOT ${HELD_FOR_OWNER}))) AS passkeys
        FROM (${ACTIVE_TEAMMATES}) t ORDER BY t.member_email LIMIT 500`
    )
      .bind(ownerEmail, now)
      .all(),
    env.WAITLIST_DB.prepare(
      `SELECT p.credential_id, p.owner_email, p.name, p.created_at, ${HOLD_END} AS held_until FROM passkeys p ${MEMBER_FOR_OWNER} WHERE m.id IS NOT NULL AND
        ${HELD_FOR_OWNER} AND NOT EXISTS (SELECT 1 FROM passkey_approvals a WHERE a.credential_id = p.credential_id AND
        a.owner_email = ?1) ORDER BY p.created_at LIMIT 100`
    )
      .bind(ownerEmail, now)
      .all()
  ]);
  const teammates = (rows.results || []).map((row) => ({
    email: String(row.member_email),
    hasPasskey: Number(row.passkeys) > 0
  }));
  return jsonNoStore({
    ok: true,
    requirePasskey: on,
    teammates: teammates.length,
    withPasskey: teammates.filter((item) => item.hasPasskey).length,
    withoutPasskey: teammates.filter((item) => !item.hasPasskey).map((item) => item.email),
    heldPasskeys: (held.results || []).map((row) => ({
      id: String(row.credential_id),
      email: String(row.owner_email),
      name: String(row.name || "Passkey"),
      createdAt: row.created_at,
      heldUntil: row.held_until
    }))
  });
}

/** @param {Request} request @param {Env} env */
async function getTeamSignIn(request, env) {
  const access = await betaAccessStatus(request, env);
  if (!access.ok) return betaAccessResponse(access);
  return teamSignInResponse(env, access.ownerEmail);
}

/** @param {Request} request @param {Env} env */
async function saveTeamSignIn(request, env) {
  const access = await betaAccessStatus(request, env);
  if (!access.ok) return betaAccessResponse(access);
  const parsed = await parseJsonBody(request, TeamSignInBody);
  if (parsed.error) return jsonNoStore(parsed.error, 400);
  await saveRequirePasskey(env, access.ownerEmail, parsed.data.requirePasskey, access.userEmail || access.ownerEmail);
  return teamSignInResponse(env, access.ownerEmail);
}

/** @param {Request} request @param {Env} env */
async function decideHeldPasskey(request, env) {
  const access = await betaAccessStatus(request, env);
  if (!access.ok) return betaAccessResponse(access);
  const parsed = await parseJsonBody(request, HeldPasskeyBody);
  if (parsed.error) return jsonNoStore(parsed.error, 400);
  if (!(await requiresPasskey(env, access.ownerEmail)))
    return jsonNoStore({ error: "Turn on Require a passkey for teammates first." }, 409);
  const id = decodeURIComponent(new URL(request.url).pathname.split("/").at(-1) || "");
  const now = new Date().toISOString();
  /** @type {{ credential_id: string, owner_email: string, name: string | null } | null} */
  const row = await env.WAITLIST_DB.prepare(
    `SELECT p.credential_id, p.owner_email, p.name FROM passkeys p ${MEMBER_FOR_OWNER} WHERE p.credential_id = ?3 AND
      m.id IS NOT NULL AND ${HELD_FOR_OWNER} AND NOT EXISTS (SELECT 1 FROM passkey_approvals a
      WHERE a.credential_id = p.credential_id AND a.owner_email = ?1) LIMIT 1`
  )
    .bind(access.ownerEmail, now, id)
    .first();
  if (!row) return jsonNoStore({ error: "That passkey isn't waiting for approval any more." }, 404);
  const block = parsed.data.decision === "block";
  await env.WAITLIST_DB.prepare(
    `INSERT INTO passkey_approvals (credential_id, owner_email, decision, decided_at, decided_by) VALUES (?, ?, ?, ?, ?)
      ON CONFLICT(credential_id, owner_email) DO NOTHING`
  )
    .bind(
      row.credential_id,
      access.ownerEmail,
      block ? "blocked" : "approved",
      now,
      access.userEmail || access.ownerEmail
    )
    .run();
  if (block) await notifyPasskeyBlocked(env, row.owner_email, row.name || "Passkey", access.ownerEmail);
  await recordWorkspaceEvent(env, request, {
    ownerEmail: access.ownerEmail,
    action: block ? "passkey.blocked" : "passkey.approved",
    target: `${row.name || "Passkey"}, teammate ${row.owner_email}`,
    actor: access.userEmail || access.ownerEmail
  });
  return teamSignInResponse(env, access.ownerEmail);
}

export { decideHeldPasskey, getTeamSignIn, saveTeamSignIn };
