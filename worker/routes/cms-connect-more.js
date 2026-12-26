import { BIGCOMMERCE_HASH, bigcommerceStoreHost, magentoJson } from "../../shared/fix-apply/commerce.js";
import { CONTENTFUL_ID, contentfulJson } from "../../shared/fix-apply/contentful.js";
import { ghostJson, normalizeGhostUrl, parseGhostAdminKey } from "../../shared/fix-apply/ghost.js";
import {
  STORYBLOK_HOSTS,
  datoJson,
  datoModels,
  dudaJson,
  payloadJson,
  storyblokJson,
  strapiJson
} from "../../shared/fix-apply/headless.js";
import { HUBSPOT_SCOPES, hubspotJson } from "../../shared/fix-apply/hubspot.js";
import { comparableHost } from "../../shared/fix-apply/ops.js";
import { SANITY_DATASET, SANITY_PROJECT, sanityJson } from "../../shared/fix-apply/sanity.js";
import { wixJson } from "../../shared/fix-apply/wix.js";
import {
  customerSiteRequest,
  oauthTokenCredentials,
  oauthTokenRequest,
  providerAvailability,
  saveConnection,
  vendorRequest
} from "../lib/fix-connections.js";
import { jsonNoStore } from "../lib/http.js";
import { body, parseJsonBody, text } from "../lib/validation.js";
import {
  PROVIDER_LABELS,
  appOrigin,
  callbackState,
  connectStart,
  redirectTo,
  reportPath,
  unlockedReportContext
} from "./cms-fixes.js";

const TokenBody = body({
  reportId: text(120),
  adminUrl: text(300),
  adminKey: text(200),
  spaceId: text(80),
  environment: text(80),
  token: text(400),
  projectId: text(40),
  dataset: text(80),
  storeHash: text(40),
  baseUrl: text(300),
  collections: text(300),
  region: text(8),
  siteName: text(80),
  user: text(120),
  password: text(200),
  authCollection: text(60)
});

/** @type {string[]} */
const TOKEN_PROVIDERS = [
  "ghost",
  "contentful",
  "sanity",
  "bigcommerce",
  "magento",
  "strapi",
  "storyblok",
  "duda",
  "payload",
  "datocms"
];

/** @typedef {keyof typeof PROVIDER_LABELS} ProviderId */
/** @typedef {{ adminUrl: string, adminKey: string, spaceId: string, environment: string, token: string, projectId: string,
 *   dataset: string, storeHash: string, baseUrl: string, collections: string, region: string, siteName: string,
 *   user: string, password: string, authCollection: string }} TokenDetails What the connect form sends */
/** @typedef {{ error: string, field?: string, meta?: undefined, credentials?: undefined, accountLabel?: undefined } |
 *   { error?: undefined, field?: undefined, id?: string, meta: Record<string, unknown>, credentials: Record<string, unknown>,
 *     accountLabel: string }} CheckedConnection */

/** @param {unknown} value */
const collectionList = (value) =>
  String(value || "")
    .split(",")
    .map((item) => item.trim())
    .filter((item) => /^[a-z][a-z0-9-]{0,60}$/.test(item))
    .slice(0, 10);

/** @param {unknown} value */
function httpsBase(value) {
  try {
    const url = new URL(String(value || "").trim());
    if (url.protocol !== "https:" || url.username || url.password) return "";
    return `${url.origin}${url.pathname.replace(/\/+$/, "")}`;
  } catch {
    return "";
  }
}
const StartBody = body({ reportId: text(120) });

/** @template {{ reportId: string }} T
 * @param {Request} request
 * @param {Env} env
 * @param {ProviderId} provider
 * @param {import("zod").ZodType<T>} schema
 * @returns {Promise<import("./cms-fixes/common.js").FixRefusal | (import("./cms-fixes/common.js").FixContext & { body: T })>} */
async function connectContext(request, env, provider, schema) {
  if (!providerAvailability(env)[provider])
    return {
      response: jsonNoStore({ error: `${PROVIDER_LABELS[provider]} connections are not switched on yet.` }, 503)
    };
  const parsed = await parseJsonBody(request, schema);
  if (parsed.error) return { response: jsonNoStore(parsed.error, 400) };
  const context = await unlockedReportContext(request, env, parsed.data.reportId);
  if (context.response) return context;
  return { ...context, body: parsed.data };
}

/** @param {string} message @param {string} [field] the form field the refusal is about */
const refused = (message, field) => jsonNoStore({ error: message, ...(field ? { field } : {}) }, 400);

/** @param {string} provider
 * @param {TokenDetails} data
 * @param {string} siteHost
 * @returns {Promise<CheckedConnection>} */
