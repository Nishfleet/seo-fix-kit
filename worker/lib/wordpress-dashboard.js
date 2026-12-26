import { hmacSha256Hex, timingSafeEqualText } from "./secret-box.js";
import {
  accessTokenFor,
  googleConfigured,
  grantedScopes,
  loadGoogleConnection,
  querySearchAnalytics,
  siteLinkFor
} from "./google.js";
import { hasAnyPaidPlan } from "./paid-features.js";

const DAYS = 28;
const LAG_DAYS = 2;
/** @typedef {{ keys?: string[], clicks?: number, impressions?: number, ctr?: number, position?: number }} SearchRow A Search Analytics row (vendor JSON) */
/** @typedef {{ accessTokenFor: typeof accessTokenFor, grantedScopes: typeof grantedScopes, loadGoogleConnection: typeof loadGoogleConnection, querySearchAnalytics: typeof querySearchAnalytics, siteLinkFor: typeof siteLinkFor, googleConfigured: typeof googleConfigured }} GoogleHooks */

/** @param {number} offset @param {number} now */
const day = (offset, now) => new Date(now - offset * 86_400_000).toISOString().slice(0, 10);

/** @param {Env} env @param {string} connectionId @param {string} [key] */
export async function dashboardToken(env, connectionId, key = "") {
  const secret = env.FIX_APPLY_ENCRYPTION_KEY;
  if (!secret || !connectionId) return "";
  return hmacSha256Hex(secret, key ? `wp-dashboard:${connectionId}:${key}` : `wp-dashboard:${connectionId}`);
}

/** @param {Env} env
 * @param {string} connectionId
 * @param {boolean} on
 */
export async function setDashboardKey(env, connectionId, on) {
  const key = on ? crypto.randomUUID() : "";
  await env.WAITLIST_DB.prepare(
    `UPDATE fix_connections SET meta_json = json_set(COALESCE(NULLIF(meta_json, ''), '{}'), '$.dashboardKey', ?),
      updated_at = ? WHERE id = ?`
  )
    .bind(key, new Date().toISOString(), connectionId)
    .run();
  return key ? dashboardToken(env, connectionId, key) : "";
}

export function dashboardRanges(now = Date.now()) {
  return {
    current: { startDate: day(LAG_DAYS + DAYS - 1, now), endDate: day(LAG_DAYS, now) },
    previous: { startDate: day(LAG_DAYS + 2 * DAYS - 1, now), endDate: day(LAG_DAYS + DAYS, now) }
  };
}

/** @param {SearchRow[]} rows */
const totals = (rows) => {
  const row = rows[0] || {};
  return {
    clicks: Number(row.clicks || 0),
    impressions: Number(row.impressions || 0),
    ctr: Number(row.ctr || 0),
    position: Number(row.position || 0)
  };
};
/** @param {SearchRow[]} rows */
const top = (rows) =>
  rows.slice(0, 5).map((row) => ({
    key: String(row.keys?.[0] || "").slice(0, 300),
    clicks: Number(row.clicks || 0),
    impressions: Number(row.impressions || 0)
  }));

export class DashboardError extends Error {
  /** @param {string} message @param {number} status */
  constructor(message, status) {
    super(message);
    this.status = status;
  }
}

/** @param {Env} env @param {{ connectionId: string, token: string, appOrigin: string }} request @param {{ now?: number, google?: GoogleHooks }} [options] */
export async function wordpressDashboardData(
  env,
  { connectionId, token, appOrigin },
  {
    now = Date.now(),
    google = {
      accessTokenFor,
      grantedScopes,
      loadGoogleConnection,
      querySearchAnalytics,
      siteLinkFor,
      googleConfigured
    }
  } = {}
) {
  /** @type {{ id: string, owner_email: string, site_host: string, provider: string, dashboard_key: string | null } | null} */
  const row = connectionId
    ? await env.WAITLIST_DB.prepare(
        `SELECT id, owner_email, site_host, provider, json_extract(meta_json, '$.dashboardKey') AS dashboard_key
          FROM fix_connections WHERE id = ? LIMIT 1`
      )
        .bind(connectionId)
        .first()
    : null;
  const key = row?.dashboard_key;
  const expected = key === "" ? "" : await dashboardToken(env, connectionId, key || "");
  if (!expected || !token || !timingSafeEqualText(expected, token)) throw new DashboardError("Unknown site key.", 401);
  if (!row || row.provider !== "wordpress")
    throw new DashboardError("This site is no longer connected to SEO Fix Kit.", 404);
  if (!(await hasAnyPaidPlan(env, row.owner_email)))
    throw new DashboardError("Search data in WordPress comes with a paid SEO Fix Kit plan.", 402);
  if (!google.googleConfigured(env)) throw new DashboardError("Search Console isn't available yet.", 503);
  const connection = await google.loadGoogleConnection(env, row.owner_email);
  if (!connection || connection.status !== "active")
    throw new DashboardError("Connect Google Search Console in SEO Fix Kit to see search data here.", 409);
  const accessToken = await google.accessTokenFor(env, connection);
  const link = await google.siteLinkFor(
    env,
    row.owner_email,
    row.site_host,
    accessToken,
    google.grantedScopes(connection.scopes)
  );
  if (!link.gscSiteUrl)
    throw new DashboardError(`No Search Console property for ${row.site_host} on the connected Google account.`, 409);
  const ranges = dashboardRanges(now);
  /** @param {{ startDate: string, endDate: string }} range @param {string[]} [dimensions] @param {number} [rowLimit] */
  const query = (range, dimensions = [], rowLimit = 1) =>
    google.querySearchAnalytics(accessToken, link.gscSiteUrl, { ...range, dimensions, rowLimit, dataState: "final" });
  const [current, previous, queries, pages] = await Promise.all([
    query(ranges.current),
    query(ranges.previous),
    query(ranges.current, ["query"], 5),
    query(ranges.current, ["page"], 5)
  ]);
  return {
    ok: true,
    siteHost: row.site_host,
    range: ranges.current,
    current: totals(current),
    previous: totals(previous),
    queries: top(queries),
    pages: top(pages),
    reportUrl: `${appOrigin}/beta`
  };
}
