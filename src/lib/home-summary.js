const DAY = 86400000;

/** @param {{ toFix?: number | null, issuesNow?: number | null } | null | undefined} site */
export const toFixOf = (site) => Number(site?.toFix ?? site?.issuesNow) || 0;

/** @param {unknown} value */
function time(value) {
  const at = new Date(/** @type {string} */ (value)).getTime();
  return Number.isFinite(at) ? at : NaN;
}

/** @param {Array<{ points?: Array<{ score: number, createdAt: string }> }>} sites
 * @param {number} at
 */
function averageAt(sites, at) {
  const scores = [];
  for (const site of sites) {
    let latest = null;
    for (const point of site.points || []) {
      const when = time(point.createdAt);
      if (when <= at && Number.isFinite(Number(point.score))) latest = Number(point.score);
    }
    if (latest != null) scores.push(latest);
  }
  if (!scores.length) return null;
  return Math.round((scores.reduce((sum, score) => sum + score, 0) / scores.length) * 10) / 10;
}

/** @param {Array<{ points?: Array<{ createdAt: string }> }>} sites
 * @returns {number} the time of the newest check on any site, or NaN when there is none.
 */
export function lastCheckTime(sites) {
  const times = sites.flatMap((site) => (site.points || []).map((point) => time(point.createdAt)));
  const known = times.filter(Number.isFinite);
  return known.length ? Math.max(...known) : NaN;
}

/** @param {Array<{ points?: Array<{ score: number, createdAt: string }> }>} sites
 * @param {{ weeks: number, now?: number, offsetWeeks?: number }} options
 * @returns {Array<{ at: number, value: number }>} one point a week, the last one on the newest check (never past
 * it), so the chart ends on the same day as every report and the site chart.
 */
export function weeklyAverage(sites, { weeks, now = Date.now(), offsetWeeks = 0 }) {
  const last = lastCheckTime(sites);
  const end = (Number.isFinite(last) && last < now ? last : now) - offsetWeeks * 7 * DAY;
  const out = [];
  for (let index = weeks; index >= 0; index -= 1) {
    const at = end - index * 7 * DAY;
    const value = averageAt(sites, at);
    if (value != null) out.push({ at, value });
  }
  return out;
}

/** @param {Array<{ points?: Array<unknown> }>} sites
 * @returns {number} how many checks the most-checked site has: the one count every "first check", "one check so far"
 * and "since the last check" line on Home reads, so they can't disagree.
 */
export function checkCount(sites) {
  return sites.reduce((most, site) => Math.max(most, (site.points || []).length), 0);
}

/** @param {Array<{ points?: Array<{ score: number, createdAt: string }> }>} sites
 * @param {{ weeks: number, now?: number }} options
 * @returns {Array<{ at: number, value: number }>} the weekly average, or the average at each check when every check
 * falls inside one week, so a site checked twice always has a line to draw.
 */
export function scoreSeries(sites, { weeks, now = Date.now() }) {
  const weekly = weeklyAverage(sites, { weeks, now });
  if (weekly.length > 1 || checkCount(sites) < 2) return weekly;
  const start = now - weeks * 7 * DAY;
  const times = [...new Set(sites.flatMap((site) => (site.points || []).map((point) => time(point.createdAt))))]
    .filter((at) => Number.isFinite(at) && at >= start && at <= now)
    .sort((a, b) => a - b);
  const byCheck = [];
  for (const at of times) {
    const value = averageAt(sites, at);
    if (value != null) byCheck.push({ at, value });
  }
  return byCheck.length > 1 ? byCheck : weekly;
}

/** @param {Array<{ at: number }>} series
 * @param {number} weeks
 * @param {(value: number) => string} formatDay
 * @returns {string} "over 12 weeks" only when the data really spans the range; otherwise "since 15 Dec", the day the
 * data starts, so a span is never longer than the checks behind it.
 */
export function periodPhrase(series, weeks, formatDay) {
  if (series.length < 2) return "";
  const span = series[series.length - 1].at - series[0].at;
  if (span >= weeks * 7 * DAY - DAY) return weeks === 52 ? "over the year" : `over ${weeks} weeks`;
  return `since ${formatDay(series[0].at)}`;
}

/** @param {Array<{ host: string, points?: Array<{ score: number, issues?: number, createdAt: string }> }>} sites
 */
export function sinceLastCheck(sites) {
  return sites
    .filter((site) => (site.points || []).length > 1)
    .map((site) => {
      const points = site.points || [];
      const last = points[points.length - 1];
      const before = points[points.length - 2];
      return {
        host: site.host,
        at: last.createdAt,
        score: Number(last.score) - Number(before.score),
        problems: Number(last.issues || 0) - Number(before.issues || 0)
      };
    })
    .sort((a, b) => a.score - b.score || String(b.at).localeCompare(String(a.at)));
}

/** @param {{ scorePrev?: number | null, scoreNow?: number, points?: Array<{ score: number, createdAt?: string }> }} site
 * @returns {number | null} the score change since the check before the latest: what Home, Sites, a site's page and
 * Clients all call "Change". Null for a site with one check.
 */
export function lastCheckChange(site) {
  const points = site?.points || [];
  const prev = site?.scorePrev ?? points.at(-2)?.score;
  if (prev == null) return null;
  const now = Number(site?.scoreNow ?? points.at(-1)?.score);
  return Number.isFinite(now) ? Math.round(now - Number(prev)) : null;
}

