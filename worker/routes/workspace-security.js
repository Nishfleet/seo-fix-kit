import { betaAccessResponse, betaAccessStatus } from "../lib/auth.js";
import { jsonNoStore } from "../lib/http.js";
import { body, parseJsonBody, z } from "../lib/validation.js";
import { requiresPasskey, saveRequirePasskey } from "../lib/workspace-security.js";

const TeamSignInBody = body({ requirePasskey: z.boolean() });

async function teamSignInResponse(env, ownerEmail) {
  const [on, rows] = await Promise.all([
    requiresPasskey(env, ownerEmail),
    env.WAITLIST_DB.prepare(
      `SELECT t.member_email, (SELECT COUNT(*) FROM passkeys p WHERE p.owner_email = t.member_email) AS passkeys
        FROM team_members t WHERE t.owner_email = ? AND t.status = 'active' AND (t.revoked_at IS NULL OR
        t.revoked_at = '') ORDER BY t.member_email LIMIT 500`
    )
      .bind(ownerEmail)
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
    withoutPasskey: teammates.filter((item) => !item.hasPasskey).map((item) => item.email)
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

export { getTeamSignIn, saveTeamSignIn };
