import { founderEmail } from "./own-brand-visibility.js";

export const OWN_HISTORY_DAYS = 90;
const ROW_LIMIT = 120;
const DAY_MS = 86_400_000;

/** @param {object} env worker env
 * @returns {string} the app's own host without www, from SEOFIXKIT_APP_ORIGIN */
const ownHost = (env) => {
  try {
    return new URL(String(env?.SEOFIXKIT_APP_ORIGIN || "https://seofixkit.com")).hostname.replace(/^www\./, "");
  } catch {
    return "seofixkit.com";
  }
};

/** @param {string} day YYYY-MM-DD
 * @returns {string} the Monday that starts the day's week, as YYYY-MM-DD (UTC) */
export const weekStart = (day) => {
  const date = new Date(`${day}T00:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() - ((date.getUTCDay() + 6) % 7));
  return date.toISOString().slice(0, 10);
};

/** @param {{ day: string, score: number, findings: number }[]} days one row per day, oldest first
 * @returns {object|null} first, latest and lowest day, and the last recorded day of each week, or null for no rows */
export function summarizeOwnHistory(days, host = "seofixkit.com") {
  if (!days.length) return null;
  const lowest = days.reduce((low, row) => (row.score < low.score ? row : low), days[0]);
  const weeks = new Map();
  for (const row of days) weeks.set(weekStart(row.day), row);
  return {
    host,
    windowDays: OWN_HISTORY_DAYS,
    count: days.length,
    first: days[0],
    latest: days[days.length - 1],
    lowest,
    weeks: [...weeks].map(([week, row]) => ({ week, ...row }))
  };
}

/** @param {object} env worker env
 * @param {{ now?: number }} [options] clock
 * @returns {Promise<object|null>} the score history of the app's own site, as audited every day from the founder
 *   account (worker/lib/self-audit.js), from score_history: the last scored audit of each day over the last 90 days.
 *   Error-page audits (served_error) are left out. Null when there is no founder, no rows or the database fails, so
 *   the proof page shows nothing rather than an empty block */
export async function ownScoreHistory(env, { now = Date.now() } = {}) {
  try {
    if (!env?.WAITLIST_DB) return null;
    const ownerEmail = await founderEmail(env);
    if (!ownerEmail) return null;
    const host = ownHost(env);
    const since = new Date(now - OWN_HISTORY_DAYS * DAY_MS).toISOString();
    const { results } = await env.WAITLIST_DB.prepare(
      `SELECT substr(created_at, 1, 10) AS day, score, total_findings AS findings, MAX(created_at) AS at
        FROM score_history WHERE owner_email = ? AND target_host IN (?, ?) AND served_error IS NULL
        AND created_at >= ? GROUP BY day ORDER BY day LIMIT ?`
    )
      .bind(ownerEmail, host, `www.${host}`, since, ROW_LIMIT)
      .all();
    const days = (results || [])
      .map((row) => ({ day: String(row.day || ""), score: Number(row.score), findings: Number(row.findings) || 0 }))
      .filter((row) => /^\d{4}-\d{2}-\d{2}$/.test(row.day) && Number.isFinite(row.score));
    return summarizeOwnHistory(days, host);
  } catch {
    return null;
  }
}
