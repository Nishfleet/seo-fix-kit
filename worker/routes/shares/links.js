import { normalizeBrandingInput } from "../../../shared/white-label-report.js";
import { betaAccessResponse, betaAccessStatus, revokeOwnedRoute } from "../../lib/auth.js";
import { json, jsonNoStore } from "../../lib/http.js";
import { agencyWorkspaceAccessForOwner } from "../../lib/offers.js";
import { hasAgencyExtras, paidFeatureLockedResponse } from "../../lib/paid-features.js";
import { ownerReportRow } from "../../lib/report-data.js";
import { cleanText, isoDaysFromNow, parseJson, safeHostname } from "../../lib/text.js";
import { parseJsonBody } from "../../lib/validation.js";
import { reportClientLocale } from "../../lib/workspace-settings.js";
import { savedBrandingForOwner, workingReportDomain } from "../../lib/report-branding.js";
import { REPORT_SHARE_PASSWORD_MIN_LENGTH, ReportBrandingBody, ReportShareBody } from "./bodies.js";
import { reportDomainResponse } from "./domains.js";
import { shareToCamel } from "./common.js";
import { hashReportSharePassword } from "./passwords.js";

/** @typedef {import("./common.js").ShareRow} ShareRow */

/** @param {Request} request @param {Env} env */
export async function getReportBranding(request, env) {
  const access = await betaAccessStatus(request, env);
  if (!access.ok) return betaAccessResponse(access);
  return jsonNoStore({
    ok: true,
    unlocked: await hasAgencyExtras(env, access.ownerEmail, access),
    branding: await savedBrandingForOwner(env, access.ownerEmail)
  });
}

/** @param {Request} request @param {Env} env */
export async function saveReportBranding(request, env) {
  const parsed = await parseJsonBody(request, ReportBrandingBody);
  const access = await betaAccessStatus(request, env);
  if (!access.ok) return betaAccessResponse(access);
  if (parsed.error) return jsonNoStore(parsed.error, 400);
  if (!(await hasAgencyExtras(env, access.ownerEmail, access))) return paidFeatureLockedResponse();

  const current = await savedBrandingForOwner(env, access.ownerEmail);
  const branding = normalizeBrandingInput(parsed.data, current);
  const now = new Date().toISOString();
  await env.WAITLIST_DB.prepare(
    `INSERT INTO report_branding (owner_email, agency_name, logo_url, brand_color, accent_color, custom_domain,
      footer_text, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(owner_email) DO UPDATE SET
      agency_name = excluded.agency_name, logo_url = excluded.logo_url, brand_color = excluded.brand_color,
      accent_color = excluded.accent_color, custom_domain = excluded.custom_domain, footer_text =
      excluded.footer_text, updated_at = excluded.updated_at`
  )
    .bind(
      access.ownerEmail,
      branding.agencyName,
      branding.logoUrl || null,
      branding.brandColor,
      branding.accentColor,
      branding.customDomain || null,
      branding.footerText || null,
      now,
      now
    )
    .run();

  return jsonNoStore({ ok: true, branding });
}

/** @param {Request} request @param {Env} env */
export async function listReportShares(request, env) {
  const access = await betaAccessStatus(request, env);
  if (!access.ok) return betaAccessResponse(access);
  const url = new URL(request.url);
  const reportId = decodeURIComponent(url.pathname.slice("/api/reports/".length, -"/shares".length));
  const row = await ownerReportRow(env, reportId, access);
  if (!row) return json({ error: "Report not found." }, 404);
  /** @type {D1Result<ShareRow>} */
  const shares = await env.WAITLIST_DB.prepare(
    `SELECT * FROM report_share_links WHERE report_id = ? AND owner_email = ? AND status = 'active' ORDER BY updated_at
      DESC LIMIT 50`
  )
    .bind(reportId, access.ownerEmail)
    .all();
  const customDomain = await workingReportDomain(env, access.ownerEmail);
  const agencyWorkspace = await agencyWorkspaceAccessForOwner(env, access.ownerEmail, {
    clientLinks: shares.results.length
  });
  return jsonNoStore({
    ok: true,
    shares: shares.results.map((share) => reportShareResponse(share, url.origin, customDomain, env)),
    agencyWorkspace,
    clientName: await knownClientName(env, access.ownerEmail, row.target_host)
  });
}

/** @param {Env} env @param {string} ownerEmail @param {unknown} host */
async function knownClientName(env, ownerEmail, host) {
  if (!host) return "";
  const named = await env.WAITLIST_DB.prepare(
    `SELECT name FROM (
      SELECT name, 0 AS rank, '' AS at FROM agency_clients WHERE owner_email = ?1 AND host = ?2
      UNION ALL SELECT client_name, 1, created_at FROM agency_proposals WHERE owner_email = ?1 AND host = ?2
    ) WHERE TRIM(COALESCE(name, '')) != '' ORDER BY rank, at DESC LIMIT 1`
  )
    .bind(ownerEmail, host)
    .first()
    .catch(() => null);
  return String(named?.name || "").trim();
}

