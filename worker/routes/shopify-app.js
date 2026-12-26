import { comparableHost } from "../../shared/fix-apply/ops.js";
import {
  SHOPIFY_SCOPES,
  normalizeShopDomain,
  shopifyOAuthHmacMessage,
  shopifyShopInfo
} from "../../shared/fix-apply/shopify.js";
import { checkHandoffHref } from "../../shared/public-check/check-handoff.js";
import { createBetaSession } from "../lib/auth.js";
import {
  exchangeShopifyCode,
  providerAvailability,
  saveConnection,
  shopifyTokenCredentials,
  vendorRequest
} from "../lib/fix-connections.js";
import { cookieValue, secureHeaders } from "../lib/http.js";
import { hmacSha256Hex, signState, timingSafeEqualText, verifyState } from "../lib/secret-box.js";
import { escapeHtml } from "../../shared/html.js";
import { plainPageHtml } from "../lib/plain-page.js";
import { normalizeEmail } from "../lib/text.js";

const STATE_COOKIE = "sfk_shopify_install";
const CALLBACK_PATH = "/api/shopify/callback";
const MAX_LAUNCH_AGE_SECONDS = 24 * 60 * 60;
const APP_SOURCE = "shopify-app";

const clearState = `${STATE_COOKIE}=; Path=${CALLBACK_PATH}; Max-Age=0; HttpOnly; Secure; SameSite=Lax`;

/** @param {string} title @param {string} body @param {{ status?: number, cookies?: string[], refresh?: string }} [options] */
function page(title, body, { status = 200, cookies = [], refresh = "" } = {}) {
  const headers = secureHeaders({ "content-type": "text/html; charset=utf-8", "cache-control": "no-store" });
  headers.set("referrer-policy", "no-referrer");
  for (const cookie of cookies) headers.append("set-cookie", cookie);
  const head = refresh ? `<meta http-equiv="refresh" content="1; url=${escapeHtml(refresh)}">` : "";
  return new Response(plainPageHtml({ title, body: `<h1>${escapeHtml(title)}</h1>${body}`, head }), {
    status,
    headers
  });
}

/** @param {string} message @param {number} [status] */
const failure = (message, status = 400) =>
  page(
    "Shopify install didn't finish",
    `<p>${escapeHtml(message)}</p><p class="small">Open SEO Fix Kit again from Apps in your Shopify admin to try again.</p><div class="row"><a class="button secondary" href="mailto:support@seofixkit.com?subject=Shopify%20install">Contact support</a><a class="button primary" href="https://admin.shopify.com/" target="_top">Back to Shopify admin</a></div>`,
    {
      status,
      cookies: [clearState]
    }
  );

/** @param {Env} env @param {URL} url */
async function validShopifyQuery(env, url) {
  const shop = normalizeShopDomain(url.searchParams.get("shop") || "");
  const hmac = url.searchParams.get("hmac") || "";
  if (!shop || !hmac) return "";
  const expected = await hmacSha256Hex(env.SHOPIFY_API_SECRET, shopifyOAuthHmacMessage(url.search));
  return timingSafeEqualText(expected, hmac) ? shop : "";
}

/** @param {Request} request @param {Env} env */
export async function launchShopifyApp(request, env) {
  const url = new URL(request.url);
  if (!url.searchParams.get("shop")) return Response.redirect(`${url.origin}/shopify-seo-audit`, 302);
  if (!providerAvailability(env).shopify) return failure("The Shopify app isn't available right now.", 503);
  const shop = await validShopifyQuery(env, url);
  if (!shop) return failure("This link did not come from Shopify.");
  const timestamp = Number(url.searchParams.get("timestamp") || 0);
  if (!timestamp || Math.abs(Date.now() / 1000 - timestamp) > MAX_LAUNCH_AGE_SECONDS) {
    return failure("This link from Shopify has expired.");
  }
  const nonce = crypto.randomUUID();
  const state = await signState(env, { p: APP_SOURCE, shop, n: nonce });
  const authorize = new URL(`https://${shop}/admin/oauth/authorize`);
  authorize.searchParams.set(
    "client_id",
    /** @type {string} providerAvailability above requires SHOPIFY_API_KEY */ (env.SHOPIFY_API_KEY)
  );
  authorize.searchParams.set("scope", SHOPIFY_SCOPES.join(","));
  authorize.searchParams.set("redirect_uri", `${url.origin}${CALLBACK_PATH}`);
  authorize.searchParams.set("state", state);
  const headers = secureHeaders({ location: authorize.href, "cache-control": "no-store" });
  headers.set("referrer-policy", "no-referrer");
  headers.append(
    "set-cookie",
    `${STATE_COOKIE}=${nonce}; Path=${CALLBACK_PATH}; Max-Age=900; HttpOnly; Secure; SameSite=Lax`
  );
  return new Response(null, { status: 302, headers });
}