async function tokenConnection(provider, data, siteHost) {
  if (provider === "ghost") {
    const adminUrl = normalizeGhostUrl(data.adminUrl);
    if (!adminUrl || !parseGhostAdminKey(data.adminKey))
      return {
        field: adminUrl ? "adminKey" : "adminUrl",
        error: "Enter your Ghost admin address and an Admin API key (Settings, Integrations, Add custom integration)."
      };
    const connection = { meta: { adminUrl }, credentials: { adminKey: data.adminKey.trim() } };
    const site = (await ghostJson(customerSiteRequest, connection, "GET", "/site/"))?.site;
    if (comparableHost(site?.url || "") !== siteHost)
      return {
        field: "adminUrl",
        error: `That Ghost site is published at ${comparableHost(site?.url || "") || "another address"}, not ${siteHost}.`
      };
    return { ...connection, accountLabel: site?.title || siteHost };
  }
  if (provider === "contentful") {
    if (!CONTENTFUL_ID.test(data.spaceId) || !data.token)
      return {
        field: CONTENTFUL_ID.test(data.spaceId) ? "token" : "spaceId",
        error: "Enter your Contentful space ID and a personal access token (Settings, CMA tokens)."
      };
    const connection = {
      id: `check-${data.spaceId}`,
      meta: {
        spaceId: data.spaceId,
        environment: /^[\w.-]{1,64}$/.test(data.environment) ? data.environment : "master"
      },
      credentials: { token: data.token }
    };
    await contentfulJson(vendorRequest, connection, "GET", "/locales");
    return { ...connection, accountLabel: `Space ${data.spaceId}` };
  }
  if (provider === "sanity") {
    const dataset = data.dataset || "production";
    if (!SANITY_PROJECT.test(data.projectId) || !SANITY_DATASET.test(dataset) || !data.token)
      return {
        field: !SANITY_PROJECT.test(data.projectId) ? "projectId" : !SANITY_DATASET.test(dataset) ? "dataset" : "token",
        error: "Enter your Sanity project ID, dataset and an Editor API token (manage.sanity.io, API, Tokens)."
      };
    const connection = { meta: { projectId: data.projectId, dataset }, credentials: { token: data.token } };
    await sanityJson(
      vendorRequest,
      connection,
      "GET",
      `query/${encodeURIComponent(dataset)}?${new URLSearchParams({ query: "count(*[_type != null][0...1])" })}`
    );
    return { ...connection, accountLabel: `${data.projectId} / ${dataset}` };
  }
  if (provider === "bigcommerce") {
    const storeHash = String(data.storeHash || "")
      .trim()
      .toLowerCase();
    if (!BIGCOMMERCE_HASH.test(storeHash) || !data.token)
      return {
        field: BIGCOMMERCE_HASH.test(storeHash) ? "token" : "storeHash",
        error: "Enter your BigCommerce store hash and an API account access token (Settings, Store-level API accounts)."
      };
    const connection = { meta: { storeHash }, credentials: { token: data.token.trim() } };
    const host = await bigcommerceStoreHost(vendorRequest, connection);
    if (host !== siteHost)
      return {
        field: "storeHash",
        error: `That BigCommerce store is published at ${host || "another address"}, not ${siteHost}.`
      };
    return { ...connection, accountLabel: host };
  }
  if (provider === "magento") {
    const baseUrl = httpsBase(data.baseUrl);
    if (!baseUrl || !data.token)
      return {
        field: baseUrl ? "token" : "baseUrl",
        error: "Enter your Magento store address and an integration access token (System, Integrations)."
      };
    const connection = { meta: { baseUrl }, credentials: { token: data.token.trim() } };
    const configs = await magentoJson(customerSiteRequest, connection, "GET", "/store/storeConfigs");
    const hosts = /** @type {Array<{ secure_base_url?: string, base_url?: string }>} */ (configs || [])
      .flatMap((item) => [item.secure_base_url, item.base_url])
      .map((url) => comparableHost(url || ""));
    if (!hosts.includes(siteHost)) return { field: "baseUrl", error: `That Magento store does not serve ${siteHost}.` };
    return { ...connection, accountLabel: siteHost };
  }
  if (provider === "strapi") {
    const baseUrl = httpsBase(data.baseUrl);
    const collections = collectionList(data.collections);
    if (!baseUrl || !collections.length || !data.token)
      return {
        field: !baseUrl ? "baseUrl" : !collections.length ? "collections" : "token",
        error:
          "Enter your Strapi address, the collections that hold pages (for example articles, pages) and an API token with update access."
      };
    const connection = { meta: { baseUrl, collections }, credentials: { token: data.token.trim() } };
    await strapiJson(customerSiteRequest, connection, "GET", `/${collections[0]}?pagination[pageSize]=1`);
    return { ...connection, accountLabel: `${comparableHost(baseUrl)} (${collections.join(", ")})` };
  }
  if (provider === "storyblok") {
    const spaceId = String(data.spaceId || "").trim();
    const region = STORYBLOK_HOSTS[data.region] ? data.region : "eu";
    if (!/^\d{1,12}$/.test(spaceId) || !data.token)
      return {
        field: /^\d{1,12}$/.test(spaceId) ? "token" : "spaceId",
        error: "Enter your Storyblok space ID and a personal access token (My account, Personal access tokens)."
      };
    const connection = { meta: { spaceId, region }, credentials: { token: data.token.trim() } };
    const space = (await storyblokJson(vendorRequest, connection, "GET", ""))?.space;
    return { ...connection, accountLabel: space?.name || `Space ${spaceId}` };
  }
  if (provider === "duda") {
    const siteName = String(data.siteName || "").trim();
    if (!/^[\w-]{3,60}$/.test(siteName) || !data.user || !data.password)
      return {
        field: !/^[\w-]{3,60}$/.test(siteName) ? "siteName" : !data.user ? "user" : "password",
        error: "Enter your Duda site ID and your API user and password (Duda partner API)."
      };
    const connection = { meta: { siteName }, credentials: { user: data.user.trim(), password: data.password } };
    const site = await dudaJson(vendorRequest, connection, "GET", "");
    const host = comparableHost(site?.site_domain ? `https://${site.site_domain}` : "");
    if (host !== siteHost)
      return {
        field: "siteName",
        error: `That Duda site is published at ${host || "another address"}, not ${siteHost}.`
      };
    return { ...connection, accountLabel: host };
  }
  if (provider === "payload") {
    const baseUrl = httpsBase(data.baseUrl);
    const collections = collectionList(data.collections);
    const authCollection = String(data.authCollection || "users").trim();
    if (!baseUrl || !collections.length || !data.token || !/^[a-z][a-z0-9-]{0,60}$/.test(authCollection))
      return {
        field: !baseUrl ? "baseUrl" : !collections.length ? "collections" : !data.token ? "token" : "authCollection",
        error:
          "Enter your Payload address, the collections that hold pages (for example posts, pages) and an API key from a user with update access."
      };
    const connection = { meta: { baseUrl, collections, authCollection }, credentials: { token: data.token.trim() } };
    await payloadJson(customerSiteRequest, connection, "GET", `/${collections[0]}?limit=1&depth=0`);
    return { ...connection, accountLabel: `${comparableHost(baseUrl)} (${collections.join(", ")})` };
  }
  if (provider === "datocms") {
    if (!data.token) return { error: "Enter a DatoCMS API token with write access (Project settings, API tokens)." };
    const connection = { meta: {}, credentials: { token: data.token.trim() } };
    const site = (await datoJson(vendorRequest, connection, "GET", "/site"))?.data?.attributes || {};
    const models = await datoModels(vendorRequest, connection);
    if (!models.length) return { error: "No DatoCMS model has both a slug field and an SEO field." };
    const locale = Array.isArray(site.locales) && site.locales[0] ? String(site.locales[0]).slice(0, 20) : "en";
    return {
      meta: { models, locale },
      credentials: connection.credentials,
      accountLabel: String(site.name || "DatoCMS project").slice(0, 120)
    };
  }
  return { error: "Unknown CMS." };
}

