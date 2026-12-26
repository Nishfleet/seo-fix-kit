import { changedHistoryDays, mergeSearchHistory } from "../../shared/search-pulse.js";
import { trafficAlertCauseLines, trafficAlertLoserLines } from "../../shared/traffic-alerts.js";
import { parseJson } from "./text.js";
import { updatesDuring, updateSummary } from "../../shared/google-updates.js";
import { loadGoogleUpdates } from "./site-notes.js";

const ROWS_PER_INSERT = 16;
const SHOW_ALERT_DAYS = 30;
const HISTORY_TABLES = new Set(["search_history", "bing_search_history"]);
/** @param {string} table */
const historyTable = (table) => (HISTORY_TABLES.has(table) ? table : "search_history");

/** @param {Env} env
 * @param {string} ownerEmail
 * @param {string} site */
export async function loadSearchHistory(env, ownerEmail, site, { table = "search_history" } = {}) {
  if (!env?.WAITLIST_DB || !ownerEmail || !site) return [];
  /** @type {D1Result<{ day: string, clicks: number, impressions: number }>} */
  const rows = await env.WAITLIST_DB.prepare(
    `SELECT day, clicks, impressions FROM ${historyTable(table)} WHERE owner_email = ? AND site = ? ORDER BY day LIMIT 20000`
  )
    .bind(ownerEmail, site)
    .all();
  return rows.results || [];
}

/** @param {Env} env
 * @param {string} ownerEmail
 * @param {string} site
 * @param {Parameters<typeof mergeSearchHistory>[0]} stored
 * @param {Parameters<typeof mergeSearchHistory>[1]} fresh
 * @param {{ daily: { startDate: string, endDate: string } }} ranges */
export async function saveSearchHistory(
  env,
  ownerEmail,
  site,
  stored,
  fresh,
  ranges,
  { table = "search_history" } = {}
) {
  const merged = mergeSearchHistory(stored, fresh, ranges.daily.startDate);
  const changed = changedHistoryDays(stored, fresh, ranges.daily.endDate);
  if (!env?.WAITLIST_DB || !ownerEmail || !site || !changed.length) return merged;
  const stamp = new Date().toISOString();
  const statements = [];
  for (let index = 0; index < changed.length; index += ROWS_PER_INSERT) {
    const chunk = changed.slice(index, index + ROWS_PER_INSERT);
    statements.push(
      env.WAITLIST_DB.prepare(
        `INSERT INTO ${historyTable(table)} (owner_email, site, day, clicks, impressions, updated_at) VALUES ${chunk
          .map(() => "(?, ?, ?, ?, ?, ?)")
          .join(", ")} ON CONFLICT(owner_email, site, day) DO UPDATE SET clicks = excluded.clicks, impressions =
          excluded.impressions, updated_at = excluded.updated_at`
      ).bind(...chunk.flatMap((row) => [ownerEmail, site, row.day, row.clicks, row.impressions, stamp]))
    );
  }
  await env.WAITLIST_DB.batch(statements).catch((error) => console.error("Search history not saved", error));
  return merged;
}

/** @param {Env} env
 * @param {string} ownerEmail
 * @param {string} siteUrl */
export async function latestTrafficAlert(env, ownerEmail, siteUrl, now = Date.now()) {
  if (!env?.WAITLIST_DB || !ownerEmail || !siteUrl) return null;
  const row = await env.WAITLIST_DB.prepare(
    `SELECT status, alert_json, alerted_at FROM traffic_alerts WHERE owner_email = ? AND site = ? LIMIT 1`
  )
    .bind(ownerEmail, siteUrl)
    .first();
  const alert = parseJson(row?.alert_json, null);
  if (!alert?.alertedAt || now - Date.parse(alert.alertedAt) > SHOW_ALERT_DAYS * 86_400_000) return null;
  const updates = await loadGoogleUpdates(env).catch(() => null);
  if (updates && alert.startDay && alert.day) {
    alert.googleUpdates = updatesDuring(updates, alert.startDay, alert.day).slice(0, 3).map(updateSummary);
    alert.googleUpdate = alert.googleUpdates[0] || null;
  }
  return {
    day: alert.day,
    startDay: alert.startDay,
    clicks: alert.clicks,
    baselineClicks: Math.round(alert.baselineClicks),
    drop: alert.drop,
    active: row?.status === "dropped",
    recoveredDay: alert.recoveredDay || "",
    googleUpdates: alert.googleUpdates || [],
    causes: trafficAlertCauseLines(alert).slice(0, 3),
    losses: trafficAlertLoserLines(alert).slice(0, 3)
  };
}