/** @param {Request} request @param {Env} env */
export async function createReportShare(request, env) {
  const parsed = await parseJsonBody(request, ReportShareBody);
  const access = await betaAccessStatus(request, env);
  if (!access.ok) return betaAccessResponse(access);
  if (parsed.error) return jsonNoStore(parsed.error, 400);
  const body = parsed.data;
  const url = new URL(request.url);
  const reportId = decodeURIComponent(url.pathname.slice("/api/reports/".length, -"/share".length));
  const row = await ownerReportRow(env, reportId, access);
  if (!row) return json({ error: "Report not found." }, 404);
  const count = await env.WAITLIST_DB.prepare(
    `SELECT COUNT(*) AS count FROM report_share_links WHERE report_id = ? AND owner_email = ? AND status = 'active'
      AND (expires_at IS NULL OR expires_at = '' OR expires_at > ?)`
  )
    .bind(reportId, access.ownerEmail, new Date().toISOString())
    .first();
  const agencyWorkspace = await agencyWorkspaceAccessForOwner(env, access.ownerEmail, {
    clientLinks: Number(count?.count || 0)
  });
  if (Number(count?.count || 0) >= agencyWorkspace.limits.clientLinksPerReport) {
    return jsonNoStore(
      {
        error: `This report already has ${agencyWorkspace.limits.clientLinksPerReport} active client links.`,
        code: "AGENCY_CLIENT_LINK_LIMIT",
        agencyWorkspace
      },
      429
    );
  }

  const report = parseJson(row.report_json, {});
  const now = new Date().toISOString();
  const { password } = body;
  if (password && password.length < REPORT_SHARE_PASSWORD_MIN_LENGTH) {
    return jsonNoStore(
      {
        error: `Client report passwords must be at least ${REPORT_SHARE_PASSWORD_MIN_LENGTH} characters.`,
        field: "password"
      },
      400
    );
  }
  const expiresDays = body.expiresDays || 0;
  const share = {
    id: crypto.randomUUID(),
    report_id: reportId,
    owner_email: access.ownerEmail,
    client_name: body.clientName || cleanText(safeHostname(report.url || row.url || ""), 120),
    status: "active",
    password_hash: password ? await hashReportSharePassword(password) : "",
    password_hint: body.passwordHint,
    expires_at: expiresDays > 0 ? isoDaysFromNow(Math.min(Math.max(expiresDays, 1), 180)) : "",
    created_at: now,
    updated_at: now,
    last_viewed_at: ""
  };
  await env.WAITLIST_DB.prepare(
    `INSERT INTO report_share_links (id, report_id, owner_email, client_name, status, password_hash, password_hint,
      expires_at, created_at, updated_at, last_viewed_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  )
    .bind(
      share.id,
      share.report_id,
      share.owner_email,
      share.client_name || null,
      share.status,
      share.password_hash || null,
      share.password_hint || null,
      share.expires_at || null,
      share.created_at,
      share.updated_at,
      null
    )
    .run();

  const customDomain = await workingReportDomain(env, access.ownerEmail);
  return jsonNoStore({ ok: true, share: reportShareResponse(share, url.origin, customDomain, env) });
}

export const revokeReportShare = revokeOwnedRoute(
  "/api/report-shares/",
  "report_share_links",
  "That client link was not found. Refresh to see your current links.",
  { revokedAt: false }
);

/** @param {Partial<ShareRow>} [row] @param {string} [origin] @param {Awaited<ReturnType<typeof workingReportDomain>>} [customDomain] @param {Partial<Env>} [env] */
export function reportShareResponse(row = {}, origin = "", customDomain = null, env = {}) {
  const shareOrigin = customDomain?.domain ? `https://${customDomain.domain}` : origin;
  return {
    id: row.id || "",
    reportId: row.report_id || "",
    clientName: row.client_name || "",
    status: row.status || "active",
    passwordProtected: Boolean(row.password_hash),
    passwordHint: row.password_hint || "",
    sharePath: row.id ? `/r/${row.id}` : "",
    shareUrl: row.id ? `${shareOrigin}/r/${row.id}` : "",
    pdfPath: row.id ? `/r/${row.id}.pdf` : "",
    pdfUrl: row.id ? `${shareOrigin}/r/${row.id}.pdf` : "",
    customDomain: customDomain ? reportDomainResponse(customDomain, env) : null,
    expiresAt: row.expires_at || "",
    createdAt: row.created_at || "",
    updatedAt: row.updated_at || "",
    lastViewedAt: row.last_viewed_at || ""
  };
}

/** @param {Env} env @param {ShareRow} row */
export const localizedShare = async (env, row) => ({
  ...shareToCamel(row),
  locale: await reportClientLocale(env, row.owner_email, row.report_id)
});
