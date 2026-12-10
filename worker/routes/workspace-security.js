import { betaAccessResponse, betaAccessStatus } from "../lib/auth.js";
import { recordWorkspaceEvent } from "../lib/audit-log.js";
import { jsonNoStore } from "../lib/http.js";
import { body, parseJsonBody, z } from "../lib/validation.js";
import { requiresPasskey, saveRequirePasskey } from "../lib/workspace-security.js";
import { notifyPasskeyBlocked } from "./passkeys.js";

const TeamSignInBody = body({ requirePasskey: z.boolean() });
const HeldPasskeyBody = body({ decision: z.enum(["approve", "block"]) });

const ACTIVE_TEAMMATES = `SELECT member_email FROM team_members WHERE owner_email = ? AND status = 'active' AND
  (revoked_at IS NULL OR revoked_at = '')`;

async function teamSignInResponse(env, ownerEmail) {
  const now = new Date().toISOString();
  const [on, rows, held] = await Promise.all([
    requiresPasskey(env, ownerEmail),
    env.WAITLIST_DB.prepare(
      `SELECT t.member_email, (SELECT COUNT(*) FROM passkeys p LEFT JOIN passkey_approvals a ON
        a.credential_id = p.credential_id AND a.owner_email = ? WHERE p.owner_email = t.member_email AND
        (a.decision = 'approved' OR (a.decision IS NULL AND (p.held_until IS NULL OR p.held_until <= ?)))) AS passkeys
        FROM (${ACTIVE_TEAMMATES}) t ORDER BY t.member_email LIMIT 500`
    )
      .bind(ownerEmail, now, ownerEmail)
      .all(),
    env.WAITLIST_DB.prepare(
      `SELECT p.credential_id, p.owner_email, p.name, p.created_at, p.held_until FROM passkeys p WHERE
        p.held_until > ? AND p.owner_email IN (${ACTIVE_TEAMMATES}) AND NOT EXISTS (SELECT 1 FROM passkey_approvals a
        WHERE a.credential_id = p.credential_id AND a.owner_email = ?) ORDER BY p.created_at LIMIT 100`
    )
      .bind(now, ownerEmail, ownerEmail)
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

async function getTeamSignIn(request, env) {
  const access = await betaAccessStatus(request, env);
  if (!access.ok) return betaAccessResponse(access);
  return teamSignInResponse(env, access.ownerEmail);
}

async function saveTeamSignIn(request, env) {
  const access = await betaAccessStatus(request, env);
  if (!access.ok) return betaAccessResponse(access);
  const parsed = await parseJsonBody(request, TeamSignInBody);
  if (parsed.error) return jsonNoStore(parsed.error, 400);
  await saveRequirePasskey(env, access.ownerEmail, parsed.data.requirePasskey, access.userEmail || access.ownerEmail);
  return teamSignInResponse(env, access.ownerEmail);
}

async function decideHeldPasskey(request, env) {
  const access = await betaAccessStatus(request, env);
  if (!access.ok) return betaAccessResponse(access);
  const parsed = await parseJsonBody(request, HeldPasskeyBody);
  if (parsed.error) return jsonNoStore(parsed.error, 400);
  if (!(await requiresPasskey(env, access.ownerEmail)))
    return jsonNoStore({ error: "Turn on Require a passkey for teammates first." }, 409);
  const id = decodeURIComponent(new URL(request.url).pathname.split("/").at(-1) || "");
  const now = new Date().toISOString();
  const row = await env.WAITLIST_DB.prepare(
    `SELECT p.credential_id, p.owner_email, p.name FROM passkeys p WHERE p.credential_id = ? AND p.held_until > ? AND
      p.owner_email IN (${ACTIVE_TEAMMATES}) AND NOT EXISTS (SELECT 1 FROM passkey_approvals a
      WHERE a.credential_id = p.credential_id AND a.owner_email = ?) LIMIT 1`
  )
    .bind(id, now, access.ownerEmail, access.ownerEmail)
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
