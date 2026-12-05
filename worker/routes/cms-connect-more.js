import { CONTENTFUL_ID, contentfulJson } from "../../shared/fix-apply/contentful.js";
import { ghostJson, normalizeGhostUrl, parseGhostAdminKey } from "../../shared/fix-apply/ghost.js";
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
  dataset: text(80)
});
const StartBody = body({ reportId: text(120) });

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

const refused = (message) => jsonNoStore({ error: message }, 400);

async function tokenConnection(provider, data, siteHost) {
  if (provider === "ghost") {
    const adminUrl = normalizeGhostUrl(data.adminUrl);
    if (!adminUrl || !parseGhostAdminKey(data.adminKey))
      return {
        error: "Enter your Ghost admin address and an Admin API key (Settings, Integrations, Add custom integration)."
      };
    const connection = { meta: { adminUrl }, credentials: { adminKey: data.adminKey.trim() } };
    const site = (await ghostJson(customerSiteRequest, connection, "GET", "/site/"))?.site;
    if (comparableHost(site?.url || "") !== siteHost)
      return {
        error: `That Ghost site is published at ${comparableHost(site?.url || "") || "another address"}, not ${siteHost}.`
      };
    return { ...connection, accountLabel: site?.title || siteHost };
  }
  if (provider === "contentful") {
    if (!CONTENTFUL_ID.test(data.spaceId) || !data.token)
      return { error: "Enter your Contentful space ID and a personal access token (Settings, CMA tokens)." };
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
  return { error: "Unknown CMS." };
}

export async function connectWithToken(request, env, params) {
  const provider = String(params.provider || "");
  if (!["ghost", "contentful", "sanity"].includes(provider)) return refused("Unknown CMS.");
  const context = await connectContext(request, env, provider, TokenBody);
  if (context.response) return context.response;
  let checked;
  try {
    checked = await tokenConnection(provider, context.body, context.siteHost);
  } catch (error) {
    return refused(
      `${PROVIDER_LABELS[provider]} refused those details: ${String(error?.message || error).slice(0, 200)}`
    );
  }
  if (checked.error) return refused(checked.error);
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

const callbackUrl = (request, provider) => `${appOrigin(request)}/api/fix-connections/${provider}/callback`;

export async function startHubSpotConnection(request, env) {
  const context = await connectContext(request, env, "hubspot", StartBody);
  if (context.response) return context.response;
  return connectStart(
    env,
    { o: context.access.ownerEmail, p: "hubspot", r: context.reportId, h: context.siteHost },
    (state) => {
      const authorize = new URL("https://app.hubspot.com/oauth/authorize");
      authorize.searchParams.set("client_id", env.HUBSPOT_CLIENT_ID);
      authorize.searchParams.set("scope", HUBSPOT_SCOPES.join(" "));
      authorize.searchParams.set("redirect_uri", callbackUrl(request, "hubspot"));
      authorize.searchParams.set("state", state);
      return authorize.href;
    }
  );
}

export async function finishHubSpotConnection(request, env) {
  const context = await callbackState(request, env, "hubspot");
  if (context.response) return context.response;
  const { url, state } = context;
  const fail = (message) => redirectTo(reportPath(state.r, { cms_error: message }));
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

export async function startWixConnection(request, env) {
  const context = await connectContext(request, env, "wix", StartBody);
  if (context.response) return context.response;
  return connectStart(
    env,
    { o: context.access.ownerEmail, p: "wix", r: context.reportId, h: context.siteHost },
    (state) => {
      const install = new URL("https://www.wix.com/installer/install");
      install.searchParams.set("appId", env.WIX_APP_ID);
      install.searchParams.set("redirectUrl", callbackUrl(request, "wix"));
      install.searchParams.set("state", state);
      return install.href;
    }
  );
}

export async function finishWixConnection(request, env) {
  const context = await callbackState(request, env, "wix");
  if (context.response) return context.response;
  const { url, state } = context;
  const fail = (message) => redirectTo(reportPath(state.r, { cms_error: message }));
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
