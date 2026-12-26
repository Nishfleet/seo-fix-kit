/** @description What every agency route shares: the agency workspace gate, host parsing and client lookup, the work log writer, the client portal link, the HTML response and the client email failure log. */
import { betaAccessResponse, betaAccessStatus } from "../../lib/auth.js";
import { secureHeaders } from "../../lib/http.js";
import { agencyWorkspaceLockedResponse, hasAgencyWorkspace } from "../../lib/paid-features.js";
import { RECIPIENT_SUPPRESSED, emailErrorCode } from "../../lib/email-guard.js";
import { logServerError } from "../../lib/server-errors.js";
import { cleanText, randomHex } from "../../lib/text.js";

const HOST = /^[a-z0-9.-]{1,253}$/;

export const nowIso = () => new Date().toISOString();
/** @param {string} host */
export const hostVariants = (host) => [host, host.startsWith("www.") ? host.slice(4) : `www.${host}`];

/** @param {Request} request @param {Env} env */
export async function agencyAccess(request, env) {
  const access = await betaAccessStatus(request, env);
  if (!access.ok) return { response: betaAccessResponse(access) };
  if (!(await hasAgencyWorkspace(env, access.ownerEmail, access))) return { response: agencyWorkspaceLockedResponse() };
  return { access, owner: access.ownerEmail };
}

/** @param {unknown} value */
export function hostParam(value) {
  const host = String(
    decodeURIComponent(/** @type {string} decodeURIComponent stringifies what it gets */ (value || ""))
  )
    .trim()
    .toLowerCase();
  return HOST.test(host) && host.includes(".") ? host : "";
}

/** @param {Env} env @param {string} owner @param {string} host @param {string} kind @param {unknown} note */
export async function logWork(env, owner, host, kind, note) {
  await env.WAITLIST_DB.prepare(
    `INSERT INTO agency_work_log (owner_email, host, kind, note, created_at) VALUES (?, ?, ?, ?, ?)`
  )
    .bind(owner, host, kind, cleanText(note, 500), nowIso())
    .run();
}

/** @param {Env} env @param {string} owner @returns {Promise<string | undefined>} */
async function portalIdFor(env, owner) {
  /** @type {{ id: string } | null} */
  const row = await env.WAITLIST_DB.prepare(`SELECT id FROM agency_portals WHERE owner_email = ?`).bind(owner).first();
  if (row?.id) return row.id;
  await env.WAITLIST_DB.prepare(
    `INSERT INTO agency_portals (owner_email, id, created_at) VALUES (?, ?, ?) ON CONFLICT(owner_email) DO NOTHING`
  )
    .bind(owner, randomHex(8), nowIso())
    .run();
  /** @type {{ id: string } | null} */
  const created = await env.WAITLIST_DB.prepare(`SELECT id FROM agency_portals WHERE owner_email = ?`)
    .bind(owner)
    .first();
  return created?.id;
}

/** @param {Env} env @param {string} owner @param {string} origin */
export async function portalUrlFor(env, owner, origin) {
  /** @type {{ domain: string } | null} */
  const domain = await env.WAITLIST_DB.prepare(
    `SELECT domain FROM report_domains WHERE owner_email = ? AND status = 'verified' AND revoked_at IS NULL ORDER BY
      verified_at DESC LIMIT 1`
  )
    .bind(owner)
    .first();
  if (domain?.domain) return `https://${domain.domain}/portal`;
  return `${origin}/portal/${await portalIdFor(env, owner)}`;
}

/** @param {Env} env @param {string} owner @param {string} host */
export async function knownClientHost(env, owner, host) {
  const row = await env.WAITLIST_DB.prepare(
    `SELECT 1 AS found FROM audit_reports WHERE owner_email = ? AND target_host = ? LIMIT 1`
  )
    .bind(owner, host)
    .first();
  return Boolean(row);
}

/** @description Keeps a lasting record of a client email that didn't go out, beyond the send log, so it shows in the
 * server errors and their alert. An address that bounced or complained before is expected, so it isn't one.
 */
/** @param {Env} env @param {string} tag @param {unknown} error */
export async function clientEmailFailed(env, tag, error) {
  if (emailErrorCode(error) === RECIPIENT_SUPPRESSED) return;
  await logServerError(env, `client-email:${tag}`, error);
}

/** @param {string} html @param {number} [status] */
export function htmlResponse(html, status = 200) {
  return new Response(html, {
    status,
    headers: secureHeaders({
      "content-type": "text/html; charset=utf-8",
      "cache-control": "no-store",
      "x-robots-tag": "noindex, nofollow"
    })
  });
}
