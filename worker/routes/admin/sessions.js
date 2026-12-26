import { isEmailConfigured } from "../../../shared/fulfillment.js";
import { sendWorkerEmail } from "../../lib/email.js";
import { jsonNoStore } from "../../lib/http.js";
import { body, optionalEmail, parseJsonBody } from "../../lib/validation.js";
import {
  adminAccessStatus,
  adminDeniedJson,
  createBetaSession,
  isFounderEmail,
  logAdminAction
} from "../../lib/auth.js";
import { recordWorkspaceEvent } from "../../lib/audit-log.js";
import { supportSignInMessage } from "../../lib/account-emails.js";
import { dictionaryFor, localizeEmail, recipientLanguage } from "../../lib/email-language.js";

const AdminBetaSessionBody = body({ ownerEmail: optionalEmail() }, { email: "ownerEmail" });

/** @type {number} how long an admin-made support session lasts */
const SUPPORT_SESSION_SECONDS = 30 * 60;

/** @param {Request} request @param {Env} env */
export async function createAdminBetaSession(request, env) {
  const admin = await adminAccessStatus(request, env, "create-beta-proof-session");
  if (!admin.ok) return adminDeniedJson(admin);

  const parsed = await parseJsonBody(request, AdminBetaSessionBody);
  if (parsed.error) return jsonNoStore(parsed.error, 400);
  const { ownerEmail } = parsed.data;
  if (!ownerEmail) return jsonNoStore({ error: "Enter a valid owner email." }, 400);

  const founder = await isFounderEmail(env, ownerEmail);
  const accessMode = founder ? "founder-override" : "support";
  const session = await createBetaSession(request, env, {
    ownerEmail,
    inviteId: null,
    accessMode,
    signInMethod: founder ? "founder" : "support",
    ttlSeconds: SUPPORT_SESSION_SECONDS
  });
  await logAdminAction(request, env, "create-beta-proof-session", true, admin.actorEmail, ownerEmail);
  await recordWorkspaceEvent(env, request, {
    ownerEmail,
    action: "support.signed_in",
    target: `until ${session.expiresAt.slice(11, 16)} UTC`,
    actor: admin.actorEmail
  });
  if (!founder && isEmailConfigured(env)) {
    try {
      const language = await recipientLanguage(env, ownerEmail).catch(() => "en");
      const message = await localizeEmail(
        (t) => supportSignInMessage({ minutes: SUPPORT_SESSION_SECONDS / 60, t }),
        await dictionaryFor(env, language),
        language
      );
      await sendWorkerEmail(env, { to: ownerEmail, ...message, tag: "support-sign-in" });
    } catch (error) {
      console.error("Support sign-in notice failed", /** @type {Error | undefined} */ (error)?.message || "");
    }
  }

  const response = jsonNoStore({ ok: true, ownerEmail, accessMode, expiresAt: session.expiresAt });
  response.headers.append("set-cookie", session.cookie);
  return response;
}
