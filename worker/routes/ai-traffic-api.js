import { siteKey } from "../../shared/chart-notes.js";
import { apiAccessResponse, apiAccessStatus } from "../lib/auth.js";
import {
  GoogleApiError,
  accessTokenFor,
  ga4AiReferralReport,
  googleConfigured,
  grantedScopes,
  loadGoogleConnection,
  siteLinkFor
} from "../lib/google.js";
import { jsonNoStore } from "../lib/http.js";
import { DATA_CONNECTION_MESSAGE } from "../lib/paid-features.js";
import { checkQuotaSet } from "../lib/security.js";
import { paidDataCovers, paidPlanKey } from "../lib/spend-budget.js";
import { dayWindow } from "../lib/text.js";
import { crawlerHitsView } from "./crawler-hits.js";

/** @typedef {import("../lib/auth.js").ApiAccess} ApiAccess */

export const AI_REFERRAL_PERIODS = { "7d": 7, "28d": 28, "90d": 90 };
export const AI_REFERRAL_REPORTS_PER_DAY = 100;
const PATH = /^\/v1\/sites\/([^/]+)\/(ai-crawlers|ai-referrals)$/;

async function siteCovered(/** @type {Env} */ env, /** @type {ApiAccess} */ access, /** @type {string} */ host) {
  for (const candidate of [host, `www.${host}`]) {
    if (await paidPlanKey(env, access.ownerEmail, access.accessMode, { host: candidate })) return true;
  }
  return false;
}

async function siteAccess(/** @type {Request} */ request, /** @type {Env} */ env) {
  const origin = new URL(request.url).origin;
  const access = await apiAccessStatus(request, env);
  if (!access.ok) return { response: apiAccessResponse(access) };
  const match = new URL(request.url).pathname.match(PATH);
  const host = siteKey(decodeURIComponent(match?.[1] || ""));
  if (!host) return { response: jsonNoStore({ error: "Use a site domain, like example.com." }, 400) };
  const allowed =
    match?.[2] === "ai-crawlers"
      ? await siteCovered(env, access, host)
      : await paidDataCovers(env, access.ownerEmail, access, { host });
  if (!allowed) {
    return {
      response: jsonNoStore(
        { error: DATA_CONNECTION_MESSAGE, code: "PLAN_REQUIRED", upgrade_url: `${origin}/pricing` },
        402
      )
    };
  }
  return { access, host, origin };
}

async function beaconHost(/** @type {Env} */ env, /** @type {string} */ ownerEmail, /** @type {string} */ host) {
  const row = await env.WAITLIST_DB.prepare(
    `SELECT target_host FROM crawler_beacons WHERE owner_email = ? AND target_host IN (?, ?) LIMIT 1`
  )
    .bind(ownerEmail, host, `www.${host}`)
    .first();
  return row?.target_host || "";
}

export async function apiGetAiCrawlers(/** @type {Request} */ request, /** @type {Env} */ env) {
  const site = await siteAccess(request, env);
  if (site.response) return site.response;
  const stored = await beaconHost(env, site.access.ownerEmail, site.host);
  if (!stored) {
    return jsonNoStore({
      ok: true,
      site: site.host,
      connected: false,
      message: `No crawler beacon is set up for ${site.host}. Open the site's report in ${site.origin}/beta, choose AI crawlers, and add the beacon snippet to your server or CDN.`
    });
  }
  return jsonNoStore({
    site: stored,
    ...(await crawlerHitsView(
      env,
      /** @type {string} the signed-in owner */ (site.access.ownerEmail),
      /** @type {string} a saved site name */ (stored)
    ))
  });
}

export async function apiGetAiReferrals(/** @type {Request} */ request, /** @type {Env} */ env) {
  const site = await siteAccess(request, env);
  if (site.response) return site.response;
  const period = new URL(request.url).searchParams.get("period") || "28d";
  const days = AI_REFERRAL_PERIODS[/** @type {keyof typeof AI_REFERRAL_PERIODS} */ (period)];
  if (!days) {
    return jsonNoStore({ error: `period must be one of ${Object.keys(AI_REFERRAL_PERIODS).join(", ")}.` }, 400);
  }
  if (!googleConfigured(env)) {
    return jsonNoStore({ error: "Google connections are not switched on yet.", code: "GOOGLE_NOT_CONFIGURED" }, 503);
  }
  const ownerEmail = site.access.ownerEmail;
  const connectUrl = `${site.origin}/beta/sites`;
  const connection = await loadGoogleConnection(env, ownerEmail);
  const scopes = grantedScopes(connection?.scopes);
  if (!connection || connection.status !== "active" || !scopes.analytics) {
    return jsonNoStore(
      {
        error: `Connect Google Analytics first: open ${connectUrl}, choose Connect Google, and allow Analytics. It is read-only.`,
        code: "GOOGLE_NOT_CONNECTED",
        connect_url: connectUrl
      },
      409
    );
  }
  const window = dayWindow(new Date());
  const quota = await checkQuotaSet(env, [
    {
      bucket: `ga4:ai-referrals:${window.key}:${ownerEmail}`,
      limit: AI_REFERRAL_REPORTS_PER_DAY,
      windowStart: window.key,
      resetAt: window.resetAt,
      error: `You have reached today's GA4 report limit (${AI_REFERRAL_REPORTS_PER_DAY}). Try again after ${window.resetAt.toISOString()}.`
    }
  ]);
  if (!quota.ok) return jsonNoStore({ error: quota.error, code: "RATE_LIMITED", reset_at: quota.resetAt }, 429);
  try {
    const accessToken = await accessTokenFor(env, connection);
    const link = await siteLinkFor(env, ownerEmail, site.host, accessToken, scopes);
    if (!link.ga4PropertyId) {
      return jsonNoStore(
        {
          error: `No GA4 property for ${site.host} was found in your Google account. Pick one in ${connectUrl}.`,
          code: "GA4_PROPERTY_MISSING",
          connect_url: connectUrl
        },
        409
      );
    }
    const stored = await beaconHost(env, ownerEmail, site.host);
    const [report, crawlers] = await Promise.all([
      ga4AiReferralReport(
        accessToken,
        link.ga4PropertyId,
        { startDate: `${days}daysAgo`, endDate: "yesterday" },
        site.host
      ),
      stored
        ? crawlerHitsView(
            env,
            /** @type {string} the signed-in owner */ (ownerEmail),
            /** @type {string} a saved site name */ (stored)
          ).catch(() => null)
        : null
    ]);
    return jsonNoStore({
      ok: true,
      site: site.host,
      period,
      property: { id: link.ga4PropertyId, name: link.ga4PropertyName || "" },
      ...report,
      crawlToVisit: crawlers?.summary?.crawlToVisit || null
    });
  } catch (error) {
    const reconnect = error instanceof GoogleApiError && error.code === "needs_reconnect";
    return jsonNoStore(
      reconnect
        ? { error: error.message, code: "GOOGLE_RECONNECT", connect_url: connectUrl }
        : { error: "Google Analytics did not answer. Try again in a minute.", code: "GOOGLE_UNAVAILABLE" },
      reconnect ? 409 : 502
    );
  }
}
