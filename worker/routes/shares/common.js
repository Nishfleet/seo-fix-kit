import { cleanReportDomain } from "../../lib/text.js";

export const reportDomainsEnabled = (env = {}) =>
  Boolean(cleanReportDomain(env.SEOFIXKIT_REPORT_DOMAIN_CNAME_TARGET || ""));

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

export async function activeReportShare(env, id) {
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

export function clientReportShareId(pathname, suffix = "") {
  const relative = pathname.slice("/r/".length);
  const id = suffix && relative.endsWith(suffix) ? relative.slice(0, -suffix.length) : relative;
  return decodeURIComponent(id || "");
}
