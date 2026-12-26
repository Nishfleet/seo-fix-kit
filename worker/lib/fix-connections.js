import { createBigCommerceAdapter, createMagentoAdapter } from "../../shared/fix-apply/commerce.js";
import { createContentfulAdapter } from "../../shared/fix-apply/contentful.js";
import { createGhostAdapter } from "../../shared/fix-apply/ghost.js";
import {
  createDatoCmsAdapter,
  createDudaAdapter,
  createPayloadAdapter,
  createStoryblokAdapter,
  createStrapiAdapter
} from "../../shared/fix-apply/headless.js";
import { createHubSpotAdapter } from "../../shared/fix-apply/hubspot.js";
import { createSanityAdapter } from "../../shared/fix-apply/sanity.js";
import { createShopifyAdapter } from "../../shared/fix-apply/shopify.js";
import { recordWorkspaceEvent } from "./audit-log.js";
import { createWebflowAdapter } from "../../shared/fix-apply/webflow.js";
import { rateLimitedRequest } from "../../shared/fix-apply/rate-limit.js";
import { createWixAdapter } from "../../shared/fix-apply/wix.js";
import { WORDPRESS_RELEASE } from "../../shared/fix-apply/wordpress-release.js";
import {
  connectorOlderThan,
  createWordPressAdapter,
  deleteWordPressAppPassword,
  replaceWordPressAppPassword
} from "../../shared/fix-apply/wordpress.js";
import { fetchPublicUrl, resolvesToPrivateAddress, safeFetch } from "../../shared/url-safety.js";
import { openJson, sealJson, secretBoxConfigured } from "./secret-box.js";
import { SHOPIFY_HOST, shopifyEgressFetch } from "./shopify-egress.js";
import { parseJson } from "./text.js";

/** @typedef {import("../../shared/fix-apply/types").FixRequest} FixRequest */
/** @typedef {{ id: string, owner_email: string, provider: string, site_host: string, account_label: string | null, meta_json: string | null, credentials_sealed: string, created_at: string, updated_at: string, last_used_at: string | null }} FixConnectionRow A fix_connections row */
/** @typedef {Pick<FixConnectionRow, "id" | "owner_email" | "provider">} SealedRowKey The fields a connection's credentials are sealed to */
/** @typedef {{ id?: string, provider?: string, site_host?: string, account_label?: string | null, meta_json?: string | null, created_at?: string, last_used_at?: string | null }} PublicConnectionRow */
/** @typedef {{ ownerEmail: string, provider: string, siteHost: string, accountLabel?: string, meta?: unknown, credentials: unknown }} NewConnection */
/** @typedef {any} VendorToken An OAuth token response from Shopify, HubSpot or Wix (vendor JSON) */
/** @typedef {{ accessToken: string, refreshToken?: string, expiresAt?: number }} OAuthCredentials */
/** @typedef {{ followRedirects?: boolean }} SiteRequestOptions */

const REQUEST_TIMEOUT_MS = 20_000;
const VENDOR_HOSTS = new Set([
  "api.webflow.com",
  "webflow.com",
  "api.eu.webflow.com",
  "eu.webflow.com",
  "api.contentful.com",
  "api.hubapi.com",
  "www.wixapis.com",
  "api.bigcommerce.com",
  "mapi.storyblok.com",
  "api-us.storyblok.com",
  "api-ca.storyblok.com",
  "api-ap.storyblok.com",
  "api.duda.co",
  "site-api.datocms.com"
]);
const SANITY_HOST = /^[a-z0-9]{6,16}\.api\.sanity\.io$/;
const BIGCOMMERCE_STOREFRONT_HOST = /^store-[a-z0-9]{5,20}\.mybigcommerce\.com$/;

/** @param {Partial<Env>} env @param {string} region */
export function webflowClient(env, region) {
  const [id, secret] =
    region === "eu"
      ? [env.WEBFLOW_EU_CLIENT_ID, env.WEBFLOW_EU_CLIENT_SECRET]
      : [env.WEBFLOW_CLIENT_ID, env.WEBFLOW_CLIENT_SECRET];
  return id && secret ? { id, secret } : null;
}

