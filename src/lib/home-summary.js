import { forCount } from "../../shared/for-count.js";
const DAY = 86400000;

/** @description How many checks a site needs before Home, Sites and a site's page draw its score line. */
export const TREND_CHECKS = 3;

/** @description How many problems a Fix next card lists, on Home and on a site's page. */
export const FIX_NEXT_ROWS = 5;

/** @param {any[]} fixes in fix order, each with its score gain in points (or none)
 * @returns {any[]} the Fix next rows: those with a known score gain first, then the rest in fix order, always up to
 * FIX_NEXT_ROWS while the report has that many problems
 */
export function fixNextRows(fixes) {
  const scored = fixes.filter((fix) => Number(fix.points) > 0);
  const unscored = fixes.filter((fix) => !(Number(fix.points) > 0));
  return [...scored, ...unscored].slice(0, FIX_NEXT_ROWS);
}

/** @param {number} checks
 * @returns {string} the one line every screen shows where a score line will be: what there is so far and the rule
 * (a line from the third check), worded the same on Home, a first check and a site's page.
 */
export function trendWait(checks) {
  if (checks <= 1) return "One check so far. The trend line shows from the third check.";
  if (checks === 2) return "Two checks so far. The trend line shows from the third check.";
  return "The trend line shows from the third check.";
}

/** @param {{ toFix?: number | null, issuesNow?: number | null } | null | undefined} site */
export const toFixOf = (site) => Number(site?.toFix ?? site?.issuesNow) || 0;

/** @param {Array<{ toFix?: number | null, issuesNow?: number | null, toFixPending?: boolean }>} sites
 * @returns {number | null} problems to fix across the sites, or null while any site's report is still waiting to be
 * counted, so a total is never shown and then changed.
 */
export const toFixTotal = (sites) =>
  sites.some((site) => site.toFixPending) ? null : sites.reduce((sum, site) => sum + toFixOf(site), 0);

/** @param {{ toFix?: number | null, issuesNow?: number | null, toFixPending?: boolean } | null | undefined} site */
export const toFixText = (site) => (site?.toFixPending ? "–" : toFixOf(site).toLocaleString("en-GB"));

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
  const checks = checkCount(sites);
  if (weekly.length >= Math.min(TREND_CHECKS, checks) || checks < 2) return weekly;
  const start = now - weeks * 7 * DAY;
  const times = [...new Set(sites.flatMap((site) => (site.points || []).map((point) => time(point.createdAt))))]
    .filter((at) => Number.isFinite(at) && at >= start && at <= now)
    .sort((a, b) => a - b);
  const byCheck = [];
  for (const at of times) {
    const value = averageAt(sites, at);
    if (value != null) byCheck.push({ at, value });
  }
  return byCheck.length > weekly.length ? byCheck : weekly;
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
  if (span >= weeks * 7 * DAY - DAY)
    return weeks === 52 ? "over the year" : forCount(weeks, "over 1 week", `over ${weeks} weeks`);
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

/** @param {{ points?: Array<unknown>, toFix?: number | null, toFixBefore?: number | null, changes?: { brokeCount?: number, fixedCount?: number } | null }} site
 * @returns {number | null} how many more problems (or fewer, below 0) the site has than at the check before: the same
 * unit as its To fix count. Null when the count before isn't known, rather than a count of page instances.
 */
export function toFixChange(site) {
  if ((site?.points || []).length < 2 || site?.toFix == null) return null;
  if (site.toFixBefore != null) return Number(site.toFix) - Number(site.toFixBefore);
  const { brokeCount, fixedCount } = site.changes || {};
  return brokeCount != null && fixedCount != null ? Number(brokeCount) - Number(fixedCount) : null;
}

/** @param {Array<Parameters<typeof toFixChange>[0]>} sites
 * @returns {number | null} the change in problems to fix since the last check across every site checked twice, or
 * null when any of them has no count from before (a partial sum would mislead).
 */
