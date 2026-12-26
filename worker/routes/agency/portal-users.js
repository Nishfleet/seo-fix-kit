/** @description Client portal logins the agency adds and removes: the invite email, its daily caps and ending the sessions of removed logins. */
import { emailButton, emailHeading, emailText } from "../../../shared/email-layout.js";
import { escapeHtml } from "../../../shared/html.js";
import { clientEmailBrand, clientEmailSender } from "../../lib/agency-sender.js";
import { sendWorkerEmailWithRetry } from "../../lib/email.js";
import { json, jsonNoStore } from "../../lib/http.js";
import { suppressedClientEmails } from "../../lib/client-reports.js";
import { checkQuotaSet, sha256Hex } from "../../lib/security.js";
import { dayWindow, normalizeEmail } from "../../lib/text.js";
import { body, email, parseJsonBody } from "../../lib/validation.js";
import { clientLayoutText, clientText } from "../../../shared/client-locale.js";
import { clientLocaleFor } from "../../lib/workspace-settings.js";
import { reportBrandingForOwner } from "../shares.js";
import {
  nowIso,
  agencyAccess,
  hostParam,
  logWork,
  portalUrlFor,
  knownClientHost,
  clientEmailFailed
} from "./common.js";

const PortalUserBody = body({ email: email() });

/** @param {Request} request @param {Env} env @param {{ host?: string }} params */
export async function addPortalUser(request, env, params) {
  const gate = await agencyAccess(request, env);
  if (gate.response) return gate.response;
  const host = hostParam(params.host);
  if (!host || !(await knownClientHost(env, gate.owner, host))) return json({ error: "Client not found." }, 404);
  const parsed = await parseJsonBody(request, PortalUserBody);
  if (parsed.error) return json(parsed.error, 400);
  const userEmail = normalizeEmail(parsed.data.email);
  const count = await env.WAITLIST_DB.prepare(
    `SELECT COUNT(*) AS n FROM client_portal_users WHERE owner_email = ? AND revoked_at IS NULL`
  )
    .bind(gate.owner)
    .first();
  if (Number(count?.n || 0) >= 500) return json({ error: "You have reached 500 portal logins." }, 429);
  const id = crypto.randomUUID();
  const inserted = await env.WAITLIST_DB.prepare(
    `INSERT OR IGNORE INTO client_portal_users (id, owner_email, host, email, created_at) VALUES (?, ?, ?, ?, ?)`
  )
    .bind(id, gate.owner, host, userEmail, nowIso())
    .run();
  const portalUrl = await portalUrlFor(env, gate.owner, new URL(request.url).origin);
  let invited = null;
  let restored = false;
  if (Number(inserted?.meta?.changes || 0) > 0) {
    await logWork(env, gate.owner, host, "portal", `Gave ${userEmail} a portal login`);
    restored = await removedRecently(env, gate.owner, host, userEmail, id);
    if (!restored) invited = await sendPortalInvite(env, { owner: gate.owner, host, userEmail, portalUrl });
  }
  return jsonNoStore({
    ok: true,
    portalUrl,
    ...(invited === null ? {} : { invited }),
    ...(restored ? { restored } : {})
  });
}

export const PORTAL_INVITES_PER_DAY = 50;
export const PORTAL_INVITES_PER_ADDRESS_PER_DAY = 3;

/** @description Whether this login was removed less than a day ago, so adding it back gives the access back without
 * a second invite email.
 */
/** @param {Env} env @param {string} owner @param {string} host @param {string} userEmail @param {string} newId */
async function removedRecently(env, owner, host, userEmail, newId) {
  const row = await env.WAITLIST_DB.prepare(
    `SELECT 1 AS found FROM client_portal_users WHERE owner_email = ? AND host = ? AND email = ? AND id != ?
      AND revoked_at IS NOT NULL AND revoked_at > ? LIMIT 1`
  )
    .bind(owner, host, userEmail, newId, new Date(Date.now() - 86_400_000).toISOString())
    .first();
  return Boolean(row?.found);
}

/** @description Daily caps on portal invite emails, so one workspace can't spend the sending quota that sign-in links
 * and receipts share, or mail one person over and over.
 */
/** @param {Env} env @param {string} owner @param {string} userEmail */
async function portalInviteQuota(env, owner, userEmail) {
  const day = dayWindow(new Date());
  const ownerHash = await sha256Hex(owner);
  return checkQuotaSet(env, [
    {
      bucket: `portal-invite:${day.key}:${ownerHash}`,
      limit: PORTAL_INVITES_PER_DAY,
      windowStart: day.key,
      resetAt: day.resetAt,
      error: "Too many portal invites today."
    },
    {
      bucket: `portal-invite:${day.key}:${ownerHash}:${await sha256Hex(userEmail)}`,
      limit: PORTAL_INVITES_PER_ADDRESS_PER_DAY,
      windowStart: day.key,
      resetAt: day.resetAt,
      error: "Too many portal invites to this address today."
    }
  ]);
}

