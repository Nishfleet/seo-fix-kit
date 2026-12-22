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

/** @param {Array<{ points?: Array<{ score: number, createdAt: string }> }>} sites
 * @param {{ weeks: number, now?: number, offsetWeeks?: number }} options
 * @returns {Array<{ at: number, value: number }>}
 */
export function weeklyAverage(sites, { weeks, now = Date.now(), offsetWeeks = 0 }) {
  const end = now - offsetWeeks * 7 * DAY;
  const out = [];
  for (let index = weeks; index >= 0; index -= 1) {
    const at = end - index * 7 * DAY;
    const value = averageAt(sites, at);
    if (value != null) out.push({ at, value });
  }
  return out;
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

/** @param {{ now: number | null, before: number | null, sites: number, period: string, recent: boolean, problems: number, falling: Array<{ host: string, drop: number }>, reasonFor?: (host: string) => string }} input
 * @returns {{ lead: string, rest: string }}
 */
export function homeTitle({ now, before, sites, period, recent, problems, falling, reasonFor = () => "" }) {
  if (now == null) return { lead: "Home", rest: "" };
  const value = Math.round(now);
  const counts = `${sites > 1 ? `${many(sites, "site")}, ` : ""}${problems.toLocaleString("en-GB")} to fix.`;
  if (before == null)
    return { lead: "Your first check is done.", rest: `Score ${value}, ${problems.toLocaleString("en-GB")} to fix.` };
  const change = Math.round(now - before);
  const subject = sites > 1 ? "Average" : "Score";
  const trend =
    change > 0
      ? `${subject} up ${pts(change)} ${period}`
      : change < 0
        ? `${subject} down ${pts(-change)} ${period}`
        : `${subject} held at ${value} ${period}`;
  if (falling.length) {
    const [worst, ...others] = falling;
    const when = recent ? "this week" : "at the last check";
    const more = others.length ? `${many(others.length, "other site")} fell too. ` : "";
    const reason = reasonFor(worst.host);
    return {
      lead: `${worst.host} fell ${pts(worst.drop)} ${when}.`,
      rest: reason ? `${reason}${more ? ` ${more.trim()}` : ""}` : `${more}${trend}.`
    };
  }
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