/** @param {Partial<Env>} env */
export function providerAvailability(env) {
  const sealed = secretBoxConfigured(env);
  return {
    wordpress: sealed,
    shopify: sealed && Boolean(env.SHOPIFY_API_KEY && env.SHOPIFY_API_SECRET),
    webflow: sealed && Boolean(webflowClient(env, "us") || webflowClient(env, "eu")),
    webflowEu: sealed && Boolean(webflowClient(env, "eu")),
    ghost: sealed,
    contentful: sealed,
    sanity: sealed,
    hubspot: sealed && Boolean(env.HUBSPOT_CLIENT_ID && env.HUBSPOT_CLIENT_SECRET),
    wix: sealed && Boolean(env.WIX_APP_ID && env.WIX_APP_SECRET),
    bigcommerce: sealed,
    magento: sealed,
    strapi: sealed,
    storyblok: sealed,
    duda: sealed,
    payload: sealed,
    datocms: sealed
  };
}

/** @param {string} url @param {RequestInit} [init] @returns {Promise<Response>} */
export function vendorRequest(url, init = {}) {
  const host = new URL(url).hostname;
  if (SHOPIFY_HOST.test(host)) return shopifyEgressFetch(url, init);
  if (!VENDOR_HOSTS.has(host) && !SANITY_HOST.test(host) && !BIGCOMMERCE_STOREFRONT_HOST.test(host)) {
    return Promise.reject(new Error(`Refusing to call ${host}.`));
  }
  return safeFetch(url, { ...init, redirect: "manual", signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
}

/** @param {string} url @param {RequestInit} [init] @param {SiteRequestOptions} [options] */
export async function customerSiteRequest(url, init = {}, options = {}) {
  const { response } = await fetchPublicUrl(
    safeFetch,
    url,
    { ...init, signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) },
    {
      maxRedirects: options.followRedirects ? 3 : 0,
      privateAddressResolver: (host) => resolvesToPrivateAddress(host, safeFetch)
    }
  );
  if ([301, 302, 303, 307, 308].includes(response.status)) {
    throw new Error("The site answered with a redirect. Use the site's final address (for example with https or www).");
  }
  return response;
}

/** @param {string} url */
const sitePage = (url) => customerSiteRequest(url, { headers: { accept: "text/html" } }, { followRedirects: true });

/** @param {string} url */
export async function siteRedirectTarget(url) {
  const { redirectChain } = await fetchPublicUrl(
    safeFetch,
    url,
    {
      method: "GET",
      headers: { "user-agent": "SEOFixKitVerifier/1.0 (+https://seofixkit.com/bot)" },
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS)
    },
    { maxRedirects: 1, privateAddressResolver: (host) => resolvesToPrivateAddress(host, safeFetch) }
  );
  return redirectChain[0]?.to || "";
}

/** @param {unknown} provider @param {Partial<Env>} [env] @returns {import("../../shared/fix-apply/types").FixAdapter | null} */
export function adapterFor(provider, env = {}) {
  /** @type {{ waitMs?: number }} */
  const limits = {};
  /** @param {FixRequest} request */
  const paced = (request) => rateLimitedRequest(request, { limits });
  const adapter =
    /** @type {import("../../shared/fix-apply/types").FixAdapter | null} @description every provider's adapter keeps the engine's adapter contract; callers only use that contract */ (
      buildAdapter(provider, env, paced)
    );
  if (adapter) adapter.rateLimitWaitMs = () => limits.waitMs || 0;
  return adapter;
}

