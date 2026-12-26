import {
  GOOGLE_INCIDENTS_URL,
  GOOGLE_UPDATES,
  mergeGoogleUpdates,
  parseGoogleIncidents,
  parseUpcomingGoogleUpdates,
  upcomingGoogleUpdates,
  withStatedFocus
} from "../../shared/google-updates.js";
import { eventNotes, googleNotes, notesBetween, NOTES_PER_SITE, siteKey, userNotes } from "../../shared/chart-notes.js";
import { safeFetch } from "../../shared/url-safety.js";

export const GOOGLE_UPDATES_KEY = "google-updates/v1.json";
const REFRESH_MS = 86_400_000;
const CACHE_MS = 3_600_000;
const EVENT_LIMIT = 400;
let cached = { at: 0, updates: withStatedFocus(GOOGLE_UPDATES), upcoming: [] };

/** @param {Env} env */
async function storedUpdates(env) {
  const object = await env?.REPORTS?.get?.(GOOGLE_UPDATES_KEY).catch(() => null);
  if (!object) return null;
  return object.json().catch(() => null);
}

/** @param {Env} env */
export async function loadGoogleUpdates(env, now = Date.now()) {
  if (now - cached.at < CACHE_MS) return cached.updates;
  const stored = await storedUpdates(env);
  cached = {
    at: now,
    updates: withStatedFocus(mergeGoogleUpdates(GOOGLE_UPDATES, stored?.updates || [])),
    upcoming: stored?.upcoming || []
  };
  return cached.updates;
}

/** @param {Env} env worker env
 * @param {number} [now] clock
 * @returns {Promise<Array<any>>} ranking updates Google has announced but not started, never dated as started
 */
export async function loadUpcomingGoogleUpdates(env, now = Date.now()) {
  const updates = await loadGoogleUpdates(env, now);
  return upcomingGoogleUpdates(updates, cached.upcoming, new Date(now).toISOString().slice(0, 10));
}

export function resetGoogleUpdatesCache() {
  cached = { at: 0, updates: withStatedFocus(GOOGLE_UPDATES), upcoming: [] };
}

/** @param {Env} env */
export async function refreshGoogleUpdates(env, { fetcher = safeFetch, now = Date.now() } = {}) {
  if (!env?.REPORTS) return { refreshed: false };
  const stored = await storedUpdates(env);
  if (stored?.checkedAt && now - Date.parse(stored.checkedAt) < REFRESH_MS) return { refreshed: false };
  let updates = stored?.updates || [];
  let upcoming = stored?.upcoming || [];
  try {
    const response = await fetcher(GOOGLE_INCIDENTS_URL, {
      headers: { accept: "application/json" },
      signal: AbortSignal.timeout(10_000)
    });
    if (response.ok) {
      const incidents = await response.json();
      const parsed = parseGoogleIncidents(incidents);
      if (parsed.length) {
        updates = parsed;
        upcoming = parseUpcomingGoogleUpdates(incidents);
      }
    }
  } catch (error) {
    console.error("Google updates not refreshed", error);
  }
  await env.REPORTS.put(
    GOOGLE_UPDATES_KEY,
    JSON.stringify({ checkedAt: new Date(now).toISOString(), updates, upcoming }),
    {
      httpMetadata: { contentType: "application/json" }
    }
  );
  resetGoogleUpdatesCache();
  return { refreshed: true, updates: updates.length };
}

/** @param {string} host */
const hostPair = (host) => [host, `www.${host}`];

/** @param {Env} env
 * @param {string} ownerEmail
 * @param {string} host */
export async function loadUserNotes(env, ownerEmail, host) {
  /** @type {D1Result<{ id: string, day: string, text: string, created_at: string }>} */
  const rows = await env.WAITLIST_DB.prepare(
    `SELECT id, day, text, created_at FROM site_notes WHERE owner_email = ? AND site_host = ? ORDER BY day DESC LIMIT ?`
  )
    .bind(ownerEmail, host, NOTES_PER_SITE)
    .all();
  return rows.results || [];
}

/** @param {Env} env
 * @param {string} ownerEmail
 * @param {string} host */
export async function loadEventNotes(env, ownerEmail, host) {
  const db = env.WAITLIST_DB;
  const pair = hostPair(host);
  /** @param {D1PreparedStatement} statement */
  const all = (statement) =>
    statement
      .all()
      .then((/** @type {D1Result} */ rows) => rows.results || [])
      .catch(() => []);
  const [audits, fixes, pullRequests, fixPacks] = await Promise.all([
    all(
      db
        .prepare(
          `SELECT id, created_at FROM audit_reports WHERE owner_email = ? AND target_host IN (?, ?) ORDER BY
            created_at DESC LIMIT ?`
        )
        .bind(ownerEmail, ...pair, EVENT_LIMIT)
    ),
    all(
      db
        .prepare(
          `SELECT id, report_id, provider, changes_json, applied_at, rolled_back_at FROM fix_applications WHERE
            owner_email = ? AND site_host IN (?, ?) AND applied_at IS NOT NULL ORDER BY applied_at DESC LIMIT ?`
        )
        .bind(ownerEmail, ...pair, EVENT_LIMIT)
    ),
    all(
      db
        .prepare(
          `SELECT p.id, p.pr_number, p.pr_url, p.created_at FROM github_fix_pull_requests p JOIN audit_reports r ON r.id
            = p.report_id WHERE p.owner_email = ? AND r.target_host IN (?, ?) ORDER BY p.created_at DESC LIMIT ?`
        )
        .bind(ownerEmail, ...pair, EVENT_LIMIT)
    ),
    all(
      db
        .prepare(
          `SELECT id, delivered_at FROM fix_requests WHERE owner_email = ? AND target_host IN (?, ?) AND is_test = 0
            AND delivered_at IS NOT NULL ORDER BY delivered_at DESC LIMIT ?`
        )
        .bind(ownerEmail, ...pair, EVENT_LIMIT)
    )
  ]);
  return eventNotes(
    /** @type {Parameters<typeof eventNotes>[0]} */ (/** @type {unknown} */ ({ audits, fixes, pullRequests, fixPacks }))
  );
}

