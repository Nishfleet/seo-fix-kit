import { defaultBranding, normalizeBrandingInput } from "../../shared/white-label-report.js";
import { hasAgencyExtras } from "./paid-features.js";

/** @param {Env} env @param {string} ownerEmail */
export async function reportBrandingForOwner(env, ownerEmail) {
  if (!(await hasAgencyExtras(env, ownerEmail))) return defaultBranding();
  return savedBrandingForOwner(env, ownerEmail);
}

/** @param {Env} env @param {string} ownerEmail */
export async function savedBrandingForOwner(env, ownerEmail) {
  const row = await env.WAITLIST_DB.prepare(`SELECT * FROM report_branding WHERE owner_email = ? LIMIT 1`)
    .bind(ownerEmail)
    .first();
  return row ? normalizeBrandingInput(reportBrandingFromRow(row), defaultBranding()) : defaultBranding();
}

/** @param {Env} env @param {string} ownerEmail @returns {Promise<Record<string, any> | null>} */
export async function primaryVerifiedReportDomain(env, ownerEmail) {
  const row = await env.WAITLIST_DB.prepare(
    `SELECT * FROM report_domains WHERE owner_email = ? AND status = 'verified' AND revoked_at IS NULL ORDER BY
      verified_at DESC, updated_at DESC LIMIT 1`
  )
    .bind(ownerEmail)
    .first();
  if (!row?.id || !(await hasAgencyExtras(env, ownerEmail))) return null;
  return row;
}

/** @param {Record<string, any> | null} [row] */
export const reportBrandingFromRow = (row = {}) => ({
  agencyName: row?.agency_name || "",
  logoUrl: row?.logo_url || "",
  brandColor: row?.brand_color || "",
  accentColor: row?.accent_color || "",
  customDomain: row?.custom_domain || "",
  footerText: row?.footer_text || ""
});
