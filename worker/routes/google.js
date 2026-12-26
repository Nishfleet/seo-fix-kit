import { adsAccountReady } from "../lib/google-ads.js";
import { paidDataCovers } from "../lib/spend-budget.js";
import { recordWorkspaceEvent } from "../lib/audit-log.js";
import { stringifySetCookie } from "cookie";
import { DOMAIN_PATTERN, hostKey, pickSearchConsoleSite, platformProperty } from "../../shared/search-data.js";
import { pacificDate } from "../../shared/search-pulse.js";
import { betaAccessResponse, betaAccessStatus } from "../lib/auth.js";
import { canSeeHost } from "../../shared/team-access.js";
import {
  GOOGLE_CALLBACK_PATH,
  GOOGLE_STATE_COOKIE,
  GOOGLE_STATE_TTL_SECONDS,
  GoogleApiError,
  accessTokenFor,
  authorizationUrl,
  disconnectGoogle,
  exchangeCode,
  findAnalyticsProperty,
  googleConfigured,
  grantedScopes,
  listAnalyticsProperties,
  listSearchConsoleSites,
  loadGoogleConnection,
  openSecret,
  querySearchAnalytics,
  pkcePair,
  readAnalyticsProperty,
  randomState,
  saveGoogleConnection,
  saveSiteLink,
  sealSecret,
  siteLinksFor,
  sitemapScopeReady,
  stateContext
} from "../lib/google.js";
import { cookieValue, jsonNoStore, secureHeaders } from "../lib/http.js";
import { DATA_CONNECTION_MESSAGE } from "../lib/paid-features.js";
import { constantTimeEqual } from "../lib/security.js";
import { body, parseJsonBody, text } from "../lib/validation.js";

const NOT_CONFIGURED = "Google connections are not set up on this server yet. Use the CSV import for now.";
const SITES_PATH = "/beta/sites";

/** @typedef {Extract<Awaited<ReturnType<typeof betaAccessStatus>>, { ok: true }>} SignedInAccess */
/** @typedef {Awaited<ReturnType<typeof loadGoogleConnection>>} StoredConnection */
/** @typedef {{ siteUrl: string, permissionLevel: string }} SearchConsoleSite */

/** @param {Request} request @param {string} value @param {number} maxAge */
const stateCookie = (request, value, maxAge) =>
  stringifySetCookie({
    name: GOOGLE_STATE_COOKIE,
    value,
    path: GOOGLE_CALLBACK_PATH,
    httpOnly: true,
    sameSite: "lax",
    maxAge,
    secure: new URL(request.url).protocol === "https:"
  });

/** @param {Request} request */
const redirectUri = (request) => `${new URL(request.url).origin}${GOOGLE_CALLBACK_PATH}`;

/** @param {Request} request @param {string} outcome */
function backToSites(request, outcome) {
  const location = `${new URL(request.url).origin}${SITES_PATH}?google=${encodeURIComponent(outcome)}`;
  const headers = secureHeaders({ location, "cache-control": "no-store", "referrer-policy": "no-referrer" });
  headers.append("set-cookie", stateCookie(request, "", 0));
  return new Response(null, { status: 303, headers });
}

/** @param {Env} env @param {{ ownerEmail?: string, accessMode?: unknown }} access */
const eligible = async (env, access) => paidDataCovers(env, access.ownerEmail || "", access);

/** @param {StoredConnection} connection */
function connectionResponse(connection) {
  if (!connection) return null;
  return {
    googleEmail: connection.google_email || "",
    status: connection.status,
    scopes: grantedScopes(connection.scopes),
    lastError: connection.status === "active" ? "" : connection.last_error || "",
    connectedAt: connection.created_at,
    lastUsedAt: connection.last_used_at || null
  };
}

