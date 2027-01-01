import { AMAZON_MARKETPLACES } from "../../shared/amazon-listings.js";
import { cleanGitLabProject } from "../../shared/gitlab.js";
import { betaAccessResponse, betaAccessStatus } from "../lib/auth.js";
import {
  amazonListingAudit,
  etsyListingAudit,
  etsyShopId,
  pinterestTopPages,
  youtubeChannelData
} from "../lib/channel-data.js";
import { trackerSealContext } from "../lib/gitlab.js";
import { accessTokenFor, googleConfigured, grantedScopes, loadGoogleConnection } from "../lib/google.js";
import { jsonNoStore, secureHeaders } from "../lib/http.js";
import { DATA_CONNECTION_MESSAGE, hasAnyPaidPlan } from "../lib/paid-features.js";
import { ownerReportRow } from "../lib/report-data.js";
import { sealJson } from "../lib/secret-box.js";
import { isSafeReportId, parseJson } from "../lib/text.js";
import { clearConnectionBroken } from "../lib/connection-alerts.js";
import {
  VENDORS,
  VendorError,
  clearStateCookie,
  deleteVendorConnection,
  exchangeVendorCode,
  listVendorConnections,
  readVendorState,
  saveVendorConnection,
  startVendorOAuth,
  vendorConfigured,
  vendorSession
} from "../lib/vendor-oauth.js";

const CHANNELS = ["pinterest", "etsy", "amazon"];
const SOON = "This connection is switching on soon.";
const lockedResponse = () => jsonNoStore({ error: DATA_CONNECTION_MESSAGE, code: "PAID_FEATURE_LOCKED" }, 402);

/** @typedef {typeof import("../../shared/url-safety.js").safeFetch} Fetcher */
/** @typedef {{ fetcher?: Fetcher, accessTokenFor?: typeof accessTokenFor }} ChannelOptions Stand-ins the tests pass */

/** @param {Request} request
 * @param {Env} env */
async function paidAccess(request, env) {
  const access = await betaAccessStatus(request, env);
  if (!access.ok) return { response: betaAccessResponse(access) };
  if (!(await hasAnyPaidPlan(env, access.ownerEmail || "", access))) return { response: lockedResponse() };
  return { access };
}

/** @param {unknown} error
 * @param {string} provider */
function vendorErrorResponse(error, provider) {
  if (error instanceof VendorError && (error.code === "reconnect" || error.status === 401))
    return jsonNoStore({ error: error.message || "Connect again.", code: "RECONNECT" }, 409);
  if (error instanceof VendorError && error.status === 429)
    return jsonNoStore(
      { error: `${VENDORS[provider]?.label || "The service"} is rate limiting requests. Try again in a few minutes.` },
      503
    );
  if (error instanceof VendorError) return jsonNoStore({ error: error.message }, 502);
  console.error("channel request failed", provider);
  return jsonNoStore({ error: "That didn’t load. Try again in a minute." }, 502);
}

/** @param {Request} request
 * @param {Env} env */
export async function getChannels(request, env) {
  const access = await betaAccessStatus(request, env);
  if (!access.ok) return betaAccessResponse(access);
  const eligible = await hasAnyPaidPlan(env, access.ownerEmail || "", access);
  const connection = eligible && googleConfigured(env) ? await loadGoogleConnection(env, access.ownerEmail) : null;
  const scopes = connection ? grantedScopes(connection.scopes) : {};
  return jsonNoStore({
    ok: true,
    eligible,
    lockedMessage: DATA_CONNECTION_MESSAGE,
    available: Object.fromEntries(CHANNELS.map((provider) => [provider, vendorConfigured(env, provider)])),
    connections: eligible ? await listVendorConnections(env, access.ownerEmail) : {},
    marketplaces: Object.entries(AMAZON_MARKETPLACES).map(([code, market]) => ({ code, label: market.label })),
    youtube: {
      googleConfigured: googleConfigured(env),
      googleConnected: Boolean(connection && connection.status === "active"),
      channel: Boolean(scopes.youtube),
      analytics: Boolean(scopes.youtubeAnalytics)
    }
  });
}

/** @param {Request} request
 * @param {Env} env
 * @param {Record<string, string>} params */