/** @param {Request} request @param {Env} env @param {Record<string, string>} params */
export async function connectWithToken(request, env, params) {
  const provider = String(params.provider || "");
  if (!TOKEN_PROVIDERS.includes(provider)) return refused("Unknown CMS.");
  const context = await connectContext(
    request,
    env,
    /** @type {ProviderId} one of TOKEN_PROVIDERS */ (provider),
    TokenBody
  );
  if (context.response) return context.response;
  let checked;
  try {
    checked = await tokenConnection(provider, context.body, context.siteHost);
  } catch (error) {
    return refused(
      `${PROVIDER_LABELS[/** @type {ProviderId} */ (provider)]} refused those details: ${String(/** @type {Error | undefined} */ (error)?.message || error).slice(0, 200)}`
    );
  }
  if (checked.error) return refused(checked.error, checked.field);
  const id = await saveConnection(env, {
    ownerEmail: context.access.ownerEmail,
    provider,
    siteHost: context.siteHost,
    accountLabel: checked.accountLabel,
    meta: checked.meta,
    credentials: checked.credentials
  });
  return jsonNoStore({ ok: true, connectionId: id });
}

/** @param {Request} request @param {string} provider */
const callbackUrl = (request, provider) => `${appOrigin(request)}/api/fix-connections/${provider}/callback`;

