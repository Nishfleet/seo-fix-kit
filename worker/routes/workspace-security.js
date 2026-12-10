import { betaAccessResponse, betaAccessStatus } from "../lib/auth.js";
import { recordWorkspaceEvent } from "../lib/audit-log.js";
import { jsonNoStore } from "../lib/http.js";
import { body, parseJsonBody, z } from "../lib/validation.js";
import { requiresPasskey, saveRequirePasskey } from "../lib/workspace-security.js";
import { endPasskeySessions, notifyPasskeyRemoved } from "./passkeys.js";

const TeamSignInBody = body({ requirePasskey: z.boolean() });
const HeldPasskeyBody = body({ decision: z.enum(["approve", "block"]) });

const ACTIVE_TEAMMATES = `SELECT member_email FROM team_members WHERE owner_email = ? AND status = 'active' AND
  (revoked_at IS NULL OR revoked_at = '')`;

async function teamSignInResponse(env, ownerEmail) {
  const now = new Date().toISOString();
  const [on, rows, held] = await Promise.all([
    requiresPasskey(env, ownerEmail),
    env.WAITLIST_DB.prepare(
      `SELECT t.member_email, (SELECT COUNT(*) FROM passkeys p WHERE p.owner_email = t.member_email AND
        (p.held_until IS NULL OR p.held_until <= ?)) AS passkeys FROM (${ACTIVE_TEAMMATES}) t
        ORDER BY t.member_email LIMIT 500`
    )
      .bind(now, ownerEmail)
      .all(),
    env.WAITLIST_DB.prepare(
      `SELECT credential_id, owner_email, name, created_at, held_until FROM passkeys WHERE held_until > ? AND
        owner_email IN (${ACTIVE_TEAMMATES}) ORDER BY created_at LIMIT 100`
    )
      .bind(now, ownerEmail)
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
  const id = decodeURIComponent(new URL(request.url).pathname.split("/").at(-1) || "");
  const now = new Date().toISOString();
  const row = await env.WAITLIST_DB.prepare(
    `SELECT credential_id, owner_email, name FROM passkeys WHERE credential_id = ? AND held_until > ? AND
      owner_email IN (${ACTIVE_TEAMMATES}) LIMIT 1`
  )
    .bind(id, now, access.ownerEmail)
    .first();
  if (!row) return jsonNoStore({ error: "That passkey isn't waiting for approval any more." }, 404);
  const block = parsed.data.decision === "block";
  if (block) {
    await env.WAITLIST_DB.prepare(`DELETE FROM passkeys WHERE credential_id = ?`).bind(row.credential_id).run();
    await endPasskeySessions(env, row.credential_id, row.owner_email);
    await notifyPasskeyRemoved(env, row.owner_email, row.name || "Passkey");
  } else {
    await env.WAITLIST_DB.prepare(`UPDATE passkeys SET held_until = NULL WHERE credential_id = ?`)
      .bind(row.credential_id)
      .run();
  }
  await recordWorkspaceEvent(env, request, {
    ownerEmail: access.ownerEmail,
    action: block ? "passkey.blocked" : "passkey.approved",
    target: `${row.name || "Passkey"}, teammate ${row.owner_email}`,
    actor: access.userEmail || access.ownerEmail
  });
  return teamSignInResponse(env, access.ownerEmail);
}

export { decideHeldPasskey, getTeamSignIn, saveTeamSignIn };
