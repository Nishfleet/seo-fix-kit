import { adminAccessStatus, adminDeniedJson, logAdminAction } from "../lib/auth.js";
import { clientEmailHealth } from "../lib/client-email-health.js";
import { emailHealth, suppressRecipient, unsuppressRecipient } from "../lib/email-guard.js";
import { jsonNoStore } from "../lib/http.js";
import { parseJsonBody, z } from "../lib/validation.js";

const SuppressionBody = z.object({
  email: z.string().trim().email().max(320),
  action: z.enum(["suppress", "unsuppress"])
});

/** @param {Request} request @param {Env} env */
export async function getEmailHealth(request, env) {
  const admin = await adminAccessStatus(request, env, "email-health");
  if (!admin.ok) return adminDeniedJson(admin);
  const [health, client] = await Promise.all([emailHealth(env), clientEmailHealth(env)]);
  return jsonNoStore({ ok: true, ...health, client });
}

/** @param {Request} request @param {Env} env */
export async function changeEmailSuppression(request, env) {
  const admin = await adminAccessStatus(request, env, "email-suppression");
  if (!admin.ok) return adminDeniedJson(admin);
  const parsed = await parseJsonBody(request, SuppressionBody);
  if (parsed.error) return jsonNoStore(parsed.error, 400);
  const { email, action } = parsed.data;
  const changed =
    action === "suppress"
      ? await suppressRecipient(env, { email, reason: "manual", source: "admin" })
      : await unsuppressRecipient(env, email);
  await logAdminAction(request, env, `email-${action}`, changed, admin.actorEmail, "");
  return jsonNoStore({ ok: true, action, changed });
}
