import { siteKey } from "../../shared/chart-notes.js";
import { BUSINESS_SIZES } from "../../shared/coverage-rules.js";
import { apiAccessResponse, apiAccessStatus, betaAccessResponse, betaAccessStatus } from "../lib/auth.js";
import { jsonNoStore } from "../lib/http.js";

const PATH = /^\/(api|v1)\/sites\/([^/]+)\/profile$/;

/** @param {Request} request
 * @param {Env} env
 * @param {boolean} api */
async function access(request, env, api) {
  const status = api ? await apiAccessStatus(request, env) : await betaAccessStatus(request, env);
  if (!status.ok) return { error: api ? apiAccessResponse(status) : betaAccessResponse(status) };
  const match = new URL(request.url).pathname.match(PATH);
  const host = match ? siteKey(decodeURIComponent(match[2])) : "";
  if (!host) return { error: jsonNoStore({ error: "Use a site domain, like example.com." }, 400) };
  return { ownerEmail: status.ownerEmail, host };
}

/** @param {Env} env
 * @param {string} ownerEmail
 * @param {unknown} siteUrlOrHost */
export async function siteProfileFor(env, ownerEmail, siteUrlOrHost) {
  const host = siteKey(siteUrlOrHost);
  if (!ownerEmail || !host) return { businessSize: "" };
  const row = await env.WAITLIST_DB.prepare(
    `SELECT business_size FROM site_profiles WHERE owner_email = ? AND site_host = ?`
  )
    .bind(ownerEmail, host)
    .first()
    .catch(() => null);
  const businessSize = String(row?.business_size || "");
  return { businessSize: businessSize in BUSINESS_SIZES ? businessSize : "" };
}

/** @param {string} host
 * @param {{ businessSize: unknown }} profile */
const profileResponse = (host, profile) =>
  jsonNoStore({ ok: true, site: host, business_size: profile.businessSize, business_sizes: BUSINESS_SIZES });

const read = (/** @type {boolean} */ api) => async (/** @type {Request} */ request, /** @type {Env} */ env) => {
  const owned = await access(request, env, api);
  if (owned.error) return owned.error;
  return profileResponse(owned.host, await siteProfileFor(env, owned.ownerEmail, owned.host));
};

const write = (/** @type {boolean} */ api) => async (/** @type {Request} */ request, /** @type {Env} */ env) => {
  const owned = await access(request, env, api);
  if (owned.error) return owned.error;
  const input = await request.json().catch(() => null);
  const size = String(input?.business_size ?? input?.businessSize ?? "");
  if (size && !(size in BUSINESS_SIZES))
    return jsonNoStore(
      { error: `business_size must be one of: ${Object.keys(BUSINESS_SIZES).join(", ")}, or empty.` },
      400
    );
  await env.WAITLIST_DB.prepare(
    `INSERT INTO site_profiles (owner_email, site_host, business_size, updated_at) VALUES (?, ?, ?, ?)
      ON CONFLICT (owner_email, site_host) DO UPDATE SET business_size = excluded.business_size,
      updated_at = excluded.updated_at`
  )
    .bind(owned.ownerEmail, owned.host, size, new Date().toISOString())
    .run();
  return profileResponse(owned.host, { businessSize: size });
};

export const getSiteProfile = read(false);
export const putSiteProfile = write(false);
export const apiGetSiteProfile = read(true);
export const apiPutSiteProfile = write(true);