const pts = (value) => `${value} ${value === 1 ? "point" : "points"}`;
const many = (value, word) => `${value.toLocaleString("en-GB")} ${word}${value === 1 ? "" : "s"}`;

/** @param {Array<{ host: string, scorePrev?: number | null, scoreNow?: number, points?: Array<{ score: number }> }>} sites
 * @returns {Array<{ host: string, drop: number }>}
 */
export function fallingSites(sites) {
  return sites
    .map((site) => {
      const points = site.points || [];
      const now = Number(site.scoreNow ?? points.at(-1)?.score);
      const prev = site.scorePrev ?? points.at(-2)?.score;
      if (prev == null || !Number.isFinite(now)) return null;
      return { host: site.host, drop: Math.round(Number(prev) - now) };
    })
    .filter((site) => site != null && site.drop > 0)
    .sort((a, b) => b.drop - a.drop || a.host.localeCompare(b.host));
}

/** @param {{ now: number | null, before: number | null, checks: number, sites: number, period: string, recent?: boolean, problems: number, falling: Array<{ host: string, drop: number }>, reasonFor?: (host: string) => string }} input
 * @returns {{ lead: string, rest: string }}
 */
export function homeTitle({ now, before, checks, sites, period, problems, falling, reasonFor = () => "" }) {
  if (now == null) return { lead: "Home", rest: "" };
  const value = Math.round(now);
  const counts = `${sites > 1 ? `${many(sites, "site")}, ` : ""}${problems.toLocaleString("en-GB")} to fix.`;
  if (checks <= 1)
    return { lead: "Your first check is done.", rest: `Score ${value}, ${problems.toLocaleString("en-GB")} to fix.` };
  const change = before == null ? null : Math.round(now - before);
  const subject = sites > 1 ? "Average" : "Score";
  const trend =
    change == null
      ? `${subject} ${value}`
      : change > 0
        ? `${subject} up ${pts(change)} ${period}`
        : change < 0
          ? `${subject} down ${pts(-change)} ${period}`
          : `${subject} held at ${value} ${period}`;
  if (falling.length) {
    const [worst, ...others] = falling;
    const when = "since the last check";
    const more = others.length ? `${many(others.length, "other site")} fell too. ` : "";
    const reason = reasonFor(worst.host);
    return {
      lead: `${worst.host} fell ${pts(worst.drop)} ${when}.`,
      rest: reason ? `${reason}${more ? ` ${more.trim()}` : ""}` : `${more}${trend}.`
    };
  }
  if (change == null) return { lead: `${trend}.`, rest: counts };
  const lead =
    change > 0
      ? `${sites > 1 ? "Scores are" : "Your score is"} up ${pts(change)} ${period}.`
      : change < 0
        ? `${sites > 1 ? "Scores fell" : "Your score fell"} ${pts(-change)} ${period}.`
        : `${sites > 1 ? "Scores held" : "Your score held"} at ${value} ${period}.`;
  return { lead, rest: counts };
}

/** @param {Array<{ host: string, nextCheckAt?: string }>} sites
 * @param {(value: string) => string} formatDay
 */
export function nextCheckLine(sites, formatDay) {
  const dated = sites.filter((site) => site.nextCheckAt);
  if (!dated.length) return "";
  const days = new Map();
  for (const site of dated) {
    const day = formatDay(site.nextCheckAt);
    days.set(day, [...(days.get(day) || []), site]);
  }
  const ordered = [...days.entries()].sort((a, b) =>
    String(a[1][0].nextCheckAt).localeCompare(String(b[1][0].nextCheckAt))
  );
  if (ordered.length === 1) {
    const [[day, group]] = ordered;
    if (sites.length === 1) return `Next check ${day}`;
    return group.length === sites.length
      ? `Next check ${day} for all sites`
      : `Next check ${day} for ${many(group.length, "site")}`;
  }
  const [[day, group]] = ordered;
  return `Next check ${day} for ${group.length === 1 ? group[0].host : many(group.length, "site")}, then ${ordered[1][0]}`;
}

const bare = (host) =>
  String(host || "")
    .toLowerCase()
    .replace(/^www\./, "");

/** @typedef {{ item: any, count: number, hosts: string[], rank?: number }} HomeFix */

/** @param {Array<{ host: string, reportPath?: string, fixNext?: Array<{ title: string, severity: string, issueId?: string, points?: number | null }> | null }>} sites
 * @param {HomeFix[]} [fallback] repair items, used only for sites whose newest report has no stored list.
 * @returns {HomeFix[]} each site's newest report's To fix list in the report's own order, so Home's Fix next never
 * names a problem that report doesn't.
 */
export function fixNextFrom(sites, fallback = []) {
  const listed = sites.filter((site) => Array.isArray(site.fixNext));
  const covered = new Set(listed.map((site) => bare(site.host)));
  const fromReports = listed.flatMap((site) =>
    (site.fixNext || []).map((fix, rank) => ({
      item: {
        id: `${site.host}:${fix.title}`,
        title: fix.title,
        severity: fix.severity,
        points: fix.points ?? null,
        issueId: fix.issueId || "",
        reportPath: site.reportPath || "",
        targetHost: site.host
      },
      count: 1,
      hosts: [site.host],
      rank
    }))
  );
  const rest = fallback.filter((fix) => !fix.hosts.some((host) => covered.has(bare(host))));
  return [...fromReports, ...rest];
}
