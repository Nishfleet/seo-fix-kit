import { AGENCY_WORKSPACE_OWNERS_SQL } from "./paid-features.js";
import { emailDomain, ssoProviders } from "./sso.js";

const CACHE_MS = 60_000;
/** @type {Map<string, { required: boolean, until: number, db: D1Database }>} */
const cache = new Map();

export const SSO_SESSION_METHODS = new Set(["sso", "founder"]);

/** @param {Env} env @param {string} email */
export async function ssoRequiredForEmail(env, email) {
  if (!ssoProviders(env).length) return false;
  const domain = emailDomain(email);
  if (!domain) return false;
  const hit = cache.get(domain);
  if (hit && hit.until > Date.now() && hit.db === env.WAITLIST_DB) return hit.required;
  const row = await env.WAITLIST_DB.prepare(
    `SELECT d.require_sso FROM sso_domains d JOIN (${AGENCY_WORKSPACE_OWNERS_SQL}) a ON a.owner_email = d.owner_email
      WHERE d.domain = ? AND d.verified_at IS NOT NULL LIMIT 1`
  )
    .bind(domain)
    .first();
  const required = Boolean(row && Number(row.require_sso) === 1);
  if (cache.size > 500) cache.clear();
  cache.set(domain, { required, until: Date.now() + CACHE_MS, db: env.WAITLIST_DB });
  return required;
}

/** @param {string} domain */
export function forgetSsoRequirement(domain) {
  cache.delete(String(domain || "").toLowerCase());
}