/** @param {unknown} provider @param {Partial<Env>} env @param {(request: FixRequest) => FixRequest} paced */
function buildAdapter(provider, env, paced) {
  if (provider === "wordpress") return createWordPressAdapter({ request: paced(customerSiteRequest) });
  if (provider === "shopify")
    return createShopifyAdapter({
      request: paced(vendorRequest),
      themeWrites: env?.SHOPIFY_THEME_WRITES === "true",
      translationWrites: env?.SHOPIFY_TRANSLATION_WRITES === "true"
    });
  if (provider === "webflow") return createWebflowAdapter({ request: paced(vendorRequest) });
  if (provider === "ghost") return createGhostAdapter({ request: paced(customerSiteRequest) });
  if (provider === "contentful") return createContentfulAdapter({ request: paced(vendorRequest) });
  if (provider === "sanity") return createSanityAdapter({ request: paced(vendorRequest), fetchPage: sitePage });
  if (provider === "hubspot") return createHubSpotAdapter({ request: paced(vendorRequest) });
  if (provider === "wix") return createWixAdapter({ request: paced(vendorRequest) });
  if (provider === "bigcommerce") return createBigCommerceAdapter({ request: vendorRequest });
  if (provider === "magento") return createMagentoAdapter({ request: paced(customerSiteRequest) });
  if (provider === "strapi") return createStrapiAdapter({ request: paced(customerSiteRequest), fetchPage: sitePage });
  if (provider === "storyblok") return createStoryblokAdapter({ request: paced(vendorRequest) });
  if (provider === "duda") return createDudaAdapter({ request: paced(vendorRequest) });
  if (provider === "payload") return createPayloadAdapter({ request: paced(customerSiteRequest), fetchPage: sitePage });
  if (provider === "datocms") return createDatoCmsAdapter({ request: paced(vendorRequest) });
  return null;
}

/** @param {{ id?: unknown, owner_email?: unknown, provider?: unknown }} row */
export const aad = (row) => `${row.id}:${row.owner_email}:${row.provider}`;

/** @param {Env} env @param {NewConnection} connection */
export async function saveConnection(env, { ownerEmail, provider, siteHost, accountLabel, meta, credentials }) {
  const now = new Date().toISOString();
  /** @type {{ id: string } | null} */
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

/** @param {Env} env @param {string} ownerEmail */
export async function listConnections(env, ownerEmail) {
  /** @type {D1Result<PublicConnectionRow>} */
  const rows = await env.WAITLIST_DB.prepare(
    `SELECT id, provider, site_host, account_label, meta_json, created_at, updated_at, last_used_at FROM
      fix_connections WHERE owner_email = ? ORDER BY updated_at DESC LIMIT 50`
  )
    .bind(ownerEmail)
    .all();
  return rows.results.map((row) => publicConnection(row));
}

/** @param {PublicConnectionRow} [row] */
export function publicConnection(row = {}) {
  const meta = parseJson(row.meta_json, {});
  return {
    id: row.id,
    provider: row.provider,
    siteHost: row.site_host,
    accountLabel: row.account_label || "",
    pluginInstalled: row.provider === "wordpress" ? Boolean(meta.pluginInstalled) : undefined,
    seoPlugin: meta.seoPlugin || undefined,
    ...(row.provider === "wordpress" && meta.pluginInstalled && typeof meta.pluginVersion === "string"
      ? {
          pluginVersion: meta.pluginVersion,
          pluginUpdate: connectorOlderThan(meta.pluginVersion, WORDPRESS_RELEASE.version)
            ? WORDPRESS_RELEASE.version
            : ""
        }
      : {}),
    createdAt: row.created_at,
    lastUsedAt: row.last_used_at || ""
  };
}

const SHOPIFY_REFRESH_EARLY_MS = 5 * 60_000;

/** @param {VendorToken} token @param {number} [now] */
export function shopifyTokenCredentials(token, now = Date.now()) {
  /** @type {OAuthCredentials} */
  const credentials = { accessToken: String(token.access_token || "") };
  if (token.refresh_token) {
    credentials.refreshToken = String(token.refresh_token);
    credentials.expiresAt = now + Number(token.expires_in || 0) * 1000;
  }
  return credentials;
}

/** @param {Env} env @param {string} shop @param {Record<string, unknown>} fields @returns {Promise<VendorToken>} */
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

/** @param {Env} env @param {string} shop @param {string} code */
export function exchangeShopifyCode(env, shop, code) {
  return shopifyTokenRequest(env, shop, { code, expiring: 1 });
}

/** @param {Env} env @param {FixConnectionRow} row @param {OAuthCredentials} credentials @param {number} [now] */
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
  return storeCredentials(env, row, shopifyTokenCredentials(token, now), now);
}

