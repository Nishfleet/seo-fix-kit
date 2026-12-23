import { bareHost } from "./url.js";

function pageKey(value = "") {
  try {
    const url = new URL(value);
    return `${url.hostname.toLowerCase().replace(/^www\./, "")}${url.pathname.replace(/\/$/, "") || "/"}`;
  } catch {
    return "";
  }
}

function numberOr(value, fallback = 0) {
  const number = Number(value);
  return Number.isFinite(number) ? number : fallback;
}

/** @returns {boolean} true for a one-page check. Each host follows the page series of its newest whole-site audit
 * and only falls back to one-page checks when it has none. An unknown page count (the report expired before counts
 * were stored) counts as whole-site. */
function isOnePageCheck(row) {
  const pages = Number(row.pagesScanned);
  return row.pagesScanned != null && Number.isFinite(pages) && pages <= 1;
}

const newest = (rows) => rows.reduce((max, row) => (row.createdAt > max ? row.createdAt : max), "");

export function buildSiteProgress(reports = [], schedules = [], { limit = 4 } = {}) {
  const byPage = new Map();
  for (const report of reports) {
    const key = pageKey(report.url);
    if (!key) continue;
    if (!byPage.has(key)) byPage.set(key, []);
    byPage.get(key).push(report);
  }

  const bestPageByHost = new Map();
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

  const nextCheckByHost = new Map();
  for (const schedule of schedules) {
    if (schedule.status && schedule.status !== "active") continue;
    const host = bareHost(schedule.targetUrl || schedule.target_url);
    const next = schedule.nextRunAt || schedule.next_run_at || "";
    if (host && next && (!nextCheckByHost.has(host) || next < nextCheckByHost.get(host))) {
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
    .sort((a, b) => String(b.latestAt).localeCompare(String(a.latestAt)))
    .slice(0, limit);
}

const DAY_MS = 86_400_000;
const WEEK_MS = 7 * DAY_MS;
const WEEKS = 52;

function mondayOf(ms) {
  const date = new Date(ms);
  return Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate() - ((date.getUTCDay() + 6) % 7));
}

/** @returns {{ weeklyFrom: string, weekly: (number | null)[] }} the last score of each week, oldest first, for the
 * 52 weeks ending this one. A week with no check is null. */
export function weeklyScores(points = [], now = Date.now()) {
  const thisWeek = mondayOf(now);
  const weekly = Array(WEEKS).fill(null);
  for (const point of points) {
    const at = Date.parse(point.createdAt);
    if (!Number.isFinite(at)) continue;
    const index = WEEKS - 1 - Math.round((thisWeek - mondayOf(at)) / WEEK_MS);
    if (index >= 0 && index < WEEKS) weekly[index] = point.score;
  }
  return { weeklyFrom: new Date(thisWeek - (WEEKS - 1) * WEEK_MS).toISOString().slice(0, 10), weekly };
}

const countOrNull = (value) =>
  Number.isFinite(Number(value)) && value !== null && value !== "" ? Number(value) : null;

/** @returns {object} a site's progress with what Home shows beside it, read from its latest report's stored summary.
 * Fields the summary doesn't hold (reports saved before they were stored) are null, never zero. `toFixBefore` is the
 * problem count at the check before, from the latest digest or else the previous report's own summary, so Home's
 * "To fix" change counts problems, like the figure beside it, and never page instances. */
export function homeSiteFields(site, summary = {}, now = Date.now(), previousSummary = null) {
  const home = summary.home || {};
  const twoChecks = (site.points?.length || 0) > 1;
  return {
    ...site,
    toFix: countOrNull(home.toFix),
    toFixBefore: twoChecks ? countOrNull(home.toFixBefore ?? previousSummary?.home?.toFix) : null,
    fixNext: Array.isArray(home.fixNext) ? home.fixNext : null,
    scorePrev: site.points?.length > 1 ? site.points.at(-2).score : null,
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