/** @param {Env} env
 * @param {string} ownerEmail
 * @param {string} host */
export async function siteNotes(env, ownerEmail, host) {
  const [google, events, own] = await Promise.all([
    loadGoogleUpdates(env),
    loadEventNotes(env, ownerEmail, host),
    loadUserNotes(env, ownerEmail, host)
  ]);
  return [...googleNotes(google), ...events, ...userNotes(own)].sort(
    (a, b) => a.day.localeCompare(b.day) || a.id.localeCompare(b.id)
  );
}

const SPARK_NOTES = 12;

/** @param {any} env @param {string} ownerEmail @param {string[]} stored the host spellings to match
 * @param {{ columns: string, table: string, hostColumn: string, dateColumn: string, where?: string, limit: number }} source
 * @returns {Promise<Map<string, any[]>>} each site's newest rows by host, read in one query for all the sites */
async function rowsBySite(env, ownerEmail, stored, { columns, table, hostColumn, dateColumn, where = "", limit }) {
  const host = `CASE WHEN ${hostColumn} LIKE 'www.%' THEN substr(${hostColumn}, 5) ELSE ${hostColumn} END`;
  const rows = await env.WAITLIST_DB.prepare(
    `SELECT * FROM ( SELECT ${columns}, ${host} AS host, ROW_NUMBER() OVER (PARTITION BY ${host} ORDER BY ${dateColumn}
      DESC) AS place FROM ${table} WHERE owner_email = ? AND ${hostColumn} IN (SELECT value FROM json_each(?)) ${where} )
      WHERE place <= ? ORDER BY host, place`
  )
    .bind(ownerEmail, JSON.stringify(stored), limit)
    .all()
    .then((/** @type {any} */ result) => result.results || [])
    .catch(() => []);
  const bySite = new Map();
  for (const row of rows) bySite.set(row.host, [...(bySite.get(row.host) || []), row]);
  return bySite;
}

/** @template {{ host?: string, url?: string, checks: number, since?: string, latestAt?: string, points?: { createdAt: string }[] }} S
 * @param {any} env @param {string} ownerEmail @param {S[]} sites */
export async function withProgressNotes(env, ownerEmail, sites) {
  const hostOf = (/** @type {S} */ site) => (site.checks < 2 ? "" : siteKey(site.host || site.url));
  const hosts = sites.map(hostOf).filter(Boolean);
  if (!hosts.length) return sites;
  const pairs = hosts.flatMap(hostPair);
  const [google, fixes, pullRequests, fixPacks, own] = await Promise.all([
    loadGoogleUpdates(env),
    rowsBySite(env, ownerEmail, pairs, {
      columns: "id, report_id, provider, changes_json, applied_at, rolled_back_at",
      table: "fix_applications",
      hostColumn: "site_host",
      dateColumn: "applied_at",
      where: "AND applied_at IS NOT NULL",
      limit: EVENT_LIMIT
    }),
    rowsBySite(env, ownerEmail, pairs, {
      columns: "id, pr_number, pr_url, created_at",
      table: `( SELECT p.id, p.owner_email, p.pr_number, p.pr_url, p.created_at, r.target_host FROM
        github_fix_pull_requests p JOIN audit_reports r ON r.id = p.report_id )`,
      hostColumn: "target_host",
      dateColumn: "created_at",
      limit: EVENT_LIMIT
    }),
    rowsBySite(env, ownerEmail, pairs, {
      columns: "id, delivered_at",
      table: "fix_requests",
      hostColumn: "target_host",
      dateColumn: "delivered_at",
      where: "AND is_test = 0 AND delivered_at IS NOT NULL",
      limit: EVENT_LIMIT
    }),
    rowsBySite(env, ownerEmail, hosts, {
      columns: "id, day, text",
      table: "site_notes",
      hostColumn: "site_host",
      dateColumn: "day",
      limit: NOTES_PER_SITE
    })
  ]);
  return sites.map((site) => {
    const host = hostOf(site);
    if (!host) return site;
    const notes = [
      ...googleNotes(google),
      ...eventNotes({ fixes: fixes.get(host), pullRequests: pullRequests.get(host), fixPacks: fixPacks.get(host) }),
      ...userNotes(own.get(host))
    ];
    const from = String(site.since || "").slice(0, 10);
    const to = String(site.points?.at(-1)?.createdAt || site.latestAt || "").slice(0, 10);
    const shown = notesBetween(notes, from, to).slice(-SPARK_NOTES);
    return shown.length ? { ...site, notes: shown } : site;
  });
}
