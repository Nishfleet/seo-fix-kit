import { defaultBranding, normalizeBrandingInput } from "../../shared/white-label-report.js";
import { fetchPublicOnce } from "../../shared/url-safety.js";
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

const PROBE_TIMEOUT_MS = 2500;
const WORKING_TTL_MS = 10 * 60_000;
const BROKEN_TTL_MS = 60_000;

/** @type {WeakMap<object, Map<string, { ok: boolean, until: number }>>} */
const probes = new WeakMap();

/** @param {string} domain @param {string} token */
async function domainServesToken(domain, token) {
  const controller = new AbortController();
  /** @type {ReturnType<typeof setTimeout> | undefined} */
  let timer;
  const gaveUp = new Promise((resolve) => {
    timer = setTimeout(() => {
      controller.abort();
      resolve(false);
    }, PROBE_TIMEOUT_MS);
  });
  const answered = (async () => {
    const response = await fetchPublicOnce(`https://${domain}/.well-known/seofixkit-report-domain.txt`, {
      signal: controller.signal
    });
    return response.status === 200 && (await response.text()).trim() === token;
  })().catch(() => false);
  try {
    return Boolean(await Promise.race([answered, gaveUp]));
  } finally {
    clearTimeout(timer);
  }
}

/** @param {Env} env @param {string} ownerEmail @returns {Promise<Record<string, any> | null>} */
export async function workingReportDomain(env, ownerEmail) {
  try {
    const row = await primaryVerifiedReportDomain(env, ownerEmail);
    if (!row?.domain || !row.verification_token) return null;
    const cache = probes.get(env.WAITLIST_DB) || new Map();
    probes.set(env.WAITLIST_DB, cache);
    const key = `${row.domain}\n${row.verification_token}`;
    let seen = cache.get(key);
    if (!seen || seen.until <= Date.now()) {
      const ok = await domainServesToken(row.domain, row.verification_token);
      seen = { ok, until: Date.now() + (ok ? WORKING_TTL_MS : BROKEN_TTL_MS) };
      cache.set(key, seen);
    }
    return seen.ok ? row : null;
  } catch (error) {
    console.error("Report domain check failed", error);
    return null;
  }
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
