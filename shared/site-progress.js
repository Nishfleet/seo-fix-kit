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