/** @param {Request} request @param {Env} env */
export async function startHubSpotConnection(request, env) {
  const context = await connectContext(request, env, "hubspot", StartBody);
  if (context.response) return context.response;
  return connectStart(
    env,
    { o: context.access.ownerEmail, p: "hubspot", r: context.reportId, h: context.siteHost },
    (state) => {
      const authorize = new URL("https://app.hubspot.com/oauth/authorize");
      authorize.searchParams.set(
        "client_id",
        /** @type {string} HubSpot is only offered when the id is set */ (env.HUBSPOT_CLIENT_ID)
      );
      authorize.searchParams.set("scope", HUBSPOT_SCOPES.join(" "));
      authorize.searchParams.set("redirect_uri", callbackUrl(request, "hubspot"));
      authorize.searchParams.set("state", state);
      return authorize.href;
    }
  );
}

/** @param {Request} request @param {Env} env */
export async function finishHubSpotConnection(request, env) {
  const context = await callbackState(request, env, "hubspot");
  if (context.response) return context.response;
  const { url, state } = context;
  const fail = (/** @type {string} */ message) => redirectTo(reportPath(state.r, { cms_error: message }));
  if (url.searchParams.get("error") || !url.searchParams.get("code")) return fail("HubSpot access was not approved.");
  let token;
  let info;
  let domains;
  try {
    token = await oauthTokenRequest(env, "hubspot", {
      grant_type: "authorization_code",
      code: url.searchParams.get("code"),
      redirect_uri: callbackUrl(request, "hubspot")
    });
    const connection = { credentials: { accessToken: token.access_token } };
    info = await hubspotJson(
      vendorRequest,
      connection,
      "GET",
      `/oauth/v1/access-tokens/${encodeURIComponent(token.access_token)}`
    );
    domains = (await hubspotJson(vendorRequest, connection, "GET", "/cms/v3/domains?limit=100"))?.results || [];
  } catch {
    return fail("HubSpot did not issue a usable connection.");
  }
  if (!domains.some((domain) => comparableHost(domain.domain || "") === state.h))
    return fail(`None of the HubSpot domains you approved is ${state.h}.`);
  await saveConnection(env, {
    ownerEmail: state.o,
    provider: "hubspot",
    siteHost: state.h,
    accountLabel: info?.hub_domain || state.h,
    meta: { portalId: String(info?.hub_id || "") },
    credentials: oauthTokenCredentials(token)
  });
  return redirectTo(reportPath(state.r, { cms: "hubspot" }));
}

/** @param {Request} request @param {Env} env */
export async function startWixConnection(request, env) {
  const context = await connectContext(request, env, "wix", StartBody);
  if (context.response) return context.response;
  return connectStart(
    env,
    { o: context.access.ownerEmail, p: "wix", r: context.reportId, h: context.siteHost },
    (state) => {
      const install = new URL("https://www.wix.com/installer/install");
      install.searchParams.set("appId", /** @type {string} Wix is only offered when the id is set */ (env.WIX_APP_ID));
      install.searchParams.set("redirectUrl", callbackUrl(request, "wix"));
      install.searchParams.set("state", state);
      return install.href;
    }
  );
}

/** @param {Request} request @param {Env} env */
export async function finishWixConnection(request, env) {
  const context = await callbackState(request, env, "wix");
  if (context.response) return context.response;
  const { url, state } = context;
  const fail = (/** @type {string} */ message) => redirectTo(reportPath(state.r, { cms_error: message }));
  if (!url.searchParams.get("code")) return fail("Wix access was not approved.");
  let token;
  let instance;
  try {
    token = await oauthTokenRequest(env, "wix", {
      grant_type: "authorization_code",
      code: url.searchParams.get("code")
    });
    instance = await wixJson(
      vendorRequest,
      { credentials: { accessToken: token.access_token } },
      "GET",
      "/apps/v1/instance"
    );
  } catch {
    return fail("Wix did not issue a usable connection.");
  }
  const siteUrl = instance?.site?.url || "";
  if (comparableHost(siteUrl) !== state.h)
    return fail(`That Wix site is published at ${comparableHost(siteUrl) || "another address"}, not ${state.h}.`);
  await saveConnection(env, {
    ownerEmail: state.o,
    provider: "wix",
    siteHost: state.h,
    accountLabel: instance?.site?.siteDisplayName || state.h,
    meta: { instanceId: String(instance?.instance?.instanceId || "") },
    credentials: oauthTokenCredentials(token)
  });
  return redirectTo(reportPath(state.r, { cms: "wix" }));
}
