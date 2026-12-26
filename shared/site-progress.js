import { bareHost } from "./url.js";

/** @typedef {{ url: string, score?: number | null, totalFindings?: number | null, pagesScanned?: number | null, createdAt: string, reportPath?: string }} ProgressReport @description one score_history row for a page */
/** @typedef {{ status?: string | null, targetUrl?: string | null, target_url?: string | null, nextRunAt?: string | null, next_run_at?: string | null }} ProgressSchedule */
/** @typedef {{ toFix?: unknown, toFixBefore?: unknown, fixNext?: unknown, pageStates?: unknown, changes?: unknown, topLosers?: unknown }} HomeDigest */
/** @typedef {{ home?: HomeDigest | null, pagesScanned?: unknown, critical?: unknown, warnings?: unknown, notices?: unknown }} HomeSummary */

/** @param {string} [value] */
function pageKey(value = "") {
  try {
    const url = new URL(value);
    return `${url.hostname.toLowerCase().replace(/^www\./, "")}${url.pathname.replace(/\/$/, "") || "/"}`;
  } catch {
    return "";
  }
}

/** @param {unknown} value @param {number} [fallback] */
function numberOr(value, fallback = 0) {
  const number = Number(value);
  return Number.isFinite(number) ? number : fallback;
}

/** @param {ProgressReport} row @returns {boolean} true for a one-page check. Each host follows the page series of its newest whole-site audit
 * and only falls back to one-page checks when it has none. An unknown page count (the report expired before counts
 * were stored) counts as whole-site. */
function isOnePageCheck(row) {
  const pages = Number(row.pagesScanned);
  return row.pagesScanned != null && Number.isFinite(pages) && pages <= 1;
}

/** @param {ProgressReport[]} rows */
const newest = (rows) => rows.reduce((max, row) => (row.createdAt > max ? row.createdAt : max), "");

/** @param {ProgressReport[]} [reports] @param {ProgressSchedule[]} [schedules]
 * @returns one row for every host in the reports, the most recently audited first */
export function buildSiteProgress(reports = [], schedules = []) {
  /** @type {Map<string, ProgressReport[]>} */
  const byPage = new Map();
  for (const report of reports) {
    const key = pageKey(report.url);
    if (!key) continue;
    const list = byPage.get(key);
    if (list) list.push(report);
    else byPage.set(key, [report]);
  }

  /** @type {Map<string, { key: string, rows: ProgressReport[], latest: string, wholeSite: boolean }>} */
  const bestPageByHost = new Map();
  /** @type {Map<string, string>} */
  const latestByHost = new Map();
  for (const [key, allRows] of byPage) {
    const host = bareHost(allRows[0].url);
    const siteRows = allRows.filter((row) => !isOnePageCheck(row));
    const wholeSite = siteRows.length > 0;
    const rows = wholeSite ? siteRows : allRows;
    const latest = newest(rows);
    if (newest(allRows) > (latestByHost.get(host) || "")) latestByHost.set(host, newest(allRows));
    const current = bestPageByHost.get(host);
    if (!current || (wholeSite && !current.wholeSite) || (wholeSite === current.wholeSite && latest > current.latest)) {
      bestPageByHost.set(host, { key, rows, latest, wholeSite });
    }
  }

  /** @type {Map<string, string>} */
  const nextCheckByHost = new Map();
  for (const schedule of schedules) {
    if (schedule.status && schedule.status !== "active") continue;
    const host = bareHost(schedule.targetUrl || schedule.target_url || "");
    const next = schedule.nextRunAt || schedule.next_run_at || "";
    const known = nextCheckByHost.get(host);
    if (host && next && (known === undefined || next < known)) {
      nextCheckByHost.set(host, next);
    }
  }

  return [...bestPageByHost.entries()]
    .map(([host, { rows }]) => {
      const points = [...rows]
        .sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt)))
        .map((row) => ({
          score: numberOr(row.score),
          issues: numberOr(row.totalFindings),
          createdAt: row.createdAt,
          reportPath: row.reportPath
        }));
      const first = points[0];
      const last = points[points.length - 1];
      return {
        host,
        url: rows[0].url,
        points,
        checks: points.length,
        scoreNow: last.score,
        scoreChange: last.score - first.score,
        issuesNow: last.issues,
        issuesChange: last.issues - first.issues,
        since: first.createdAt,
        latestAt: latestByHost.get(host) || "",
        reportPath: [...points].reverse().find((point) => point.reportPath)?.reportPath || "",
        nextCheckAt: nextCheckByHost.get(host) || ""
      };
    })
    .sort((a, b) => String(b.latestAt).localeCompare(String(a.latestAt)));
}

/** @param {{ host: string, latestAt: string }[]} progress
 * @param {{ host: string, revoked_at?: string | null }[]} claims every claim the account has had
 * @returns {Set<string>} the bare hosts the owner removed: no live claim, and not audited since the removal. Their
 * reports are kept, but they are no longer one of the account's sites. */
