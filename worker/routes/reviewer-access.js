import { adminAccessStatus, adminDeniedJson, logAdminAction } from "../lib/auth.js";
import { json, jsonNoStore } from "../lib/http.js";
import { sha256Hex } from "../lib/security.js";
import { isoDaysFromNow, normalizeEmail } from "../lib/text.js";
import { randomInviteCode } from "./access.js";
import { DOMAIN_PATTERN } from "../../shared/search-data.js";

export const REVIEWER_OFFERS = ["proof_monitoring", "agency_workspace"];
export const REVIEWER_SOURCE = "directory-reviewer";
const REVIEWER_DEFAULT_DAYS = 60;
const REVIEWER_MAX_DAYS = 120;
const REVIEWER_MAX_USES = 50;
const HOST = DOMAIN_PATTERN;

/** @param {Request} request @param {Env} env */
export async function grantReviewerAccess(request, env) {
  const admin = await adminAccessStatus(request, env, "grant-reviewer-access");
  if (!admin.ok) return adminDeniedJson(admin);
  const body = await request.json().catch(() => ({}));
  const ownerEmail = normalizeEmail(body?.email || "");
  if (!ownerEmail || !ownerEmail.includes("@")) return json({ error: "Enter the reviewer account's email." }, 400);
  const days = Math.min(Math.max(Number(body?.ttlDays) || REVIEWER_DEFAULT_DAYS, 1), REVIEWER_MAX_DAYS);
  const demoHost = String(body?.demoHost || "seofixkit.com")
    .trim()
    .toLowerCase();
  if (!HOST.test(demoHost)) return json({ error: "Enter the demo site as a domain, like seofixkit.com." }, 400);
  const now = new Date().toISOString();
  const expiresAt = isoDaysFromNow(days);
  const code = randomInviteCode();
  const db = env.WAITLIST_DB;
  await db
    .prepare(
      `INSERT INTO beta_invites (id, code_hash, owner_email, label, status, max_uses, used_count, created_at, expires_at,
        created_by) VALUES (?, ?, ?, ?, 'active', ?, 0, ?, ?, ?)`
    )
    .bind(
      crypto.randomUUID(),
      await sha256Hex(code),
      ownerEmail,
      "Directory reviewer",
      REVIEWER_MAX_USES,
      now,
      expiresAt,
      admin.actorEmail
    )
    .run();
  for (const offerKey of REVIEWER_OFFERS) {
    await db
      .prepare(
        `INSERT OR IGNORE INTO offer_entitlements (id, owner_email, offer_key, status, source, current_period_start,
          current_period_end, created_at, updated_at) VALUES (?, ?, ?, 'active', ?, ?, ?, ?, ?)`
      )
      .bind(crypto.randomUUID(), ownerEmail, offerKey, REVIEWER_SOURCE, now, expiresAt, now, now)
      .run();
  }
  const claimed = await db
    .prepare(`SELECT id FROM site_claims WHERE owner_email = ? AND host = ? AND revoked_at IS NULL LIMIT 1`)
    .bind(ownerEmail, demoHost)
    .first();
  if (!claimed)
    await db
      .prepare(
        `INSERT INTO site_claims (id, owner_email, host, verification_token, status, verification_method, created_at,
          updated_at, verified_at) VALUES (?, ?, ?, ?, 'verified', 'admin', ?, ?, ?)`
      )
      .bind(crypto.randomUUID(), ownerEmail, demoHost, `sfk-reviewer-${randomInviteCode()}`, now, now, now)
      .run();
  await logAdminAction(request, env, "grant-reviewer-access", true, admin.actorEmail, ownerEmail);
  const origin = env.SEOFIXKIT_APP_ORIGIN || new URL(request.url).origin;
  return jsonNoStore({
    ok: true,
    reviewer: {
      email: ownerEmail,
      inviteCode: code,
      signInUrl: `${origin}/beta?email=${encodeURIComponent(ownerEmail)}&invite=${encodeURIComponent(code)}`,
      demoHost,
      expiresAt,
      maxSignIns: REVIEWER_MAX_USES
    }
  });
}

/** @param {Request} request @param {Env} env */
export async function revokeReviewerAccess(request, env) {
  const admin = await adminAccessStatus(request, env, "revoke-reviewer-access");
  if (!admin.ok) return adminDeniedJson(admin);
  const body = await request.json().catch(() => ({}));
  const ownerEmail = normalizeEmail(body?.email || "");
  if (!ownerEmail) return json({ error: "Enter the reviewer account's email." }, 400);
  const now = new Date().toISOString();
  const db = env.WAITLIST_DB;
  const entitlements = await db
    .prepare(
      `UPDATE offer_entitlements SET status = 'inactive', revoked_at = ?, updated_at = ? WHERE owner_email = ? AND
        source = ? AND revoked_at IS NULL`
    )
    .bind(now, now, ownerEmail, REVIEWER_SOURCE)
    .run();
  await db
    .prepare(
      `UPDATE beta_invites SET status = 'revoked' WHERE owner_email = ? AND label = 'Directory reviewer' AND status =
        'active'`
    )
    .bind(ownerEmail)
    .run();
  await db
    .prepare(`UPDATE beta_sessions SET revoked_at = ? WHERE owner_email = ? AND revoked_at IS NULL AND expires_at > ?`)
    .bind(now, ownerEmail, now)
    .run();
  await logAdminAction(request, env, "revoke-reviewer-access", true, admin.actorEmail, ownerEmail);
  return jsonNoStore({ ok: true, revokedPlans: entitlements.meta?.changes || 0 });
}