export async function startChannelConnect(request, env, params) {
  const provider = String(params.provider || "");
  if (!VENDORS[provider]) return jsonNoStore({ error: "Unknown connection." }, 404);
  const gate = await paidAccess(request, env);
  if (gate.response) return gate.response;
  if (!vendorConfigured(env, provider)) return jsonNoStore({ error: SOON, code: "NOT_CONFIGURED" }, 503);
  const body = await request.json().catch(() => ({}));
  const extra = {};
  if (provider === "amazon")
    extra.marketplace = AMAZON_MARKETPLACES[/** @type {keyof typeof AMAZON_MARKETPLACES} */ (body?.marketplace)]
      ? body.marketplace
      : "US";
  if (provider === "gitlab") {
    const project = cleanGitLabProject(body?.project);
    if (project.error) return jsonNoStore({ error: project.error, field: "project" }, 400);
    extra.project = project.project;
  }
  const { url, cookie } = await startVendorOAuth(env, request, provider, {
    ownerEmail: gate.access.ownerEmail,
    accessMode: gate.access.accessMode,
    reportId: isSafeReportId(body?.reportId) ? String(body.reportId) : "",
    extra
  });
  const response = jsonNoStore({ ok: true, url });
  response.headers.append("set-cookie", cookie);
  return response;
}

/** @param {Request} request
 * @param {string} reportId
 * @param {string} provider
 * @param {string} outcome */
function backTo(request, reportId, provider, outcome) {
  const path = reportId ? `/beta/reports/${encodeURIComponent(reportId)}` : "/beta/reports";
  const location = `${new URL(request.url).origin}${path}?channel=${encodeURIComponent(`${provider}-${outcome}`)}`;
  const headers = secureHeaders({ location, "cache-control": "no-store", "referrer-policy": "no-referrer" });
  headers.append("set-cookie", clearStateCookie(request));
  return new Response(null, { status: 303, headers });
}

/** @param {Request} request
 * @param {Env} env
 * @param {Record<string, string>} params
 * @param {ChannelOptions} [options] */
export async function finishChannelConnect(request, env, params, options = {}) {
  const provider = String(params.provider || "");
  if (!VENDORS[provider] || !vendorConfigured(env, provider))
    return backTo(request, "", provider || "channel", "unavailable");
  const state = await readVendorState(env, request, provider);
  const reportId = state.pending?.reportId || "";
  if (state.error) return backTo(request, reportId, provider, state.error);
  const { pending, code, params: query } = state;
  if (!(await hasAnyPaidPlan(env, pending.ownerEmail, { accessMode: pending.accessMode })))
    return backTo(request, reportId, provider, "locked");
  try {
    const grant = await exchangeVendorCode(
      env,
      request,
      provider,
      { code, verifier: pending.verifier },
      options.fetcher
    );
    if (provider === "gitlab") {
      const config = {
        site: "gitlab.com",
        token: grant.accessToken,
        refreshToken: grant.refreshToken,
        expiresAt: grant.expiresAt,
        project: pending.extra.project
      };
      await env.WAITLIST_DB.prepare(
        `INSERT INTO tracker_connections (owner_email, provider, config_sealed, label, created_at) VALUES (?, 'gitlab',
          ?, ?, ?) ON CONFLICT(owner_email, provider) DO UPDATE SET config_sealed = excluded.config_sealed, label =
          excluded.label, created_at = excluded.created_at`
      )
        .bind(
          pending.ownerEmail,
          await sealJson(env, config, trackerSealContext(pending.ownerEmail, "gitlab")),
          config.project,
          new Date().toISOString()
        )
        .run();
      await clearConnectionBroken(env, pending.ownerEmail, "gitlab", "gitlab");
      return backTo(request, reportId, provider, "connected");
    }
    const config = { accessToken: grant.accessToken, refreshToken: grant.refreshToken, expiresAt: grant.expiresAt };
    let label = VENDORS[provider].label;
    if (provider === "etsy") {
      Object.assign(config, await etsyShopId(env, grant.accessToken, { fetcher: options.fetcher }));
      const { shopId } = /** @type {{ shopId?: unknown }} */ (config);
      label = shopId ? `shop ${shopId}` : "no shop yet";
    }
    if (provider === "amazon") {
      const market =
        AMAZON_MARKETPLACES[
          /** @type {keyof typeof AMAZON_MARKETPLACES} a missing marketplace falls back to US */ (
            pending.extra?.marketplace
          )
        ] || AMAZON_MARKETPLACES.US;
      Object.assign(config, {
        sellerId: String(query.get("selling_partner_id") || ""),
        marketplaceId: market.id,
        region: market.region
      });
      label = market.label;
    }
    if (provider === "pinterest") label = "Pinterest business account";
    await saveVendorConnection(env, pending.ownerEmail, provider, config, label);
    return backTo(request, reportId, provider, "connected");
  } catch (error) {
    console.error("channel connect failed", provider, error instanceof VendorError ? error.status : "unknown");
    return backTo(request, reportId, provider, "failed");
  }
}

/** @param {Request} request
 * @param {Env} env
 * @param {Record<string, string>} params */