/** @type {Record<string, string>} */
export const OAUTH_TOKEN_URLS = {
  hubspot: "https://api.hubapi.com/oauth/v1/token",
  wix: "https://www.wixapis.com/oauth/access"
};

/** @param {VendorToken} token @param {number} [now] */
export function oauthTokenCredentials(token, now = Date.now()) {
  return {
    accessToken: String(token.access_token || ""),
    refreshToken: String(token.refresh_token || ""),
    expiresAt: now + Number(token.expires_in || 300) * 1000
  };
}

/** @param {Env} env @param {string} provider @param {Record<string, string | null>} fields @returns {Promise<VendorToken>} */
export async function oauthTokenRequest(env, provider, fields) {
  const clientId = provider === "hubspot" ? env.HUBSPOT_CLIENT_ID : env.WIX_APP_ID;
  const clientSecret = provider === "hubspot" ? env.HUBSPOT_CLIENT_SECRET : env.WIX_APP_SECRET;
  const response = await vendorRequest(OAUTH_TOKEN_URLS[provider], {
    method: "POST",
    headers:
      provider === "hubspot"
        ? { "content-type": "application/x-www-form-urlencoded", accept: "application/json" }
        : { "content-type": "application/json", accept: "application/json" },
    body:
      provider === "hubspot"
        ? new URLSearchParams(
            /** @type {Record<string, string>} URLSearchParams stringifies each value */ ({
              client_id: clientId,
              client_secret: clientSecret,
              ...fields
            })
          ).toString()
        : JSON.stringify({ client_id: clientId, client_secret: clientSecret, ...fields })
  });
  const token = await response.json().catch(() => null);
  if (!response.ok || !token?.access_token) {
    throw new Error(
      `${provider === "hubspot" ? "HubSpot" : "Wix"} could not renew access (HTTP ${response.status}). Connect again.`
    );
  }
  return token;
}

/** @param {Env} env @param {FixConnectionRow} row @param {OAuthCredentials} credentials @param {number} [now] */
async function freshOAuthCredentials(env, row, credentials, now = Date.now()) {
  if (!credentials.refreshToken || Number(credentials.expiresAt || 0) - now > 60_000) return credentials;
  const token = await oauthTokenRequest(env, row.provider, {
    grant_type: "refresh_token",
    refresh_token: credentials.refreshToken
  });
  return storeCredentials(
    env,
    row,
    { ...oauthTokenCredentials(token, now), refreshToken: token.refresh_token || credentials.refreshToken },
    now
  );
}

/** @param {Env} env @param {{ id: string, credentials_sealed: string, owner_email: string, provider: string }} row @param {object} next @param {number} now @param {Record<string, string>} [metaSet] @returns {Promise<string | null>} */
async function swapCredentials(env, row, next, now, metaSet = {}) {
  const sealed = await sealJson(env, next, aad(row));
  const entries = Object.entries(metaSet);
  const metaSql = entries.length
    ? `, meta_json = json_set(COALESCE(meta_json, '{}'), ${entries.map(() => "?, ?").join(", ")})`
    : "";
  const swapped = await env.WAITLIST_DB.prepare(
    `UPDATE fix_connections SET credentials_sealed = ?, updated_at = ?${metaSql} WHERE id = ? AND credentials_sealed = ?`
  )
    .bind(
      sealed,
      new Date(now).toISOString(),
      ...entries.flatMap(([key, value]) => [`$.${key}`, value]),
      row.id,
      row.credentials_sealed
    )
    .run();
  return Number(swapped?.meta?.changes || 0) === 1 ? sealed : null;
}

/** @param {Env} env @param {SealedRowKey} row @param {object} fallback */
async function latestCredentials(env, row, fallback) {
  /** @type {{ credentials_sealed: string } | null} */
  const latest = await env.WAITLIST_DB.prepare(`SELECT credentials_sealed FROM fix_connections WHERE id = ? LIMIT 1`)
    .bind(row.id)
    .first();
  return latest ? openJson(env, latest.credentials_sealed, aad(row)) : fallback;
}

