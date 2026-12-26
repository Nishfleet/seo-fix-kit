import { comparableHost } from "../../../shared/fix-apply/ops.js";
import {
  SHOPIFY_SCOPES,
  normalizeShopDomain,
  shopifyOAuthHmacMessage,
  shopifyShopInfo
} from "../../../shared/fix-apply/shopify.js";
import { WEBFLOW_HOSTS, WEBFLOW_SCOPES, webflowJson, webflowSiteHosts } from "../../../shared/fix-apply/webflow.js";
import {
  WORDPRESS_APP_ID,
  restRootFromLinkHeader,
  deleteWordPressAppPassword,
  replaceWordPressAppPassword,
  wordpressCurrentUser,
  wordpressPasswordInUse,
  wordpressSiteInfo
} from "../../../shared/fix-apply/wordpress.js";
import { publicUrlStatus } from "../../../shared/url-safety.js";
import {
  customerSiteRequest,
  exchangeShopifyCode,
  providerAvailability,
  webflowClient,
  saveConnection,
  shopifyTokenCredentials,
  vendorRequest
} from "../../lib/fix-connections.js";
import { cookieValue, json, jsonNoStore } from "../../lib/http.js";
import { hmacSha256Hex, signState, timingSafeEqualText, verifyState } from "../../lib/secret-box.js";
import { body, parseJsonBody, text } from "../../lib/validation.js";
import { PROVIDER_LABELS, appOrigin, STATE_COOKIE, redirectTo, reportPath, unlockedReportContext } from "./common.js";

const StartBody = body({ reportId: text(120), siteUrl: text(500), shop: text(200), region: text(10) });

/** @typedef {import("./common.js").FixContext & { body: { reportId: string, siteUrl: string, shop: string, region: string } }} StartContext */
/** @typedef {{ o: string, p: string, r: string, h: string, n?: string, root?: string, shop?: string, w?: string }} ConnectState
 * The signed state a connection starts with; root is WordPress, shop is Shopify and w is Webflow */

/** @param {Env} env
 * @param {Record<string, unknown>} payload
 * @param {(state: string) => string} authorizeUrl
 * @param {Record<string, unknown>} [extra] */
export async function connectStart(env, payload, authorizeUrl, extra = {}) {
  const nonce = crypto.randomUUID();
  const state = await signState(env, { ...payload, n: nonce });
  const response = jsonNoStore({ ok: true, authorizeUrl: authorizeUrl(state), ...extra });
  response.headers.append(
    "set-cookie",
    `${STATE_COOKIE}=${nonce}; Path=/api/fix-connections; Max-Age=900; HttpOnly; Secure; SameSite=Lax`
  );
  return response;
}

/** @param {Request} request
 * @param {Env} env
 * @param {keyof typeof PROVIDER_LABELS} provider
 * @returns {Promise<import("./common.js").FixRefusal | StartContext>} */
async function startContext(request, env, provider) {
  if (!providerAvailability(env)[provider]) {
    return {
      response: jsonNoStore({ error: `${PROVIDER_LABELS[provider]} connections are not switched on yet.` }, 503)
    };
  }
  const parsed = await parseJsonBody(request, StartBody);
  if (parsed.error) return { response: jsonNoStore(parsed.error, 400) };
  const context = await unlockedReportContext(request, env, parsed.data.reportId);
  if (context.response) return context;
  return { ...context, body: parsed.data };
}

