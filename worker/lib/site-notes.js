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

export const GOOGLE_UPDATES_KEY = "google-updates/v1.json";
const REFRESH_MS = 86_400_000;
const CACHE_MS = 3_600_000;
const EVENT_LIMIT = 400;
let cached = { at: 0, updates: withStatedFocus(GOOGLE_UPDATES), upcoming: [] };

async function storedUpdates(env) {
  const object = await env?.REPORTS?.get?.(GOOGLE_UPDATES_KEY).catch(() => null);
  if (!object) return null;
  return object.json().catch(() => null);
}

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

/** @param {object} env worker env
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

export async function refreshGoogleUpdates(
  env,
  // eslint-disable-next-line no-restricted-globals -- fixed public host: status.search.google.com incidents feed
  { fetcher = fetch, now = Date.now() } = {}
) {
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

const hostPair = (host) => [host, `www.${host}`];

export async function loadUserNotes(env, ownerEmail, host) {
  const rows = await env.WAITLIST_DB.prepare(
    `SELECT id, day, text, created_at FROM site_notes WHERE owner_email = ? AND site_host = ? ORDER BY day DESC LIMIT ?`
  )
    .bind(ownerEmail, host, NOTES_PER_SITE)
    .all();
  return rows.results || [];
}

export async function loadEventNotes(env, ownerEmail, host) {
  const db = env.WAITLIST_DB;
  const pair = hostPair(host);
  const all = (statement) =>
    statement
      .all()
      .then((rows) => rows.results || [])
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
  return eventNotes({ audits, fixes, pullRequests, fixPacks });
}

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

export async function withProgressNotes(env, ownerEmail, sites = []) {
  return Promise.all(
    sites.map(async (site) => {
      const host = siteKey(site.host || site.url);
      if (!host || site.checks < 2) return site;
      const notes = await siteNotes(env, ownerEmail, host).catch(() => []);
      const from = String(site.since || "").slice(0, 10);
      const to = String(site.points?.at(-1)?.createdAt || site.latestAt || "").slice(0, 10);
      const shown = notesBetween(notes, from, to)
        .filter((note) => note.kind !== "audit")
        .slice(-SPARK_NOTES);
      return shown.length ? { ...site, notes: shown } : site;
    })
  );
}
