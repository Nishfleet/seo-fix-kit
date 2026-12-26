import { emailButton } from "../../shared/email-layout.js";
import { escapeHtml } from "../../shared/html.js";
import { hostKey } from "../../shared/search-data.js";
import { pacificDate } from "../../shared/search-pulse.js";
import {
  addDays,
  biggestLosers,
  nextTrafficAlertState,
  trafficAlertCauseLines,
  trafficAlertHeadline,
  trafficAlertLoserLines,
  trafficAlertSummary,
  trafficDropMetrics
} from "../../shared/traffic-alerts.js";
import { emailPreferencesFor } from "./audit-emails.js";
import { sendFailureIsRetryable } from "./email-guard.js";
import { emailSender, sendWorkerEmail } from "./email.js";
import { accessTokenFor, grantedScopes, googleConfigured, querySearchAnalytics } from "./google.js";
import { syncGenerativeAiDays } from "./gsc-ai-sync.js";
import { SUBSCRIPTION_OWNERS_SQL, hasSubscriptionPlan } from "./paid-features.js";
import { updatesDuring, updateSummary } from "../../shared/google-updates.js";
import { loadGoogleUpdates } from "./site-notes.js";
import { hydrateReportRow } from "./report-data.js";
import { loadSearchHistory, saveSearchHistory } from "./search-history.js";
import { parseJson } from "./text.js";
import { deliverApiWebhooks } from "./webhooks.js";

/** @typedef {{ owner_email: string, target_host: string, gsc_site_url: string, status: string | null, last_day: string | null, episode_day: string | null, alert_json: string | null }} TrafficSite A linked Search Console site and its traffic_alerts state */
/** @typedef {{ checkedOn: string, status?: string, lastDay?: string, episodeDay?: string | null, alertedAt?: string, alert?: object | null }} TrafficState */
/** @typedef {{ title: string, reportId: string }} PageChange */
/** @typedef {{ key: string, before: number, after: number, lost?: number }} Loser */
/** @typedef {NonNullable<ReturnType<typeof updateSummary>>} UpdateSummary */
/** @typedef {{ site: string, siteUrl: string, startDay: string, day: string, clicks: number, baselineClicks: number, impressions: number, baselineImpressions: number, drop: number, impressionsDrop: number, pageChanges?: PageChange[], downtime?: string, googleUpdate?: UpdateSummary | null, googleUpdates?: UpdateSummary[], topPages?: Loser[], topQueries?: Loser[] }} TrafficAlert */

const SITES_PER_TICK = 60;
const PARALLEL_SITES = 4;
const TICK_BUDGET_MS = 120_000;
const FETCH_DAYS = 70;
const EXPECTED_LAG_DAYS = 4;
const MAX_DELAY_DAYS = 7;
const BREAKDOWN_ROWS = 1000;
const PAGE_CHANGE_LOOKBACK_DAYS = 14;
const DOWNTIME_LOOKBACK_DAYS = 3;
const INK = "#0b0f0d";
const MUTED = "#6b6f6c";
const BAD = "#b42318";

