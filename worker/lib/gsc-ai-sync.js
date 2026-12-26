import { GENERATIVE_AI_SCOPE } from "../../shared/ai-search-pages.js";
import { siteKey } from "../../shared/chart-notes.js";

export { GENERATIVE_AI_SCOPE };
import { GENERATIVE_AI_FIRST_DAY } from "../../shared/search-data.js";
import { pacificDate } from "../../shared/search-pulse.js";
import { querySearchAnalytics } from "./google.js";
import { saveAiSearchImport } from "../routes/ai-search-performance.js";

const DAY_MS = 86_400_000;
const REFRESH_DAYS = 7;
const SETTLED_LAG_DAYS = 3;
const BATCH = 50;

const shift = (/** @type {string} */ day, /** @type {number} */ days) =>
  new Date(Date.parse(`${day}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10);

/** @param {{ owner_email: string, target_host?: string, gsc_site_url: string }} site a linked Search Console property
 * @param {string} accessToken the owner's Google access token
 * @param {Env} env worker env
 * @param {number} [now] the time of the run
 * @returns {Promise<{ days: number, from: string, to: string } | null>} the days written. Pulls Search Console's
 *   generative AI scope (AI Overviews and AI Mode, web search) one row per day, from 18 May 2026 on the first run and
 *   from a week before the newest pulled day after that, so late Search Console corrections land. Days with no row
 *   up to the newest settled day are stored as zero. Pulled days replace imported ones for the same day; the import's
 *   period totals are spread again over the days left. Null when there is no site host or no day to pull.
 */
export async function syncGenerativeAiDays(env, site, accessToken, now = Date.now()) {
  const host = siteKey(site.target_host || "") || siteKey(site.gsc_site_url || "");
  if (!host) return null;
  const db = env.WAITLIST_DB;
  const scope = [site.owner_email, host];
  const newest = await db
    .prepare(
      `SELECT MAX(day) AS day FROM gsc_ai_history WHERE owner_email = ? AND target_host = ? AND source = 'google' AND
        origin = 'api'`
    )
    .bind(...scope)
    .first();
  const yesterday = pacificDate(now, 1);
  const from = /** @type {string} */ (
    newest?.day
      ? [shift(/** @type {string} */ (newest.day), -REFRESH_DAYS), GENERATIVE_AI_FIRST_DAY].sort().at(-1)
      : GENERATIVE_AI_FIRST_DAY
  );
  if (from > yesterday) return null;
  const rows = await querySearchAnalytics(accessToken, site.gsc_site_url, {
    startDate: from,
    endDate: yesterday,
    dimensions: ["date"],
    type: "web",
    scope: GENERATIVE_AI_SCOPE,
    dataState: "final",
    rowLimit: 25000
  });
  const values = new Map();
  for (const row of rows) {
    const day = String(row?.keys?.[0] || "");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || day < from || day > yesterday) continue;
    values.set(day, {
      impressions: Math.round(Number(row.impressions) || 0),
      clicks: Math.round(Number(row.clicks) || 0)
    });
  }
  const settled = /** @type {string} */ ([pacificDate(now, SETTLED_LAG_DAYS), ...values.keys()].sort().at(-1));
  const to = settled > yesterday ? yesterday : settled;
  if (from > to) return null;
  const syncedAt = new Date(now).toISOString();
  const statements = [];
  for (let day = from; day <= to; day = shift(day, 1)) {
    const value = values.get(day) || { impressions: 0, clicks: 0 };
    statements.push(
      db
        .prepare(
          `INSERT INTO gsc_ai_history (owner_email, target_host, source, day, impressions, clicks, citations, estimated,
            hours, hour_values, imported_at, origin) VALUES (?, ?, 'google', ?, ?, ?, 0, 0, NULL, NULL, ?, 'api') ON
            CONFLICT(owner_email, target_host, source, day) DO UPDATE SET impressions = excluded.impressions, clicks =
            excluded.clicks, citations = 0, estimated = 0, hours = NULL, hour_values = NULL, imported_at =
            excluded.imported_at, origin = 'api'`
        )
        .bind(...scope, day, value.impressions, value.clicks, syncedAt)
    );
  }
  for (let start = 0; start < statements.length; start += BATCH) await db.batch(statements.slice(start, start + BATCH));
  const periods = await db
    .prepare(
      `SELECT 1 FROM gsc_ai_periods WHERE owner_email = ? AND target_host = ? AND source = 'google' AND period_to >= ?
        AND period_from <= ? LIMIT 1`
    )
    .bind(...scope, from, to)
    .first();
  if (periods) await saveAiSearchImport(env, site.owner_email, host, "google", {}, syncedAt, [from, to]);
  return { days: statements.length, from, to };
}