/** @param {Env} env @param {string} ownerEmail @param {string} shop */
async function accountStatus(env, ownerEmail, shop) {
  /** @type {{ ours: number, used: number } | null} */
  const row = await env.WAITLIST_DB.prepare(
    `SELECT EXISTS (SELECT 1 FROM waitlist_leads WHERE email = ?1 AND source = ?2 AND utm_content = ?3) AS ours,
      EXISTS (SELECT 1 FROM waitlist_leads WHERE email = ?1) OR EXISTS (SELECT 1 FROM beta_sessions WHERE owner_email =
      ?1) OR EXISTS (SELECT 1 FROM audit_jobs WHERE owner_email = ?1) OR EXISTS (SELECT 1 FROM fix_requests WHERE
      owner_email = ?1) OR EXISTS (SELECT 1 FROM offer_entitlements WHERE owner_email = ?1) AS used`
  )
    .bind(ownerEmail, APP_SOURCE, shop)
    .first();
  if (row?.ours) return "this-shop";
  return row?.used ? "existing" : "new";
}

/** @param {Env} env @param {string} shop @returns {Promise<string>} */
async function previousInstallOwner(env, shop) {
  /** @type {{ email: string } | null} */
  const row = await env.WAITLIST_DB.prepare(
    `SELECT email FROM waitlist_leads WHERE source = ? AND utm_content = ? ORDER BY updated_at DESC LIMIT 1`
  )
    .bind(APP_SOURCE, shop)
    .first();
  return row?.email || "";
}

/** @param {Env} env @param {string} ownerEmail @param {string} shop @param {string} now */
async function recordInstall(env, ownerEmail, shop, now) {
  await env.WAITLIST_DB.prepare(
    `INSERT INTO waitlist_leads (email, source, utm_source, utm_medium, utm_campaign, utm_term, utm_content,
      landing_path, submit_ms, referrer, user_agent, country, created_at, updated_at) VALUES (?, ?, 'shopify', 'app',
      '', '', ?, '/shopify', 0, '', '', '', ?, ?) ON CONFLICT(email) DO UPDATE SET updated_at = excluded.updated_at`
  )
    .bind(ownerEmail, APP_SOURCE, shop, now, now)
    .run();
}

/** @param {Request} request @param {Env} env */
export async function finishShopifyInstall(request, env) {
  const url = new URL(request.url);
  if (!providerAvailability(env).shopify) return failure("The Shopify app isn't available right now.", 503);
  const state = await verifyState(env, url.searchParams.get("state") || "");
  if (!state || state.p !== APP_SOURCE) return failure("This install link expired.");
  if (!timingSafeEqualText(cookieValue(request, STATE_COOKIE), state.n || "")) {
    return failure("Finish installing in the same browser you started in.", 403);
  }
  const shop = await validShopifyQuery(env, url);
  if (!shop || shop !== state.shop) return failure("Shopify's reply failed its signature check.");

  let credentials;
  let info;
  let scope;
  try {
    const token = await exchangeShopifyCode(env, shop, url.searchParams.get("code") || "");
    scope = String(token.scope || "");
    credentials = shopifyTokenCredentials(token);
    info = await shopifyShopInfo(vendorRequest, { meta: { shop }, credentials });
  } catch {
    return failure("Shopify accepted the install, but the store could not be read.", 502);
  }

  const now = new Date().toISOString();
  const ownerEmail = normalizeEmail((await previousInstallOwner(env, shop)) || info.email);
  if (!ownerEmail) return failure("Your store has no owner email address, so we can't open an account for it.");
  const siteHost = comparableHost(info.primaryHost || shop);
  const granted = scope.split(",");
  await saveConnection(env, {
    ownerEmail,
    provider: "shopify",
    siteHost,
    accountLabel: info.name || shop,
    meta: {
      shop,
      installedFromShopify: true,
      missingScopes: SHOPIFY_SCOPES.filter(
        (need) => !granted.includes(need) && !granted.includes(need.replace("read_", "write_"))
      )
    },
    credentials
  });

  const auditHref = checkHandoffHref(`https://${siteHost}/`);
  const account = await accountStatus(env, ownerEmail, shop);
  if (account === "existing") {
    const signIn = `/beta?email=${encodeURIComponent(ownerEmail)}&url=${encodeURIComponent(`https://${siteHost}/`)}`;
    return page(
      `${info.name || shop} is connected`,
      `<p><strong>${escapeHtml(ownerEmail)}</strong> already has an SEO Fix Kit account. Sign in with an email link and your store's audit starts straight away.</p><div class="row"><a class="button primary" href="${escapeHtml(signIn)}">Sign in to SEO Fix Kit</a></div>`,
      { cookies: [clearState] }
    );
  }

  if (account === "new") await recordInstall(env, ownerEmail, shop, now);
  const session = await createBetaSession(request, env, {
    ownerEmail,
    inviteId: null,
    accessMode: "self-serve",
    signInMethod: "shopify",
    source: APP_SOURCE,
    landingPath: "/shopify",
    metadata: { shop }
  });
  return page(
    "Opening your store's audit",
    `<p><span class="spinner" aria-hidden="true"></span>Your store is connected. Taking you to its audit now.</p><div class="row"><a class="button secondary" href="${escapeHtml(auditHref)}">Open your audit</a></div>`,
    { cookies: [clearState, session.cookie], refresh: auditHref }
  );
}
