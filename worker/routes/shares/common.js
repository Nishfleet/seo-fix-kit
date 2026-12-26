import { cleanReportDomain } from "../../lib/text.js";

/** @typedef {{ id: string, report_id: string, owner_email: string, client_name: string | null, status: string, password_hash: string | null, password_hint: string | null, expires_at: string | null, created_at: string, updated_at: string, last_viewed_at: string | null }} ShareRow A report_share_links row */

/** @param {{ SEOFIXKIT_REPORT_DOMAIN_CNAME_TARGET?: string }} [env] */
export const reportDomainsEnabled = (env = {}) =>
  Boolean(cleanReportDomain(env.SEOFIXKIT_REPORT_DOMAIN_CNAME_TARGET || ""));

/** @param {Partial<ShareRow>} [row] */
export const shareToCamel = (row = {}) => ({
  id: row.id || "",
  reportId: row.report_id || "",
  ownerEmail: row.owner_email || "",
  clientName: row.client_name || "",
  status: row.status || "active",
  passwordHint: row.password_hint || "",
  expiresAt: row.expires_at || "",
  createdAt: row.created_at || "",
  updatedAt: row.updated_at || "",
  lastViewedAt: row.last_viewed_at || ""
});

/** @param {Env} env @param {string} id @returns {Promise<ShareRow | null>} */
export async function activeReportShare(env, id) {
  /** @type {ShareRow | null} */
  const row = await env.WAITLIST_DB.prepare(`SELECT * FROM report_share_links WHERE id = ? LIMIT 1`).bind(id).first();
  if (!row?.id || row.status !== "active") return null;
  if (row.expires_at && row.expires_at <= new Date().toISOString()) {
    await env.WAITLIST_DB.prepare(`UPDATE report_share_links SET status = 'expired', updated_at = ? WHERE id = ?`)
      .bind(new Date().toISOString(), row.id)
      .run();
    return null;
  }
  return row;
}

/** @param {string} pathname @param {string} [suffix] */
export function clientReportShareId(pathname, suffix = "") {
  const relative = pathname.slice("/r/".length);
  const id = suffix && relative.endsWith(suffix) ? relative.slice(0, -suffix.length) : relative;
  return decodeURIComponent(id || "");
}