/** @template {object} T @param {Env} env @param {{ id: string, credentials_sealed: string, owner_email: string, provider: string }} row @param {T} next @param {number} now */
async function storeCredentials(env, row, next, now) {
  if (await swapCredentials(env, row, next, now)) return next;
  return latestCredentials(env, row, next);
}

export const WORDPRESS_PASSWORD_RETRY_MS = 24 * 60 * 60_000;

/** @param {Env} env @param {{ id: string, owner_email: string, provider: string, meta_json: string | null, credentials_sealed: string }} row @param {{ userLogin: string, appPassword: string, uuid?: string, revokeUuid?: string }} credentials @param {number} now */
async function freshWordPressCredentials(env, row, credentials, now) {
  if (credentials.uuid && !credentials.revokeUuid) return credentials;
  const meta = parseJson(row.meta_json, {});
  if (now - Date.parse(meta.passwordReplaceTriedAt || "") < WORDPRESS_PASSWORD_RETRY_MS) return credentials;
  const site = { meta, credentials };
  let current = row;
  let next = credentials;
  try {
    if (!next.uuid) {
      const replaced = await replaceWordPressAppPassword(customerSiteRequest, site, new Date(now));
      next = { ...replaced.credentials, revokeUuid: replaced.previousUuid };
      const sealed = await swapCredentials(env, row, next, now, { passwordReplacedAt: new Date(now).toISOString() });
      if (!sealed) {
        await deleteWordPressAppPassword(
          customerSiteRequest,
          { meta, credentials: replaced.credentials },
          replaced.credentials.uuid
        ).catch(() => {});
        return latestCredentials(env, row, credentials);
      }
      current = { ...row, credentials_sealed: sealed };
    }
    await deleteWordPressAppPassword(customerSiteRequest, { meta, credentials: next }, String(next.revokeUuid));
    const done = { userLogin: next.userLogin, appPassword: next.appPassword, uuid: next.uuid };
    return (await swapCredentials(env, current, done, now)) ? done : latestCredentials(env, current, next);
  } catch {
    await env.WAITLIST_DB.prepare(
      `UPDATE fix_connections SET meta_json = json_set(COALESCE(meta_json, '{}'), '$.passwordReplaceTriedAt', ?) WHERE id = ?`
    )
      .bind(new Date(now).toISOString(), row.id)
      .run();
    return latestCredentials(env, current, next);
  }
}

/** @param {Env} env @param {string} ownerEmail @param {unknown} connectionId @param {number} [now] */
export async function loadConnection(env, ownerEmail, connectionId, now = Date.now()) {
  /** @type {FixConnectionRow | null} */
  const row = await env.WAITLIST_DB.prepare(`SELECT * FROM fix_connections WHERE id = ? AND owner_email = ? LIMIT 1`)
    .bind(String(connectionId || ""), ownerEmail)
    .first();
  if (!row) return null;
  const opened = await openJson(env, row.credentials_sealed, aad(row));
  const credentials =
    row.provider === "shopify"
      ? await freshShopifyCredentials(env, row, opened, now)
      : OAUTH_TOKEN_URLS[row.provider]
        ? await freshOAuthCredentials(env, row, opened, now)
        : row.provider === "wordpress"
          ? await freshWordPressCredentials(env, row, opened, now)
          : opened;
  return {
    id: row.id,
    provider: row.provider,
    siteHost: row.site_host,
    accountLabel: row.account_label || "",
    meta: parseJson(row.meta_json, {}),
    credentials
  };
}

/** @param {Env} env @param {unknown} connectionId @param {unknown} [meta] */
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

/** @param {Env} env @param {string} ownerEmail @param {unknown} connectionId */
export async function deleteConnectionRow(env, ownerEmail, connectionId) {
  const result = await env.WAITLIST_DB.prepare(`DELETE FROM fix_connections WHERE id = ? AND owner_email = ?`)
    .bind(connectionId, ownerEmail)
    .run();
  return result.meta.changes;
}
