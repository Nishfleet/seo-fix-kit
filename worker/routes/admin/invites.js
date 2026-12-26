import { json, jsonNoStore } from "../../lib/http.js";
import { sha256Hex } from "../../lib/security.js";
import { cleanInviteCode, isoDaysFromNow } from "../../lib/text.js";
import { body, isoDateSchema, optionalEmail, parseJsonBody, text, z } from "../../lib/validation.js";
import { adminAccessStatus, adminDeniedJson, logAdminAction } from "../../lib/auth.js";
import { DEFAULT_INVITE_TTL_DAYS, randomInviteCode } from "../access.js";
import { blankToUndefined } from "./fields.js";

const MAX_INVITE_USES = 10;

const MAX_INVITE_TTL_DAYS = 365;

/** @param {number} max @param {string} message */
const wholeNumberUpTo = (max, message) =>
  z.preprocess(
    blankToUndefined,
    z.coerce
      .number({ error: message })
      .int({ error: message })
      .min(1, { error: message })
      .max(max, { error: message })
      .optional()
  );

const InviteBody = body(
  {
    email: optionalEmail(),
    code: z.union([z.string(), z.number()]).nullish(),
    maxUses: wholeNumberUpTo(MAX_INVITE_USES, `Uses must be a whole number from 1 to ${MAX_INVITE_USES}.`),
    expiresAt: z.preprocess(blankToUndefined, isoDateSchema.optional()),
    ttlDays: wholeNumberUpTo(MAX_INVITE_TTL_DAYS, `Days must be a whole number from 1 to ${MAX_INVITE_TTL_DAYS}.`),
    label: text(120)
  },
  { ownerEmail: "email" }
);

/** @param {Request} request @param {Env} env */
export async function createInvite(request, env) {
  const admin = await adminAccessStatus(request, env, "create-invite");
  if (!admin.ok) return adminDeniedJson(admin);

  const parsed = await parseJsonBody(request, InviteBody);
  if (parsed.error) return json(parsed.error, 400);
  const body = parsed.data;
  const ownerEmail = body.email;
  if (!ownerEmail) return json({ error: "Enter a valid invite email." }, 400);

  const code = cleanInviteCode(body.code || randomInviteCode());
  if (!code) return json({ error: "Invite code must be at least 8 letters or numbers." }, 400);

  const now = new Date().toISOString();
  const id = crypto.randomUUID();
  const codeHash = await sha256Hex(code);
  const maxUses = body.maxUses ?? 1;
  if (body.expiresAt && body.expiresAt <= now) return json({ error: "Pick an expiry date in the future." }, 400);
  const ttlDays = body.ttlDays ?? DEFAULT_INVITE_TTL_DAYS;
  const expiresAt = body.expiresAt || isoDaysFromNow(ttlDays);
  const label = body.label || "Private beta invite";

  await env.WAITLIST_DB.prepare(
    `INSERT INTO beta_invites (id, code_hash, owner_email, label, status, max_uses, used_count, created_at, expires_at,
      created_by) VALUES (?, ?, ?, ?, 'active', ?, 0, ?, ?, ?)`
  )
    .bind(id, codeHash, ownerEmail, label, maxUses, now, expiresAt, admin.actorEmail)
    .run();
  await logAdminAction(request, env, "create-invite", true, admin.actorEmail, ownerEmail);

  return jsonNoStore({
    ok: true,
    invite: {
      id,
      ownerEmail,
      code,
      label,
      maxUses,
      usedCount: 0,
      expiresAt,
      url: `${new URL(request.url).origin}/beta?email=${encodeURIComponent(ownerEmail)}&invite=${encodeURIComponent(code)}`
    }
  });
}