/** @param {Request} request @param {Env} env */
export async function getGoogleStatus(request, env) {
  const access = await betaAccessStatus(request, env);
  if (!access.ok) return betaAccessResponse(access);
  const configured = googleConfigured(env);
  const connection = configured ? await loadGoogleConnection(env, access.ownerEmail) : null;
  return jsonNoStore({
    configured,
    adsReady: adsAccountReady(env),
    sitemapsReady: sitemapScopeReady(env),
    eligible: await eligible(env, access),
    lockedMessage: DATA_CONNECTION_MESSAGE,
    connection: connectionResponse(connection),
    siteLinks: connection
      ? (await siteLinksFor(env, access.ownerEmail))
          .filter((row) => canSeeHost(access.allowedHosts, row.target_host))
          .map((row) => ({
            host: row.target_host,
            gscSiteUrl: row.gsc_site_url || "",
            ga4PropertyId: row.ga4_property_id || "",
            ga4PropertyName: row.ga4_property_name || "",
            auto: Boolean(row.auto)
          }))
      : []
  });
}

/** @param {Request} request @param {Env} env */
export async function startGoogleConnect(request, env) {
  const access = await betaAccessStatus(request, env);
  if (!access.ok) return betaAccessResponse(access);
  if (!googleConfigured(env)) return jsonNoStore({ error: NOT_CONFIGURED, code: "GOOGLE_NOT_CONFIGURED" }, 503);
  if (!(await eligible(env, access))) {
    return jsonNoStore({ error: DATA_CONNECTION_MESSAGE, code: "PAID_FEATURE_LOCKED" }, 402);
  }
  const state = randomState();
  const { verifier, challenge } = await pkcePair();
  const sealed = await sealSecret(
    env,
    JSON.stringify({
      state,
      verifier,
      ownerEmail: access.ownerEmail,
      memberEmail: access.memberEmail || "",
      accessMode: access.accessMode,
      expiresAt: Date.now() + GOOGLE_STATE_TTL_SECONDS * 1000
    }),
    stateContext()
  );
  const response = jsonNoStore({
    ok: true,
    url: authorizationUrl(
      env,
      /** @type {Parameters<typeof authorizationUrl>[1]} google-oauth.js has no JSDoc yet, so its extras = [] default reads as never[] */ ({
        redirectUri: redirectUri(request),
        state,
        challenge,
        extras: String(new URL(request.url).searchParams.get("add") || "")
          .split(",")
          .filter((key) => key !== "ads" || adsAccountReady(env))
          .filter((key) => key !== "sitemaps" || sitemapScopeReady(env))
      })
    )
  });
  response.headers.append("set-cookie", stateCookie(request, sealed, GOOGLE_STATE_TTL_SECONDS));
  return response;
}

/** @param {Request} request @param {Env} env */
export async function finishGoogleConnect(request, env) {
  if (!googleConfigured(env)) return backToSites(request, "unavailable");
  const params = new URL(request.url).searchParams;
  const opened = await openSecret(env, cookieValue(request, GOOGLE_STATE_COOKIE), stateContext());
  let pending;
  try {
    pending = opened ? JSON.parse(opened) : null;
  } catch {
    pending = null;
  }
  if (
    !pending?.ownerEmail ||
    !pending.verifier ||
    Number(pending.expiresAt || 0) < Date.now() ||
    !constantTimeEqual(params.get("state") || "", pending.state || "")
  ) {
    return backToSites(request, "expired");
  }
  if (params.get("error")) return backToSites(request, "denied");
  const code = params.get("code") || "";
  if (!code) return backToSites(request, "expired");
  if (!(await paidDataCovers(env, pending.ownerEmail, { accessMode: pending.accessMode })))
    return backToSites(request, "locked");
  try {
    const grant = await exchangeCode(env, { code, verifier: pending.verifier, redirectUri: redirectUri(request) });
    const scopes = grantedScopes(grant.scope);
    if (!grant.refreshToken) return backToSites(request, "error");
    if (!scopes.searchConsole && !scopes.analytics) return backToSites(request, "no-scopes");
    await saveGoogleConnection(env, pending.ownerEmail, {
      refreshToken: grant.refreshToken,
      scope: grant.scope,
      googleEmail: grant.googleEmail
    });
    await recordWorkspaceEvent(env, request, {
      ownerEmail: pending.ownerEmail,
      action: "google.connected",
      actor: pending.memberEmail || ""
    });
    return backToSites(request, "connected");
  } catch (error) {
    console.error("Google connect failed", error instanceof GoogleApiError ? error.code || error.status : "unknown");
    return backToSites(request, "error");
  }
}

