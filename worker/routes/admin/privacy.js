import { jsonNoStore } from "../../lib/http.js";
import { normalizeEmail } from "../../lib/text.js";
import { body, email, parseJsonBody, text } from "../../lib/validation.js";
import { deleteAccount, deletionBlockedMessage } from "../../lib/account-deletion.js";
import { eraseSubjectData, exportSubjectData } from "../../lib/subject-data.js";
import { adminAccessStatus, adminDeniedJson, logAdminAction } from "../../lib/auth.js";

const AccountDeletionBody = body({ email: email(), confirmEmail: text(254) });

/** @param {Request} request @param {Env} env */
export async function deleteAccountAdmin(request, env) {
  const admin = await adminAccessStatus(request, env, "delete-account");
  if (!admin.ok) return adminDeniedJson(admin);
  const parsed = await parseJsonBody(request, AccountDeletionBody);
  if (parsed.error) return jsonNoStore(parsed.error, 400);
  const ownerEmail = normalizeEmail(parsed.data.email);
  if (normalizeEmail(parsed.data.confirmEmail) !== ownerEmail) {
    return jsonNoStore({ error: "Type the account email exactly to confirm." }, 400);
  }
  const result = await deleteAccount(env, ownerEmail, { actor: admin.actorEmail });
  if (!result.ok)
    return jsonNoStore({ error: deletionBlockedMessage(result.blockers), blockers: result.blockers }, 409);
  await logAdminAction(request, env, "delete-account", true, admin.actorEmail, result.deletionId);
  return jsonNoStore(result);
}

/** @param {Request} request @param {Env} env */
export async function exportSubjectAdmin(request, env) {
  const admin = await adminAccessStatus(request, env, "dsar-export");
  if (!admin.ok) return adminDeniedJson(admin);
  const email = normalizeEmail(new URL(request.url).searchParams.get("email") || "");
  if (!email) return jsonNoStore({ error: "Add ?email= with the address the request came from." }, 400);
  const payload =
    /** @type {NonNullable<Awaited<ReturnType<typeof exportSubjectData>>>} null only for an empty email, refused above */ (
      await exportSubjectData(env, email)
    );
  await logAdminAction(
    request,
    env,
    "dsar-export",
    true,
    admin.actorEmail,
    `${Object.keys(payload.tables).length} tables`
  );
  return new Response(JSON.stringify(payload, null, 2), {
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
      "content-disposition": `attachment; filename="data-request-${payload.exportedAt.slice(0, 10)}.json"`
    }
  });
}

/** @param {Request} request @param {Env} env */
export async function eraseSubjectAdmin(request, env) {
  const admin = await adminAccessStatus(request, env, "dsar-erase");
  if (!admin.ok) return adminDeniedJson(admin);
  const parsed = await parseJsonBody(request, AccountDeletionBody);
  if (parsed.error) return jsonNoStore(parsed.error, 400);
  const email = normalizeEmail(parsed.data.email);
  if (!email || normalizeEmail(parsed.data.confirmEmail) !== email) {
    return jsonNoStore({ error: "Type the email exactly to confirm." }, 400);
  }
  const result = await eraseSubjectData(env, email, { actor: admin.actorEmail });
  if (!result.ok)
    return jsonNoStore({ error: deletionBlockedMessage(result.blockers), blockers: result.blockers }, 409);
  await logAdminAction(request, env, "dsar-erase", true, admin.actorEmail, result.deletionId || "no account");
  return jsonNoStore(result);
}