/** @param {Request} request @param {Env} env */
export async function startWordPressConnection(request, env) {
  const context = await startContext(request, env, "wordpress");
  if (context.response) return context.response;
  const siteStatus = publicUrlStatus(context.body.siteUrl || context.report.url || "");
  if (!siteStatus.ok) return jsonNoStore({ error: "Enter your WordPress site address." }, 400);
  const siteUrl = new URL(siteStatus.url);
  if (siteUrl.protocol !== "https:") {
    return jsonNoStore({ error: "WordPress only allows app connections over https. Use your https address." }, 400);
  }
  if (comparableHost(siteUrl.href) !== context.siteHost) {
    return jsonNoStore(
      { error: `This report is for ${context.siteHost}. Connect the WordPress site at that address.` },
      400
    );
  }
  let restRoot;
  let info;
  try {
    const home = await customerSiteRequest(siteUrl.origin + "/", { method: "HEAD" }, { followRedirects: true });
    restRoot = restRootFromLinkHeader(home.headers.get("link") || "", siteUrl.origin);
    if (comparableHost(restRoot) !== context.siteHost || !restRoot.startsWith("https://")) {
      restRoot = new URL("/wp-json/", siteUrl.origin).href;
    }
    info = await wordpressSiteInfo((url, init) => customerSiteRequest(url, init, { followRedirects: true }), restRoot);
  } catch {
    return jsonNoStore(
      { error: "We could not find the WordPress REST API on this site. Is it a WordPress site with the REST API on?" },
      400
    );
  }
  if (!info.authorizeUrl || comparableHost(info.authorizeUrl) !== context.siteHost) {
    return jsonNoStore(
      {
        error:
          "Application Passwords are turned off on this WordPress site (often by a security plugin). Turn them on, then try again.",
        code: "WP_APP_PASSWORDS_OFF"
      },
      400
    );
  }
  return connectStart(
    env,
    { o: context.access.ownerEmail, p: "wordpress", r: context.reportId, h: context.siteHost, root: restRoot },
    (state) => {
      const callback = `${appOrigin(request)}/api/fix-connections/wordpress/callback?state=${encodeURIComponent(state)}`;
      const authorize = new URL(info.authorizeUrl);
      authorize.searchParams.set("app_name", "SEO Fix Kit");
      authorize.searchParams.set("app_id", WORDPRESS_APP_ID);
      authorize.searchParams.set("success_url", callback);
      authorize.searchParams.set("reject_url", `${callback}&rejected=1`);
      return authorize.href;
    },
    { pluginInstalled: info.pluginInstalled }
  );
}

/** @param {Request} request
 * @param {Env} env
 * @param {string} provider
 * @returns {Promise<{ response: Response, url?: undefined, state?: undefined } |
 *   { response?: undefined, url: URL, state: ConnectState }>} */
export async function callbackState(request, env, provider) {
  const url = new URL(request.url);
  const state = await verifyState(env, url.searchParams.get("state") || "");
  if (!state || state.p !== provider)
    return { response: json({ error: "This connection link expired. Start again." }, 400) };
  if (!timingSafeEqualText(cookieValue(request, STATE_COOKIE), state.n || "")) {
    return { response: json({ error: "Finish connecting in the same browser you started in." }, 403) };
  }
  return { url, state };
}

/** @param {Request} request @param {Env} env */
export async function finishWordPressConnection(request, env) {
  const context = await callbackState(request, env, "wordpress");
  if (context.response) return context.response;
  const { url, state } = context;
  if (url.searchParams.get("rejected") || url.searchParams.get("success") === "false") {
    return redirectTo(reportPath(state.r, { cms_error: "WordPress access was not approved." }));
  }
  const siteUrl = url.searchParams.get("site_url") || "";
  const userLogin = url.searchParams.get("user_login") || "";
  const appPassword = url.searchParams.get("password") || "";
  if (!userLogin || !appPassword || comparableHost(siteUrl) !== state.h) {
    return redirectTo(reportPath(state.r, { cms_error: "WordPress did not send back a usable login." }));
  }
  const restRoot = /** @type {string} every WordPress state carries its REST root */ (state.root);
  const received = { id: "pending", meta: { restRoot }, credentials: { userLogin, appPassword } };
  let user;
  let info;
  try {
    user = await wordpressCurrentUser(customerSiteRequest, received);
    info = await wordpressSiteInfo(customerSiteRequest, restRoot);
  } catch {
    return redirectTo(reportPath(state.r, { cms_error: "WordPress rejected the new app password." }));
  }
  const caps = user?.capabilities || {};
  if (!caps.edit_pages && !caps.edit_others_posts) {
    await discardWordPressPassword(received);
    return redirectTo(
      reportPath(state.r, {
        cms_error: "Connect a WordPress Editor or Administrator. That user cannot edit every page on the site."
      })
    );
  }
  let replaced = null;
  try {
    replaced = await replaceWordPressAppPassword(customerSiteRequest, received);
    await deleteWordPressAppPassword(
      customerSiteRequest,
      { ...received, credentials: replaced.credentials },
      replaced.previousUuid
    );
    await saveConnection(env, {
      ownerEmail: state.o,
      provider: "wordpress",
      siteHost: state.h,
      accountLabel: `${info.name || state.h} (${userLogin})`,
      meta: {
        restRoot: state.root,
        pluginInstalled: info.pluginInstalled,
        passwordReplacedAt: new Date().toISOString()
      },
      credentials: replaced.credentials
    });
  } catch {
    if (replaced)
      await deleteWordPressAppPassword(customerSiteRequest, received, replaced.credentials.uuid).catch(() => {});
    const left = !(await discardWordPressPassword(received));
    return redirectTo(
      reportPath(state.r, {
        cms_error: `WordPress would not let us set up the connection's own app password, so nothing was saved.${
          left
            ? " Remove the “SEO Fix Kit” app password under Users → Profile in WordPress, then connect again."
            : " Connect again, and if it fails twice, check that a security plugin is not blocking app passwords."
        }`
      })
    );
  }
  return redirectTo(reportPath(state.r, { cms: "wordpress" }));
}