/** @param {Request} request @param {Env} env */
async function connectedAccess(request, env) {
  const access = await betaAccessStatus(request, env);
  if (!access.ok) return { response: betaAccessResponse(access) };
  if (!googleConfigured(env)) {
    return { response: jsonNoStore({ error: NOT_CONFIGURED, code: "GOOGLE_NOT_CONFIGURED" }, 503) };
  }
  if (!(await eligible(env, access))) {
    return { response: jsonNoStore({ error: DATA_CONNECTION_MESSAGE, code: "PAID_FEATURE_LOCKED" }, 402) };
  }
  const connection = await loadGoogleConnection(env, access.ownerEmail);
  if (!connection) {
    return { response: jsonNoStore({ error: "Connect Google first.", code: "GOOGLE_NOT_CONNECTED" }, 409) };
  }
  try {
    return { access, connection, accessToken: await accessTokenFor(env, connection) };
  } catch (error) {
    const reconnect = error instanceof GoogleApiError && error.code === "needs_reconnect";
    return {
      response: jsonNoStore(
        {
          error: reconnect ? error.message : "Google did not answer. Try again in a minute.",
          code: reconnect ? "GOOGLE_RECONNECT" : "GOOGLE_UNAVAILABLE"
        },
        reconnect ? 409 : 502
      )
    };
  }
}

/** @param {string} [siteUrl] */
function siteUrlHost(siteUrl = "") {
  const value = String(siteUrl);
  return value.startsWith("sc-domain:") ? value.slice("sc-domain:".length) : value;
}

/** @param {string} accessToken @param {{ searchConsole?: boolean, analytics?: boolean }} scopes */
async function propertiesFor(accessToken, scopes) {
  const [sites, properties] = await Promise.all([
    scopes.searchConsole ? listSearchConsoleSites(accessToken) : [],
    scopes.analytics ? listAnalyticsProperties(accessToken) : []
  ]);
  return { sites, properties };
}

/** @param {Request} request @param {Env} env */
export async function getGoogleProperties(request, env) {
  const result = await connectedAccess(request, env);
  if (result.response) return result.response;
  try {
    const found = await propertiesFor(result.accessToken, grantedScopes(result.connection.scopes));
    const allowed = result.access.allowedHosts;
    const listed = found.sites.filter((site) => canSeeHost(allowed, siteUrlHost(site.siteUrl)));
    const properties = found.properties.filter(
      (entry) => !allowed?.length || (entry.hosts || []).some((host) => canSeeHost(allowed, host))
    );
    const sites = listed.filter((site) => !platformProperty(site.siteUrl));
    const host = hostKey(new URL(request.url).searchParams.get("host") || "");
    const matched = host ? await findAnalyticsProperty(result.accessToken, properties, host) : null;
    return jsonNoStore({
      sites,
      platforms: platformList(listed),
      properties: properties.map(({ property, displayName, account, hosts }) => ({
        property,
        displayName,
        account,
        hosts
      })),
      suggestion: host
        ? {
            host,
            gscSiteUrl: pickSearchConsoleSite(sites, host),
            ga4PropertyId: matched?.property || ""
          }
        : null
    });
  } catch {
    return jsonNoStore({ error: "Google did not list your properties. Try again.", code: "GOOGLE_UNAVAILABLE" }, 502);
  }
}

const PLATFORM_LIMIT = 20;
const PLATFORM_DAYS = 28;

/** @param {SearchConsoleSite[]} sites */
function platformList(sites) {
  return sites
    .map((site) => ({ site, platform: platformProperty(site.siteUrl) }))
    .filter(({ platform }) => platform)
    .slice(0, PLATFORM_LIMIT)
    .map(({ site, platform }) => ({ siteUrl: site.siteUrl, permissionLevel: site.permissionLevel, ...platform }));
}

/** @param {Request} request the signed-in request
 * @param {Env} env worker env
 * @returns {Promise<Response>} the platform properties (verified Instagram, TikTok, X and YouTube accounts) in the
 *   connected Search Console account, each with its Google Search clicks and impressions over the last 28 days;
 *   performance is null for an account Google has no data for yet
 */