/** @description Emails a new portal login its invite. Returns false, with nothing sent, when email is off, the client
 * asked to stop getting this agency's email, or a daily cap is reached; the agency then shares the portal link itself.
 */
/** @param {Env} env @param {{ owner: string, host: string, userEmail: string, portalUrl: string }} invite */
async function sendPortalInvite(env, { owner, host, userEmail, portalUrl }) {
  if (!env.EMAIL) return false;
  if ((await suppressedClientEmails(env, owner, [userEmail])).size) return false;
  if (!(await portalInviteQuota(env, owner, userEmail)).ok) return false;
  const [branding, locale] = await Promise.all([reportBrandingForOwner(env, owner), clientLocaleFor(env, owner, host)]);
  /** @param {string} key @param {Record<string, string>} [vars] */
  const t = (key, vars) => clientText(locale.language, key, vars);
  const sender = await clientEmailSender(env, owner, branding.agencyName);
  const agency = sender.brandName || branding.agencyName;
  const bodyLine = t("inviteBody", { agency, host });
  const bodyHtml = escapeHtml(t("inviteBody", { agency: "{agency}", host: "{host}" }))
    .replace("{agency}", escapeHtml(agency))
    .replace("{host}", `<strong>${escapeHtml(host)}</strong>`);
  const signInHtml = escapeHtml(t("inviteSignIn", { email: "{email}" })).replace(
    "{email}",
    () => `<strong>${escapeHtml(userEmail)}</strong>`
  );
  return sendWorkerEmailWithRetry(env, {
    sender,
    brand: clientEmailBrand(branding, sender),
    to: userEmail,
    language: locale.language,
    subject: t("inviteSubject", { agency }),
    preheader: t("invitePreheader", { host }),
    tag: "client-portal-invite",
    owner,
    text: `${bodyLine}\n\n${t("inviteSignIn", { email: userEmail })}\n${portalUrl}`,
    html: `${emailHeading(t("inviteSubject", { agency }))}${emailText(bodyHtml, { html: true })}${emailButton(portalUrl, t("inviteCta"), clientLayoutText(t), { accent: branding.brandColor || "" })}${emailText(signInHtml, { html: true, size: 14, tone: "muted" })}`
  }).then(
    () => true,
    async (error) => {
      await clientEmailFailed(env, "client-portal-invite", error);
      return false;
    }
  );
}

/** @description Sign a client out of the portal once they have no active, unarchived client left with this agency, so an old 30-day session does not come back to life when the address is added again or the client is restored. Pass `email` for one login, or `host` for every login on that client. */
/** @param {Env} env @param {string} owner @param {{ email?: string, host?: string }} [scope] */
export async function endOrphanPortalSessions(env, owner, { email = "", host = "" } = {}) {
  const scope = email
    ? { sql: `email = ?`, values: [email] }
    : {
        sql: `email IN (SELECT email FROM client_portal_users WHERE owner_email = ? AND host = ?)`,
        values: [owner, host]
      };
  await env.WAITLIST_DB.prepare(
    `DELETE FROM client_portal_tokens WHERE owner_email = ? AND kind = 'session' AND ${scope.sql} AND NOT EXISTS (SELECT
      1 FROM client_portal_users u LEFT JOIN agency_clients c ON c.owner_email = u.owner_email AND c.host = u.host WHERE
      u.owner_email = client_portal_tokens.owner_email AND u.email = client_portal_tokens.email AND u.revoked_at IS NULL
      AND c.archived_at IS NULL)`
  )
    .bind(owner, ...scope.values)
    .run();
}

/** @param {Request} request @param {Env} env @param {{ id?: string }} params */
export async function removePortalUser(request, env, params) {
  const gate = await agencyAccess(request, env);
  if (gate.response) return gate.response;
  const id = String(params.id || "");
  /** @type {{ email: string | null } | null} */
  const user = await env.WAITLIST_DB.prepare(`SELECT email FROM client_portal_users WHERE id = ? AND owner_email = ?`)
    .bind(id, gate.owner)
    .first();
  await env.WAITLIST_DB.prepare(
    `UPDATE client_portal_users SET revoked_at = ? WHERE id = ? AND owner_email = ? AND revoked_at IS NULL`
  )
    .bind(nowIso(), id, gate.owner)
    .run();
  if (user?.email) await endOrphanPortalSessions(env, gate.owner, { email: user.email });
  return jsonNoStore({ ok: true });
}