/** @param {{ meta: { restRoot: string }, credentials: { userLogin: string, appPassword: string } }} connection */
async function discardWordPressPassword(connection) {
  try {
    await deleteWordPressAppPassword(
      customerSiteRequest,
      connection,
      await wordpressPasswordInUse(customerSiteRequest, connection)
    );
    return true;
  } catch {
    return false;
  }
}

/** @param {Request} request @param {Env} env */
export async function startShopifyConnection(request, env) {
  const context = await startContext(request, env, "shopify");
  if (context.response) return context.response;
  const shop = normalizeShopDomain(context.body.shop || "");
  if (!shop) return jsonNoStore({ error: "Enter your store's .myshopify.com address." }, 400);
  return connectStart(
    env,
    { o: context.access.ownerEmail, p: "shopify", r: context.reportId, h: context.siteHost, shop },
    (state) => {
      const authorize = new URL(`https://${shop}/admin/oauth/authorize`);
      authorize.searchParams.set(
        "client_id",
        /** @type {string} Shopify is only offered when the key is set */ (env.SHOPIFY_API_KEY)
      );
      authorize.searchParams.set("scope", SHOPIFY_SCOPES.join(","));
      authorize.searchParams.set("redirect_uri", `${appOrigin(request)}/api/fix-connections/shopify/callback`);
      authorize.searchParams.set("state", state);
      return authorize.href;
    }
  );
}

/** @param {Request} request @param {Env} env */
export async function finishShopifyConnection(request, env) {
  const context = await callbackState(request, env, "shopify");
  if (context.response) return context.response;
  const { url, state } = context;
  const shop = normalizeShopDomain(url.searchParams.get("shop") || "");
  const expected = await hmacSha256Hex(env.SHOPIFY_API_SECRET, shopifyOAuthHmacMessage(url.search));
  if (!shop || shop !== state.shop || !timingSafeEqualText(expected, url.searchParams.get("hmac") || "")) {
    return json({ error: "Shopify's reply failed its signature check." }, 400);
  }
  let token;
  try {
    token = await exchangeShopifyCode(env, shop, url.searchParams.get("code") || "");
  } catch {
    return redirectTo(reportPath(state.r, { cms_error: "Shopify did not issue an access token." }));
  }
  const granted = String(token.scope || "").split(",");
  const missing = SHOPIFY_SCOPES.filter(
    (scope) => !granted.includes(scope) && !granted.includes(scope.replace("read_", "write_"))
  );
  const credentials = shopifyTokenCredentials(token);
  const connection = { meta: { shop }, credentials };
  let info;
  try {
    info = await shopifyShopInfo(vendorRequest, connection);
  } catch {
    return redirectTo(
      reportPath(state.r, { cms_error: "Shopify accepted the connection but the store could not be read." })
    );
  }
  if (comparableHost(info.primaryHost) !== state.h && comparableHost(shop) !== state.h) {
    return redirectTo(
      reportPath(state.r, {
        cms_error: `That store's domain is ${info.primaryHost}, but this report is for ${state.h}.`
      })
    );
  }
  await saveConnection(env, {
    ownerEmail: state.o,
    provider: "shopify",
    siteHost: state.h,
    accountLabel: info.name || shop,
    meta: { shop, missingScopes: missing },
    credentials
  });
  return redirectTo(reportPath(state.r, { cms: "shopify" }));
}

