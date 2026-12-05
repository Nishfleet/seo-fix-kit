import { createShopifyAdapter } from "../../shared/fix-apply/shopify.js";
import { recordWorkspaceEvent } from "./audit-log.js";
import { createWebflowAdapter } from "../../shared/fix-apply/webflow.js";
import { createWordPressAdapter } from "../../shared/fix-apply/wordpress.js";
import { fetchPublicUrl, resolvesToPrivateAddress } from "../../shared/url-safety.js";
import { openJson, sealJson, secretBoxConfigured } from "./secret-box.js";
import { parseJson } from "./text.js";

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

const aad = (row) => `${row.id}:${row.owner_email}:${row.provider}`;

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
    `INSERT INTO fix_connections (id, owner_email, provider, site_host, account_label, meta_json, credentials_sealed,
      created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(owner_email, provider, site_host) DO
      UPDATE SET account_label = excluded.account_label, meta_json = excluded.meta_json, credentials_sealed =
      excluded.credentials_sealed, updated_at = excluded.updated_at`
  )
    .bind(id, ownerEmail, provider, siteHost, accountLabel || "", JSON.stringify(meta || {}), sealed, now, now)
    .run();
  await recordWorkspaceEvent(env, null, { ownerEmail, action: "cms.connected", target: `${provider}: ${siteHost}` });
  return id;
}

export async function listConnections(env, ownerEmail) {
  const rows = await env.WAITLIST_DB.prepare(
    `SELECT id, provider, site_host, account_label, meta_json, created_at, updated_at, last_used_at FROM
      fix_connections WHERE owner_email = ? ORDER BY updated_at DESC LIMIT 50`
  )
    .bind(ownerEmail)
    .all();
  return rows.results.map(publicConnection);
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

const SHOPIFY_REFRESH_EARLY_MS = 5 * 60_000;

export function shopifyTokenCredentials(token, now = Date.now()) {
  const credentials = { accessToken: String(token.access_token || "") };
  if (token.refresh_token) {
    credentials.refreshToken = String(token.refresh_token);
    credentials.expiresAt = now + Number(token.expires_in || 0) * 1000;
  }
  return credentials;
}

async function shopifyTokenRequest(env, shop, fields) {
  const response = await vendorRequest(`https://${shop}/admin/oauth/access_token`, {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json" },
    body: JSON.stringify({ client_id: env.SHOPIFY_API_KEY, client_secret: env.SHOPIFY_API_SECRET, ...fields })
  });
  const token = await response.json().catch(() => null);
  if (!response.ok || !token?.access_token) {
    throw new Error(
      response.status === 401
        ? "Shopify no longer accepts this connection. Open the app from your Shopify admin, or connect again."
        : `Shopify could not renew access (HTTP ${response.status}).`
    );
  }
  return token;
}

export function exchangeShopifyCode(env, shop, code) {
  return shopifyTokenRequest(env, shop, { code, expiring: 1 });
}

async function freshShopifyCredentials(env, row, credentials, now = Date.now()) {
  const shop = parseJson(row.meta_json, {}).shop;
  if (!shop) return credentials;
  let token;
  if (!credentials.refreshToken) {
    token = await shopifyTokenRequest(env, shop, {
      grant_type: "urn:ietf:params:oauth:grant-type:token-exchange",
      subject_token: credentials.accessToken,
      subject_token_type: "urn:shopify:params:oauth:token-type:offline-access-token",
      requested_token_type: "urn:shopify:params:oauth:token-type:offline-access-token",
      expiring: 1
    });
  } else if (Number(credentials.expiresAt || 0) - now < SHOPIFY_REFRESH_EARLY_MS) {
    token = await shopifyTokenRequest(env, shop, {
      grant_type: "refresh_token",
      refresh_token: credentials.refreshToken
    });
  } else return credentials;
  const next = shopifyTokenCredentials(token, now);
  const sealed = await sealJson(env, next, aad(row));
  const swapped = await env.WAITLIST_DB.prepare(
    `UPDATE fix_connections SET credentials_sealed = ?, updated_at = ? WHERE id = ? AND credentials_sealed = ?`
  )
    .bind(sealed, new Date(now).toISOString(), row.id, row.credentials_sealed)
    .run();
  if (Number(swapped?.meta?.changes || 0) === 1) return next;
  const latest = await env.WAITLIST_DB.prepare(`SELECT credentials_sealed FROM fix_connections WHERE id = ? LIMIT 1`)
    .bind(row.id)
    .first();
  return latest ? openJson(env, latest.credentials_sealed, aad(row)) : next;
}

export async function loadConnection(env, ownerEmail, connectionId, now = Date.now()) {
  const row = await env.WAITLIST_DB.prepare(`SELECT * FROM fix_connections WHERE id = ? AND owner_email = ? LIMIT 1`)
    .bind(String(connectionId || ""), ownerEmail)
    .first();
  if (!row) return null;
  const opened = await openJson(env, row.credentials_sealed, aad(row));
  const credentials = row.provider === "shopify" ? await freshShopifyCredentials(env, row, opened, now) : opened;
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
  return result.meta.changes;
}