export async function disconnectChannel(request, env, params) {
  const access = await betaAccessStatus(request, env);
  if (!access.ok) return betaAccessResponse(access);
  const provider = String(params.provider || "");
  if (!CHANNELS.includes(provider)) return jsonNoStore({ error: "Unknown connection." }, 404);
  await deleteVendorConnection(env, access.ownerEmail, provider);
  return jsonNoStore({ ok: true });
}

/** @param {Env} env
 * @param {import("../lib/report-data.js").ReportAccess} access
 * @param {string} provider
 * @param {ChannelOptions} options */
async function sessionFor(env, access, provider, options) {
  if (!vendorConfigured(env, provider)) return { response: jsonNoStore({ error: SOON, code: "NOT_CONFIGURED" }, 503) };
  const config = await vendorSession(env, access.ownerEmail, provider, options.fetcher);
  if (!config)
    return {
      response: jsonNoStore({ error: `Connect ${VENDORS[provider].label} first.`, code: "NOT_CONNECTED" }, 409)
    };
  return { config };
}

/** @param {Request} request
 * @param {Env} env
 * @param {string} reportId
 * @param {import("../lib/report-data.js").ReportAccess} access */
async function reportFor(request, env, access, reportId) {
  const row = await ownerReportRow(env, reportId, access);
  const report = row ? parseJson(row.report_json, null) : null;
  return row && report && row.target_host ? { report, host: row.target_host } : null;
}

/** @param {Request} request
 * @param {Env} env
 * @param {Record<string, string>} _params
 * @param {ChannelOptions} [options] */
export async function getEtsyAudit(request, env, _params, options = {}) {
  const gate = await paidAccess(request, env);
  if (gate.response) return gate.response;
  try {
    const session = await sessionFor(env, gate.access, "etsy", options);
    if (session.response) return session.response;
    return jsonNoStore({ ok: true, ...(await etsyListingAudit(env, session.config, { fetcher: options.fetcher })) });
  } catch (error) {
    return vendorErrorResponse(error, "etsy");
  }
}

/** @param {Request} request
 * @param {Env} env
 * @param {Record<string, string>} _params
 * @param {ChannelOptions} [options] */
export async function getAmazonAudit(request, env, _params, options = {}) {
  const gate = await paidAccess(request, env);
  if (gate.response) return gate.response;
  try {
    const session = await sessionFor(env, gate.access, "amazon", options);
    if (session.response) return session.response;
    return jsonNoStore({ ok: true, ...(await amazonListingAudit(session.config, { fetcher: options.fetcher })) });
  } catch (error) {
    return vendorErrorResponse(error, "amazon");
  }
}

/** @param {Request} request
 * @param {Env} env
 * @param {Record<string, string>} params
 * @param {ChannelOptions} [options] */
export async function getPinterestPages(request, env, params, options = {}) {
  const gate = await paidAccess(request, env);
  if (gate.response) return gate.response;
  const loaded = await reportFor(request, env, gate.access, params.id);
  if (!loaded) return jsonNoStore({ error: "Report not found." }, 404);
  try {
    const session = await sessionFor(env, gate.access, "pinterest", options);
    if (session.response) return session.response;
    return jsonNoStore({
      ok: true,
      ...(await pinterestTopPages(session.config.accessToken, loaded.host, { fetcher: options.fetcher }))
    });
  } catch (error) {
    return vendorErrorResponse(error, "pinterest");
  }
}

/** @param {Request} request
 * @param {Env} env
 * @param {Record<string, string>} params
 * @param {ChannelOptions} [options] */
export async function getYouTubeChannel(request, env, params, options = {}) {
  const gate = await paidAccess(request, env);
  if (gate.response) return gate.response;
  if (!googleConfigured(env)) return jsonNoStore({ error: SOON, code: "NOT_CONFIGURED" }, 503);
  const loaded = await reportFor(request, env, gate.access, params.id);
  if (!loaded) return jsonNoStore({ error: "Report not found." }, 404);
  const connection = await loadGoogleConnection(env, gate.access.ownerEmail);
  const scopes = connection ? grantedScopes(connection.scopes) : {};
  if (!connection || !scopes.youtube)
    return jsonNoStore({ error: "Add YouTube to your Google connection first.", code: "YOUTUBE_NOT_CONNECTED" }, 409);
  try {
    const accessToken = await (options.accessTokenFor || accessTokenFor)(env, connection);
    const data = await youtubeChannelData(accessToken, loaded.report, {
      analytics: Boolean(scopes.youtubeAnalytics),
      ...(options.fetcher ? { fetcher: options.fetcher } : {})
    });
    return jsonNoStore({ ok: true, ...data });
  } catch (error) {
    if (/** @type {{ code?: unknown }} */ (error)?.code === "needs_reconnect")
      return jsonNoStore({ error: "Reconnect Google to keep reading YouTube.", code: "RECONNECT" }, 409);
    return vendorErrorResponse(error, "youtube");
  }
}