export function removedHosts(progress, claims) {
  /** @type {Map<string, string>} */
  const removedAt = new Map();
  const live = new Set();
  for (const claim of claims) {
    const host = bareHost(`https://${claim.host}`);
    if (!claim.revoked_at) live.add(host);
    else if (claim.revoked_at > (removedAt.get(host) || "")) removedAt.set(host, claim.revoked_at);
  }
  for (const host of live) removedAt.delete(host);
  for (const site of progress) if (site.latestAt > (removedAt.get(site.host) || "~")) removedAt.delete(site.host);
  return new Set(removedAt.keys());
}

/** @template {{ id: string, createdAt?: string | null }} S
 * @param {S[]} schedules the account's active weekly checks
 * @param {number} limit
 * @returns {(S & { overLimit?: true })[]} the same checks, with those past the plan's limit marked. The worker runs
 * the oldest schedules up to the limit and skips the rest (scheduleWithinPlan), so the newest ones are the marked ones.
 */
export function markOverLimit(schedules, limit) {
  /** @param {S} schedule */
  const key = (schedule) => `${schedule.createdAt || ""} ${schedule.id}`;
  const over = new Set([...schedules].sort((a, b) => (key(a) < key(b) ? -1 : 1)).slice(limit));
  return schedules.map((schedule) => (over.has(schedule) ? { ...schedule, overLimit: true } : schedule));
}

/** @template {{ host: string, nextCheckAt: string }} P
 * @param {P[]} progress
 * @param {{ overLimit?: boolean, targetUrl?: string | null }[]} schedules as markOverLimit returns them
 * @returns {(P & { paused?: true })[]} the sites, with those whose every weekly check is over the limit marked paused
 * and given no next check date */
export function withoutPausedDates(progress, schedules) {
  /** @param {boolean} over */
  const hosts = (over) =>
    new Set(schedules.filter((s) => Boolean(s.overLimit) === over).map((s) => bareHost(s.targetUrl || "")));
  const running = hosts(false);
  const paused = hosts(true);
  return progress.map((site) =>
    paused.has(site.host) && !running.has(site.host) ? { ...site, nextCheckAt: "", paused: true } : site
  );
}

const DAY_MS = 86_400_000;
const WEEK_MS = 7 * DAY_MS;
const WEEKS = 52;

/** @param {number} ms */
function mondayOf(ms) {
  const date = new Date(ms);
  return Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate() - ((date.getUTCDay() + 6) % 7));
}

/** @param {{ createdAt: string, score: number }[]} [points] @param {number} [now]
 * @returns {{ weeklyFrom: string, weekly: (number | null)[] }} the last score of each week, oldest first, for the
 * 52 weeks ending this one. A week with no check is null. */
export function weeklyScores(points = [], now = Date.now()) {
  const thisWeek = mondayOf(now);
  /** @type {(number | null)[]} */
  const weekly = Array(WEEKS).fill(null);
  for (const point of points) {
    const at = Date.parse(point.createdAt);
    if (!Number.isFinite(at)) continue;
    const index = WEEKS - 1 - Math.round((thisWeek - mondayOf(at)) / WEEK_MS);
    if (index >= 0 && index < WEEKS) weekly[index] = point.score;
  }
  return { weeklyFrom: new Date(thisWeek - (WEEKS - 1) * WEEK_MS).toISOString().slice(0, 10), weekly };
}

/** @param {unknown} value */
const countOrNull = (value) =>
  Number.isFinite(Number(value)) && value !== null && value !== "" ? Number(value) : null;

/** @template {{ points?: { createdAt: string, score: number }[] }} S
 * @param {S} site @param {HomeSummary} [summary] @param {number} [now]
 * @returns a site's progress with what Home shows beside it, read from its latest report's stored summary.
 * Fields the summary doesn't hold (reports saved before they were stored) are null, never zero. `toFixBefore` is the
 * problem count at the check before, stored with the latest report's digest (or its backfill), so Home's
 * "To fix" change counts problems, like the figure beside it, and never page instances. */
export function homeSiteFields(site, summary = {}, now = Date.now()) {
  /** @type {HomeDigest} */
  const home = summary.home || {};
  const points = site.points || [];
  const twoChecks = points.length > 1;
  return {
    ...site,
    toFix: countOrNull(home.toFix),
    toFixBefore: twoChecks ? countOrNull(home.toFixBefore) : null,
    fixNext: Array.isArray(home.fixNext) ? home.fixNext : null,
    scorePrev: points.length > 1 ? points[points.length - 2].score : null,
    pagesNow: countOrNull(summary.pagesScanned),
    critical: countOrNull(summary.critical),
    warnings: countOrNull(summary.warnings),
    notices: countOrNull(summary.notices),
    ...weeklyScores(site.points, now),
    pageStates: home.pageStates || null,
    changes: home.changes || null,
    topLosers: home.topLosers || null
  };
}