/** @param {Request} request @param {Env} env */
export async function startWebflowConnection(request, env) {
  const context = await startContext(request, env, "webflow");
  if (context.response) return context.response;
  const region = context.body.region === "eu" ? "eu" : "us";
  const client = webflowClient(env, region);
  if (!client) {
    const which = region === "eu" ? "Webflow EU hosting" : "Webflow";
    return jsonNoStore({ error: `${which} connections are not switched on yet.` }, 503);
  }
  return connectStart(
    env,
    { o: context.access.ownerEmail, p: "webflow", r: context.reportId, h: context.siteHost, w: region },
    (state) => {
      const authorize = new URL(`${WEBFLOW_HOSTS[region].app}/oauth/authorize`);
      authorize.searchParams.set("client_id", client.id);
      authorize.searchParams.set("response_type", "code");
      authorize.searchParams.set("scope", WEBFLOW_SCOPES.join(" "));
      authorize.searchParams.set("redirect_uri", `${appOrigin(request)}/api/fix-connections/webflow/callback`);
      authorize.searchParams.set("state", state);
      return authorize.href;
    }
  );
}

/** @param {Request} request @param {Env} env */
export async function finishWebflowConnection(request, env) {
  const context = await callbackState(request, env, "webflow");
  if (context.response) return context.response;
  const { url, state } = context;
  if (url.searchParams.get("error")) {
    return redirectTo(reportPath(state.r, { cms_error: "Webflow access was not approved." }));
  }
  const region = state.w === "eu" ? "eu" : "us";
  const client = webflowClient(env, region);
  if (!client) return redirectTo(reportPath(state.r, { cms_error: "Webflow connections are not switched on yet." }));
  let token;
  try {
    const response = await vendorRequest(`${WEBFLOW_HOSTS[region].api}/oauth/access_token`, {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json" },
      body: JSON.stringify({
        client_id: client.id,
        client_secret: client.secret,
        code: url.searchParams.get("code") || "",
        grant_type: "authorization_code",
        redirect_uri: `${appOrigin(request)}/api/fix-connections/webflow/callback`
      })
    });
    token = await response.json();
    if (!response.ok || !token?.access_token) throw new Error("no token");
  } catch {
    return redirectTo(reportPath(state.r, { cms_error: "Webflow did not issue an access token." }));
  }
  const connection = { meta: { region }, credentials: { accessToken: token.access_token } };
  let sites;
  try {
    sites = (await webflowJson(vendorRequest, connection, "GET", "/sites"))?.sites || [];
  } catch {
    return redirectTo(
      reportPath(state.r, { cms_error: "Webflow accepted the connection but its sites could not be read." })
    );
  }
  const site = sites.find((candidate) => webflowSiteHosts(candidate).includes(state.h));
  if (!site) {
    return redirectTo(
      reportPath(state.r, { cms_error: `None of the Webflow sites you approved is published at ${state.h}.` })
    );
  }
  await saveConnection(env, {
    ownerEmail: state.o,
    provider: "webflow",
    siteHost: state.h,
    accountLabel: site.displayName || site.shortName || state.h,
    meta: { siteId: site.id, shortName: site.shortName || "", ...(region === "eu" ? { region } : {}) },
    credentials: { accessToken: token.access_token }
  });
  return redirectTo(reportPath(state.r, { cms: "webflow" }));
}