export function toFixChangeTotal(sites) {
  const checked = sites.filter((site) => (site.points || []).length > 1);
  if (!checked.length) return null;
  let total = 0;
  for (const site of checked) {
    const change = toFixChange(site);
    if (change == null) return null;
    total += change;
  }
  return total;
}

/** @param {number | null} change the move since the check before the latest, or null when there is no check before
 * @param {{ first: string, since?: string }} words the line under the figure with no check before, and with a move
 * @returns {{ change: string, note: string }} the signed change and the line under a figure. A figure that did not move
 * reads "Same as the last check" with no change beside it, never "0 … since the last check", on Home and a site's page
 * alike.
 */
export function lastCheckFigure(change, { first, since = "since the last check" }) {
  if (change == null || !Number.isFinite(Number(change))) return { change: "", note: first };
  const value = Number(change);
  if (value === 0) return { change: "", note: "Same as the last check" };
  return { change: value > 0 ? `+${value}` : `−${-value}`, note: since };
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
  const toFix = problems == null ? "" : `${problems.toLocaleString("en-GB")} to fix`;
  const counts =
    [sites > 1 ? many(sites, "site") : "", toFix].filter(Boolean).join(", ") + (sites > 1 || toFix ? "." : "");
  if (checks <= 1)
    return { lead: "Your first check is done.", rest: `${[`Score ${value}`, toFix].filter(Boolean).join(", ")}.` };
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
    const more = others.length ? `${many(others.length, "other site")} fell too.` : "";
    return {
      lead: `${worst.host} fell ${others.length ? "most " : ""}at the last check.`,
      rest: [reasonFor(worst.host), more].filter(Boolean).join(" ")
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
 * @param {number} [paused] how many weekly checks are past the plan's limit
 * @returns {string} when the next checks run, then how many sites are paused and so have no date
 */
export function nextCheckLine(sites, formatDay, paused = 0) {
  const over = paused ? `${many(paused, "site")} paused, over your plan’s limit` : "";
  return [datedChecks(sites, formatDay), over].filter(Boolean).join(" · ");
}

/** @param {Array<{ host: string, nextCheckAt?: string }>} sites
 * @param {(value: string) => string} formatDay
 */
function datedChecks(sites, formatDay) {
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

const NO_RANK = 99;

/** @param {HomeFix[]} fixes
 * @param {(title: string) => string} keyOf groups one problem's titles ("... on /a", "... on /b") under one key.
 * @returns {Array<HomeFix & { rank: number, low: number, high: number }>} one entry per problem across every site,
 * counting every site that has it (from each report's whole To fix list, not its first five), ranked by the most
 * points it is worth on any site (the report's own scoreGain), then by how many sites have it, then by its place in
 * the reports. `low` and `high`
 * are the smallest and largest known gain, so a problem worth different points on different sites can say "up to".
 * When any problem has known points, problems without them are left out rather than listed as blanks.
 */
export function rankFixes(fixes, keyOf) {
  const groups = new Map();
  for (const fix of fixes) {
    const key = fix.item.title ? keyOf(fix.item.title) : fix.item.nextActionLabel || fix.item.id;
    const points = Number(fix.item.points) > 0 ? Number(fix.item.points) : 0;
    const group = groups.get(key);
    if (!group) {
      groups.set(key, { ...fix, hosts: [...fix.hosts], rank: fix.rank ?? NO_RANK, low: points, high: points });
      continue;
    }
    group.count += fix.count;
    group.rank = Math.min(group.rank, fix.rank ?? NO_RANK);
    for (const host of fix.hosts) if (!group.hosts.includes(host)) group.hosts.push(host);
    if (points > group.high) group.item = fix.item;
    if (points && (!group.low || points < group.low)) group.low = points;
    group.high = Math.max(group.high, points);
  }
  const ranked = [...groups.values()].sort(
    (a, b) => b.high - a.high || b.hosts.length - a.hosts.length || a.rank - b.rank
  );
  return ranked.some((group) => group.high > 0) ? ranked.filter((group) => group.high > 0) : ranked;
}
