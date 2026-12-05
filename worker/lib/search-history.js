import { changedHistoryDays, mergeSearchHistory } from "../../shared/search-pulse.js";
import { trafficAlertCauseLines, trafficAlertLoserLines } from "../../shared/traffic-alerts.js";
import { parseJson } from "./text.js";

const ROWS_PER_INSERT = 16;
const SHOW_ALERT_DAYS = 30;

export async function loadSearchHistory(env, ownerEmail, site) {
  if (!env?.WAITLIST_DB || !ownerEmail || !site) return [];
  const rows = await env.WAITLIST_DB.prepare(
    `SELECT day, clicks, impressions FROM search_history WHERE owner_email = ? AND site = ? ORDER BY day LIMIT 20000`
  )
    .bind(ownerEmail, site)
    .all();
  return rows.results || [];
}

export async function saveSearchHistory(env, ownerEmail, site, stored, fresh, ranges) {
  const merged = mergeSearchHistory(stored, fresh, ranges.daily.startDate);
  const changed = changedHistoryDays(stored, fresh, ranges.daily.endDate);
  if (!env?.WAITLIST_DB || !ownerEmail || !site || !changed.length) return merged;
  const stamp = new Date().toISOString();
  const statements = [];
  for (let index = 0; index < changed.length; index += ROWS_PER_INSERT) {
    const chunk = changed.slice(index, index + ROWS_PER_INSERT);
    statements.push(
      env.WAITLIST_DB.prepare(
        `INSERT INTO search_history (owner_email, site, day, clicks, impressions, updated_at) VALUES ${chunk
          .map(() => "(?, ?, ?, ?, ?, ?)")
          .join(", ")} ON CONFLICT(owner_email, site, day) DO UPDATE SET clicks = excluded.clicks, impressions =
          excluded.impressions, updated_at = excluded.updated_at`
      ).bind(...chunk.flatMap((row) => [ownerEmail, site, row.day, row.clicks, row.impressions, stamp]))
    );
  }
  await env.WAITLIST_DB.batch(statements).catch((error) => console.error("Search history not saved", error));
  return merged;
}

export async function latestTrafficAlert(env, ownerEmail, siteUrl, now = Date.now()) {
  if (!env?.WAITLIST_DB || !ownerEmail || !siteUrl) return null;
  const row = await env.WAITLIST_DB.prepare(
    `SELECT status, alert_json, alerted_at FROM traffic_alerts WHERE owner_email = ? AND site = ? LIMIT 1`
  )
    .bind(ownerEmail, siteUrl)
    .first();
  const alert = parseJson(row?.alert_json, null);
  if (!alert?.alertedAt || now - Date.parse(alert.alertedAt) > SHOW_ALERT_DAYS * 86_400_000) return null;
  return {
    day: alert.day,
    startDay: alert.startDay,
    clicks: alert.clicks,
    baselineClicks: Math.round(alert.baselineClicks),
    drop: alert.drop,
    active: row.status === "dropped",
    recoveredDay: alert.recoveredDay || "",
    causes: trafficAlertCauseLines(alert).slice(0, 3),
    losses: trafficAlertLoserLines(alert).slice(0, 3)
  };
}