export async function getGooglePlatforms(request, env) {
  const result = await connectedAccess(request, env);
  if (result.response) return result.response;
  if (!grantedScopes(result.connection.scopes).searchConsole) return jsonNoStore({ platforms: [] });
  let platforms;
  try {
    platforms = platformList(await listSearchConsoleSites(result.accessToken));
  } catch {
    return jsonNoStore({ error: "Google did not list your properties. Try again.", code: "GOOGLE_UNAVAILABLE" }, 502);
  }
  const now = Date.now();
  const range = { startDate: pacificDate(now, PLATFORM_DAYS + 2), endDate: pacificDate(now, 3) };
  const performance = await Promise.all(
    platforms.map((platform) =>
      querySearchAnalytics(result.accessToken, platform.siteUrl, { ...range, type: "web", dataState: "final" })
        .then((rows) =>
          rows.length
            ? {
                clicks: Math.round(Number(rows[0].clicks) || 0),
                impressions: Math.round(Number(rows[0].impressions) || 0)
              }
            : null
        )
        .catch(() => null)
    )
  );
  return jsonNoStore({
    ...range,
    platforms: platforms.map((platform, index) => ({ ...platform, performance: performance[index] }))
  });
}

const SiteLinkBody = body({ host: text(253), gscSiteUrl: text(300), ga4PropertyId: text(40) });

/** @param {Request} request @param {Env} env */
export async function saveGoogleSiteLink(request, env) {
  const parsed = await parseJsonBody(request, SiteLinkBody);
  if (parsed.error) return jsonNoStore(parsed.error, 400);
  const host = hostKey(parsed.data.host);
  if (!DOMAIN_PATTERN.test(host)) {
    return jsonNoStore({ error: "Enter the site's domain, like example.com.", field: "host" }, 400);
  }
  const result = await connectedAccess(request, env);
  if (result.response) return result.response;
  const scopes = grantedScopes(result.connection.scopes);
  const { gscSiteUrl, ga4PropertyId } = parsed.data;
  const lookups = await Promise.all([
    gscSiteUrl && scopes.searchConsole ? listSearchConsoleSites(result.accessToken) : [],
    ga4PropertyId && scopes.analytics ? readAnalyticsProperty(result.accessToken, ga4PropertyId) : null
  ]).catch(() => null);
  if (!lookups) {
    return jsonNoStore({ error: "Google did not list your properties. Try again.", code: "GOOGLE_UNAVAILABLE" }, 502);
  }
  const [sites, property] = lookups;
  const chosenSite = gscSiteUrl ? sites.find((site) => site.siteUrl === gscSiteUrl) : null;
  if (gscSiteUrl && !chosenSite) {
    return jsonNoStore(
      { error: "That Search Console property is not in your Google account.", field: "gscSiteUrl" },
      400
    );
  }
  if (chosenSite && pickSearchConsoleSite([chosenSite], host) !== gscSiteUrl) {
    return jsonNoStore(
      {
        error: `That Search Console property does not cover ${host}. Pick the property for this site.`,
        field: "gscSiteUrl"
      },
      400
    );
  }
  if (ga4PropertyId && !property) {
    return jsonNoStore({ error: "That GA4 property is not in your Google account.", field: "ga4PropertyId" }, 400);
  }
  await saveSiteLink(env, result.access.ownerEmail, {
    host,
    gscSiteUrl,
    ga4PropertyId,
    ga4PropertyName: property?.displayName || "",
    auto: false
  });
  return jsonNoStore({ ok: true, host, gscSiteUrl, ga4PropertyId, ga4PropertyName: property?.displayName || "" });
}

/** @param {Request} request @param {Env} env */
export async function deleteGoogleConnection(request, env) {
  const access = await betaAccessStatus(request, env);
  if (!access.ok) return betaAccessResponse(access);
  const { revokedAtGoogle, revokeRetrying } = await disconnectGoogle(env, access.ownerEmail);
  return jsonNoStore({ ok: true, revokedAtGoogle, revokeRetrying });
}
