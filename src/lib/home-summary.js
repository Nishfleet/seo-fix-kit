const DAY = 86400000;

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

/** @param {{ now: number | null, before: number | null, sites: number, since: string }} input
 */
export function homeTitle({ now, before, sites, since }) {
  if (now == null) return "Home";
  const subject = sites > 1 ? "Your average score" : "Your score";
  const value = Math.round(now);
  if (before == null) return `${subject} is ${value} after the first check`;
  const change = Math.round(now - before);
  if (change > 0) return `${subject} is up ${change} ${change === 1 ? "point" : "points"} since ${since}`;
  if (change < 0) return `${subject} fell ${-change} ${change === -1 ? "point" : "points"} since ${since}`;
  return `${subject} held at ${value} since ${since}`;
}