/** @param {Env} env @param {string} today @returns {Promise<TrafficSite[]>} */
async function dueSites(env, today) {
  /** @type {D1Result<TrafficSite>} */
  const rows = await env.WAITLIST_DB.prepare(
    `SELECT l.owner_email, l.target_host, l.gsc_site_url, t.status, t.last_day, t.episode_day, t.alert_json
      FROM google_site_links l JOIN google_connections c ON c.owner_email = l.owner_email AND c.status = 'active'
      LEFT JOIN traffic_alerts t ON t.owner_email = l.owner_email AND t.site = l.gsc_site_url
      WHERE l.gsc_site_url != '' AND (t.checked_on IS NULL OR t.checked_on < ?)
        AND l.owner_email IN (${SUBSCRIPTION_OWNERS_SQL})
      ORDER BY t.checked_on IS NOT NULL, t.checked_on ASC LIMIT ?`
  )
    .bind(today, SITES_PER_TICK * 2)
    .all();
  const seen = new Set();
  return (rows.results || [])
    .filter((row) => {
      const key = `${row.owner_email}\n${row.gsc_site_url}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .slice(0, SITES_PER_TICK);
}

/** @param {Env} env @param {TrafficSite} site @param {TrafficState} values */
async function saveState(env, site, values) {
  const now = new Date().toISOString();
  await env.WAITLIST_DB.prepare(
    `INSERT INTO traffic_alerts (owner_email, site, target_host, status, last_day, checked_on, episode_day, alerted_at,
      alert_json, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(owner_email, site) DO UPDATE SET
      target_host = excluded.target_host, status = excluded.status, last_day = excluded.last_day, checked_on =
      excluded.checked_on, episode_day = excluded.episode_day, alerted_at = COALESCE(excluded.alerted_at,
      traffic_alerts.alerted_at), alert_json = COALESCE(excluded.alert_json, traffic_alerts.alert_json), updated_at =
      excluded.updated_at`
  )
    .bind(
      site.owner_email,
      site.gsc_site_url,
      hostKey(site.target_host),
      values.status ?? site.status ?? "ok",
      values.lastDay ?? site.last_day ?? null,
      values.checkedOn,
      values.episodeDay === undefined ? (site.episode_day ?? null) : values.episodeDay,
      values.alertedAt ?? null,
      values.alert ? JSON.stringify(values.alert) : null,
      now
    )
    .run();
}

/** @param {string} accessToken @param {string} siteUrl @param {string} startDate @param {string} endDate @param {string[]} dimensions @param {number} [rowLimit]
 * @returns {Promise<import("../../shared/search-data.js").SearchConsoleRow[]>} */
function finalRows(accessToken, siteUrl, startDate, endDate, dimensions, rowLimit = BREAKDOWN_ROWS) {
  return querySearchAnalytics(accessToken, siteUrl, {
    startDate,
    endDate,
    dimensions,
    type: "web",
    rowLimit,
    dataState: "final"
  });
}

/** @param {unknown} host */
const hostVariants = (host) => {
  const bare = hostKey(host);
  return [bare, `www.${bare}`];
};

/** @param {Env} env @param {TrafficSite} site @param {string} sinceDay */
async function recentPageChanges(env, site, sinceDay) {
  /** @type {D1Result<{ id: string, report_json: string | null, created_at: string }>} */
  const rows = await env.WAITLIST_DB.prepare(
    `SELECT id, report_json, created_at FROM audit_reports WHERE owner_email = ? AND target_host IN (?, ?) AND
      created_at >= ? ORDER BY created_at DESC LIMIT 3`
  )
    .bind(site.owner_email, ...hostVariants(site.target_host), `${sinceDay}T00:00:00.000Z`)
    .all();
  /** @type {PageChange[]} */
  const changes = [];
  for (const row of rows.results || []) {
    const hydrated = await hydrateReportRow(env, { ...row }).catch(() => null);
    const report = parseJson(hydrated?.report_json, null);
    for (const change of report?.reportDelta?.pageChanges?.critical || []) {
      const title = String(change?.title || "").slice(0, 200);
      if (title && !changes.some((item) => item.title === title)) changes.push({ title, reportId: row.id });
    }
  }
  return changes.slice(0, 3);
}

/** @param {Env} env @param {TrafficSite} site @param {string} sinceDay */
async function recentDowntime(env, site, sinceDay) {
  /** @type {{ uptime_status: string | null, uptime_last_down_at: string | null, uptime_last_error: string | null } | null} */
  const row = await env.WAITLIST_DB.prepare(
    `SELECT uptime_status, uptime_last_down_at, uptime_last_error FROM audit_schedules WHERE owner_email = ? AND
      target_host IN (?, ?) AND status = 'active' ORDER BY uptime_last_down_at DESC LIMIT 1`
  )
    .bind(site.owner_email, ...hostVariants(site.target_host))
    .first();
  if (!row) return "";
  if (row.uptime_status === "down")
    return `The site is down right now. ${String(row.uptime_last_error || "").slice(0, 160)}`.trim();
  const downAt = String(row.uptime_last_down_at || "");
  if (downAt && downAt.slice(0, 10) >= sinceDay)
    return `Uptime checks saw the site down on ${downAt.slice(0, 16).replace("T", " ")} UTC.`;
  return "";
}

/** @param {string} url */
const pagePath = (url) => {
  try {
    const parsed = new URL(url);
    return `${parsed.pathname}${parsed.search}`;
  } catch {
    return String(url);
  }
};

/** @param {string} accessToken @param {string} siteUrl @param {{ startDay: string, day: string }} metrics */
async function losers(accessToken, siteUrl, metrics) {
  const before = { start: addDays(metrics.startDay, -7), end: addDays(metrics.day, -7) };
  const [pagesNow, pagesBefore, queriesNow, queriesBefore] = await Promise.all([
    finalRows(accessToken, siteUrl, metrics.startDay, metrics.day, ["page"]).catch(() => []),
    finalRows(accessToken, siteUrl, before.start, before.end, ["page"]).catch(() => []),
    finalRows(accessToken, siteUrl, metrics.startDay, metrics.day, ["query"]).catch(() => []),
    finalRows(accessToken, siteUrl, before.start, before.end, ["query"]).catch(() => [])
  ]);
  return {
    topPages: biggestLosers(pagesNow, pagesBefore, 5).map((row) => ({ ...row, key: pagePath(row.key) })),
    topQueries: biggestLosers(queriesNow, queriesBefore, 5)
  };
}

/** @param {TrafficAlert} alert @param {string} origin */
function webhookPayload(alert, origin) {
  return {
    traffic_drop: {
      site: alert.site,
      site_url: alert.siteUrl,
      start_day: alert.startDay,
      day: alert.day,
      clicks: alert.clicks,
      baseline_clicks: Math.round(alert.baselineClicks),
      impressions: alert.impressions,
      baseline_impressions: Math.round(alert.baselineImpressions),
      click_drop_percent: Math.round(alert.drop * 100),
      impression_drop_percent: Math.round(alert.impressionsDrop * 100),
      likely_causes: trafficAlertCauseLines(alert),
      google_update: alert.googleUpdate || null,
      google_updates: alert.googleUpdates || [],
      top_pages: (alert.topPages || []).map((row) => ({
        page: row.key,
        clicks_before: row.before,
        clicks_after: row.after
      })),
      top_queries: (alert.topQueries || []).map((row) => ({
        query: row.key,
        clicks_before: row.before,
        clicks_after: row.after
      })),
      dashboard_url: `${origin}/beta/sites`
    }
  };
}

/** @param {TrafficAlert} alert @param {{ appOrigin: string, unsubscribeUrl: string }} links */
export function buildTrafficDropEmail(alert, { appOrigin, unsubscribeUrl }) {
  const subject = trafficAlertHeadline(alert);
  const summary = trafficAlertSummary(alert);
  const causes = trafficAlertCauseLines(alert);
  const lost = trafficAlertLoserLines(alert);
  const why = "You get this because Search Console is connected for this site.";
  /** @param {string} title @param {string[]} lines */
  const list = (title, lines) =>
    lines.length
      ? `<p style="color:${INK};font-size:14px;font-weight:650;margin:16px 0 4px">${escapeHtml(title)}</p>` +
        `<ul style="color:${INK};font-size:14px;line-height:21px;margin:0;padding-left:18px">${lines
          .map((line) => `<li>${escapeHtml(line)}</li>`)
          .join("")}</ul>`
      : "";
  const sitesUrl = `${appOrigin}/beta/sites`;
  const html = [
    `<p style="color:${BAD};font-size:12px;font-weight:650;letter-spacing:0.04em;margin:0 0 8px;text-transform:uppercase">Traffic drop</p>`,
    `<p style="color:${INK};font-size:20px;font-weight:650;letter-spacing:-0.015em;line-height:28px;margin:0 0 12px">${escapeHtml(subject)}</p>`,
    `<p style="color:${INK};font-size:14px;line-height:21px;margin:0">${escapeHtml(summary)}</p>`,
    list("What we can see", causes.length ? causes : ["No page changes or downtime on record for these days."]),
    list("Biggest losses", lost),
    emailButton(sitesUrl, "See your sites"),
    `<p style="color:${MUTED};font-size:12px;line-height:18px;margin:16px 0 0">${escapeHtml(why)}` +
      ` <a href="${escapeHtml(unsubscribeUrl)}" style="color:${MUTED};text-decoration:underline">Stop audit emails</a>.` +
      "</p>"
  ].join("");
  const text = [
    subject,
    "",
    summary,
    "",
    "What we can see:",
    ...(causes.length ? causes : ["No page changes or downtime on record for these days."]).map((line) => `- ${line}`),
    ...(lost.length ? ["", "Biggest losses:", ...lost.map((line) => `- ${line}`)] : []),
    "",
    `Your sites: ${sitesUrl}`,
    "",
    why,
    `Stop audit emails: ${unsubscribeUrl}`
  ].join("\n");
  return { subject, html, text, preheader: summary, tag: "traffic-drop" };
}

/** @param {Env} env @param {string} ownerEmail @param {TrafficAlert} alert @param {string} appOrigin */
async function sendTrafficDropEmail(env, ownerEmail, alert, appOrigin) {
  if (!env.EMAIL || !emailSender(env)) return "skipped";
  try {
    const preferences = await emailPreferencesFor(env, ownerEmail);
    if (!preferences?.auditEmails) return "skipped";
    const unsubscribeUrl = `${appOrigin}/email/unsubscribe/${preferences.unsubscribeToken}`;
    const message = buildTrafficDropEmail(alert, { appOrigin, unsubscribeUrl });
    await sendWorkerEmail(env, { to: preferences.ownerEmail, ...message, unsubscribeUrl });
    return "sent";
  } catch (error) {
    console.error("Traffic drop email failed", error);
    return sendFailureIsRetryable(error) ? "failed" : "skipped";
  }
}

/** @param {Env} env @param {TrafficSite} site @param {string} accessToken @param {number} now @param {string} appOrigin */
async function checkSite(env, site, accessToken, now, appOrigin) {
  const checkedOn = pacificDate(now);
  const fresh = await finalRows(
    accessToken,
    site.gsc_site_url,
    pacificDate(now, FETCH_DAYS),
    pacificDate(now, 1),
    ["date"],
    FETCH_DAYS + 5
  );
  const newestDay =
    fresh
      .map((row) => String(row?.keys?.[0] || ""))
      .sort()
      .pop() || "";
  const expectedDay = pacificDate(now, EXPECTED_LAG_DAYS);
  const delayed = newestDay < expectedDay && newestDay >= addDays(expectedDay, -MAX_DELAY_DAYS);
  const lastDay = !newestDay || delayed ? "" : newestDay > expectedDay ? newestDay : expectedDay;
  if (!lastDay || (site.last_day && lastDay <= site.last_day)) {
    await saveState(env, site, { checkedOn });
    return "no-new-data";
  }
  const stored = await loadSearchHistory(env, site.owner_email, site.gsc_site_url).catch(() => []);
  const history = await saveSearchHistory(env, site.owner_email, site.gsc_site_url, stored, fresh, {
    daily: { startDate: pacificDate(now, FETCH_DAYS), endDate: lastDay }
  });
  const found = trafficDropMetrics(history, lastDay);
  const previous = { status: site.status, episodeDay: site.episode_day };
  const next = nextTrafficAlertState(previous, found);
  if (!next.alert) {
    const recovered = site.status === "dropped" && next.status === "ok";
    const stale = recovered ? parseJson(site.alert_json, null) : null;
    await saveState(env, site, {
      checkedOn,
      lastDay,
      status: next.status,
      episodeDay: next.episodeDay,
      alert: stale ? { ...stale, recoveredDay: lastDay } : null
    });
    return recovered ? "recovered" : next.status;
  }
  const metrics = /** @type {NonNullable<typeof found>} an alert needs a drop, and a drop needs metrics */ (found);
  const [pageChanges, downtime, lost, updates] = await Promise.all([
    recentPageChanges(env, site, addDays(metrics.startDay, -PAGE_CHANGE_LOOKBACK_DAYS)).catch(() => []),
    recentDowntime(env, site, addDays(metrics.startDay, -DOWNTIME_LOOKBACK_DAYS)).catch(() => ""),
    losers(accessToken, site.gsc_site_url, metrics),
    loadGoogleUpdates(env).catch(() => [])
  ]);
  const googleUpdates =
    /** @type {UpdateSummary[]} updatesDuring returns only real entries, and updateSummary is null only for a missing one */ (
      updatesDuring(updates, metrics.startDay, metrics.day).slice(0, 3).map(updateSummary)
    );
  /** @type {TrafficAlert} */
  const alert = {
    site: hostKey(site.target_host),
    siteUrl: site.gsc_site_url,
    startDay: metrics.startDay,
    day: metrics.day,
    clicks: metrics.clicks,
    baselineClicks: metrics.baselineClicks,
    impressions: metrics.impressions,
    baselineImpressions: metrics.baselineImpressions,
    drop: metrics.windowDrop,
    impressionsDrop: metrics.impressionsDrop,
    pageChanges,
    downtime,
    googleUpdate: googleUpdates[0] || null,
    googleUpdates,
    ...lost
  };
  const alertedAt = new Date(now).toISOString();
  await saveState(env, site, {
    checkedOn,
    lastDay,
    status: "dropped",
    episodeDay: next.episodeDay,
    alertedAt,
    alert: { ...alert, alertedAt }
  });
  if ((await sendTrafficDropEmail(env, site.owner_email, alert, appOrigin)) === "failed") {
    await saveState(env, site, {
      checkedOn,
      lastDay: site.last_day ?? undefined,
      status: site.status || "ok",
      episodeDay: site.episode_day
    });
    return "error";
  }
  await deliverApiWebhooks(env, site.owner_email, "traffic.dropped", webhookPayload(alert, appOrigin)).catch((error) =>
    console.error("Traffic drop webhooks failed", error)
  );
  return "alerted";
}

/** @param {Env} env @param {number} [now] */
export async function searchSyncBehind(env, now = Date.now()) {
  const yesterday = pacificDate(now - 24 * 60 * 60 * 1000);
  /** @type {{ behind: number } | null} */
  const row = await env.WAITLIST_DB.prepare(
    `SELECT COUNT(DISTINCT l.owner_email || char(10) || l.gsc_site_url) AS behind
      FROM google_site_links l JOIN google_connections c ON c.owner_email = l.owner_email AND c.status = 'active'
      LEFT JOIN traffic_alerts t ON t.owner_email = l.owner_email AND t.site = l.gsc_site_url
      WHERE l.gsc_site_url != '' AND (t.checked_on IS NULL OR t.checked_on < ?)
        AND l.owner_email IN (${SUBSCRIPTION_OWNERS_SQL}) AND l.updated_at < ?`
  )
    .bind(yesterday, `${yesterday}T00:00:00.000Z`)
    .first();
  return Number(row?.behind || 0);
}

/** @param {Env} env @param {number} [now] @param {{ budgetMs?: number }} [options] @returns {Promise<string[]>} one
 * outcome per site checked. Up to 60 due sites a tick, 4 at a time, and no new site starts once the tick has run
 * for two minutes, so a slow Google day leaves the rest for the next tick instead of overrunning it */
export async function runTrafficAlerts(env, now = Date.now(), { budgetMs = TICK_BUDGET_MS } = {}) {
  if (!googleConfigured(env)) return [];
  const appOrigin = env.SEOFIXKIT_APP_ORIGIN || "https://seofixkit.com";
  const today = pacificDate(now);
  const sites = await dueSites(env, today);
  /** @type {Map<string, Promise<string | null>>} */
  const owners = new Map();
  /** @type {string[]} */
  const outcomes = [];
  const startedAt = Date.now();
  /** @param {string} ownerEmail */
  const tokenFor = (ownerEmail) => {
    if (!owners.has(ownerEmail)) {
      owners.set(
        ownerEmail,
        (async () => {
          if (!(await hasSubscriptionPlan(env, ownerEmail).catch(() => false))) return null;
          const connection = await env.WAITLIST_DB.prepare(
            `SELECT * FROM google_connections WHERE owner_email = ? AND status = 'active' LIMIT 1`
          )
            .bind(ownerEmail)
            .first();
          if (!connection || !grantedScopes(connection.scopes).searchConsole) return null;
          return accessTokenFor(env, connection).catch(() => null);
        })()
      );
    }
    return owners.get(ownerEmail);
  };
  /** @param {TrafficSite} site */
  const checkOne = async (site) => {
    const accessToken = await tokenFor(site.owner_email);
    if (!accessToken) {
      await saveState(env, site, { checkedOn: today });
      return "skipped";
    }
    await syncGenerativeAiDays(env, site, accessToken, now).catch((error) =>
      console.error("Generative AI pull failed", site.gsc_site_url, error)
    );
    return checkSite(env, site, accessToken, now, appOrigin).catch(async (error) => {
      console.error("Traffic check failed", site.gsc_site_url, error);
      await saveState(env, site, { checkedOn: today }).catch(() => {});
      return "error";
    });
  };
  let next = 0;
  const lane = async () => {
    while (next < sites.length && Date.now() - startedAt < budgetMs) {
      const site = sites[next];
      next += 1;
      outcomes.push(await checkOne(site));
    }
  };
  await Promise.all(Array.from({ length: Math.min(PARALLEL_SITES, sites.length) }, lane));
  return outcomes;
}
