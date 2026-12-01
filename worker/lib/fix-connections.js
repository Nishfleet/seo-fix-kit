import { createShopifyAdapter } from "../../shared/fix-apply/shopify.js";
import { createWebflowAdapter } from "../../shared/fix-apply/webflow.js";
import { createWordPressAdapter } from "../../shared/fix-apply/wordpress.js";
import { fetchPublicUrl, resolvesToPrivateAddress } from "../../shared/url-safety.js";
import { openJson, sealJson, secretBoxConfigured } from "./secret-box.js";
import { parseJson } from "./text.js";

export const FIX_PROVIDERS = ["wordpress", "shopify", "webflow"];
const REQUEST_TIMEOUT_MS = 20_000;
const SHOPIFY_HOST = /^[a-z0-9][a-z0-9-]{0,60}\.myshopify\.com$/;
const VENDOR_HOSTS = new Set(["api.webflow.com", "webflow.com"]);

export function providerAvailability(env) {
  const sealed = secretBoxConfigured(env);
  return {
    wordpress: sealed,
    shopify: sealed && Boolean(env.SHOPIFY_API_KEY && env.SHOPIFY_API_SECRET),
    webflow: sealed && Boolean(env.WEBFLOW_CLIENT_ID && env.WEBFLOW_CLIENT_SECRET)
  };
}

export function vendorRequest(url, init = {}) {
  const host = new URL(url).hostname;
  if (!VENDOR_HOSTS.has(host) && !SHOPIFY_HOST.test(host)) {
    return Promise.reject(new Error(`Refusing to call ${host}.`));
  }
  // eslint-disable-next-line no-restricted-globals -- fixed vendor hosts only: api.webflow.com, webflow.com and *.myshopify.com, checked above
  return fetch(url, { ...init, redirect: "manual", signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
}

function runtimeFetch(url, init) {
  // eslint-disable-next-line no-restricted-globals -- handed only to fetchPublicUrl, which checks every hop against private addresses
  return fetch(url, init);
}

export async function customerSiteRequest(url, init = {}, options = {}) {
  const { response } = await fetchPublicUrl(
    runtimeFetch,
    url,
    { ...init, signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) },
    {
      maxRedirects: options.followRedirects ? 3 : 0,
      privateAddressResolver: (host) => resolvesToPrivateAddress(host, runtimeFetch)
    }
  );
  if ([301, 302, 303, 307, 308].includes(response.status)) {
    throw new Error("The site answered with a redirect. Use the site's final address (for example with https or www).");
  }
  return response;
}

export function adapterFor(provider) {
  if (provider === "wordpress") return createWordPressAdapter({ request: customerSiteRequest });
  if (provider === "shopify") return createShopifyAdapter({ request: vendorRequest });
  if (provider === "webflow") return createWebflowAdapter({ request: vendorRequest });
  return null;
}

function aad(row) {
  return `${row.id}:${row.owner_email}:${row.provider}`;
}

export async function saveConnection(env, { ownerEmail, provider, siteHost, accountLabel, meta, credentials }) {
  const now = new Date().toISOString();
  const existing = await env.WAITLIST_DB.prepare(
    `SELECT id FROM fix_connections WHERE owner_email = ? AND provider = ? AND site_host = ? LIMIT 1`
  )
    .bind(ownerEmail, provider, siteHost)
    .first();
  const id = existing?.id || crypto.randomUUID();
  const sealed = await sealJson(env, credentials, aad({ id, owner_email: ownerEmail, provider }));
  await env.WAITLIST_DB.prepare(
    `INSERT INTO fix_connections (id, owner_email, provider, site_host, account_label, meta_json, credentials_sealed, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(owner_email, provider, site_host) DO UPDATE SET
       account_label = excluded.account_label,
       meta_json = excluded.meta_json,
       credentials_sealed = excluded.credentials_sealed,
       updated_at = excluded.updated_at`
  )
    .bind(id, ownerEmail, provider, siteHost, accountLabel || "", JSON.stringify(meta || {}), sealed, now, now)
    .run();
  return id;
}

export async function listConnections(env, ownerEmail) {
  const rows = await env.WAITLIST_DB.prepare(
    `SELECT id, provider, site_host, account_label, meta_json, created_at, updated_at, last_used_at
     FROM fix_connections WHERE owner_email = ? ORDER BY updated_at DESC LIMIT 50`
  )
    .bind(ownerEmail)
    .all();
  return (rows.results || []).map(publicConnection);
}

export function publicConnection(row = {}) {
  const meta = parseJson(row.meta_json, {});
  return {
    id: row.id,
    provider: row.provider,
    siteHost: row.site_host,
    accountLabel: row.account_label || "",
    pluginInstalled: row.provider === "wordpress" ? Boolean(meta.pluginInstalled) : undefined,
    seoPlugin: meta.seoPlugin || undefined,
    createdAt: row.created_at,
    lastUsedAt: row.last_used_at || ""
  };
}

export async function loadConnection(env, ownerEmail, connectionId) {
  const row = await env.WAITLIST_DB.prepare(`SELECT * FROM fix_connections WHERE id = ? AND owner_email = ? LIMIT 1`)
    .bind(String(connectionId || ""), ownerEmail)
    .first();
  if (!row) return null;
  const credentials = await openJson(env, row.credentials_sealed, aad(row));
  return {
    id: row.id,
    provider: row.provider,
    siteHost: row.site_host,
    accountLabel: row.account_label || "",
    meta: parseJson(row.meta_json, {}),
    credentials
  };
}

export async function touchConnection(env, connectionId, meta = null) {
  const now = new Date().toISOString();
  if (meta) {
    await env.WAITLIST_DB.prepare(`UPDATE fix_connections SET last_used_at = ?, meta_json = ? WHERE id = ?`)
      .bind(now, JSON.stringify(meta), connectionId)
      .run();
  } else {
    await env.WAITLIST_DB.prepare(`UPDATE fix_connections SET last_used_at = ? WHERE id = ?`)
      .bind(now, connectionId)
      .run();
  }
}

export async function deleteConnectionRow(env, ownerEmail, connectionId) {
  const result = await env.WAITLIST_DB.prepare(`DELETE FROM fix_connections WHERE id = ? AND owner_email = ?`)
    .bind(connectionId, ownerEmail)
    .run();
  return Number(result?.meta?.changes || 0);
}
