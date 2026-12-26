import { clickShare } from "./serp-insights.js";

const DAY_MS = 86_400_000;
/** @param {number} value */
const round = (value) => Math.round(value * 10) / 10;

/** @typedef {import("./rank-history.js").HistoryPoint} HistoryPoint */

/** @param {Array<{ history?: HistoryPoint[] }>} [keywords]
 * @param {{ depth?: number | string }} [options] */
export function rankTrend(keywords = [], { depth = 10 } = {}) {
  const histories = keywords
    .map((row) => (row?.history || []).filter(([day]) => /^\d{4}-\d{2}-\d{2}$/.test(String(day || ""))))
    .filter((history) => history.length);
  const days = [...new Set(histories.flatMap((history) => history.map(([day]) => day)))].sort();
  const deepest = Math.max(10, Number(depth) || 10, ...histories.flat().map(([, position]) => Number(position) || 0));
  const unranked = deepest + 1;
  const best = clickShare(1);
  return days.map((day) => {
    const positions = [];
    for (const history of histories) {
      let latest;
      for (const [seen, position] of history) {
        if (seen > day) break;
        latest = Math.max(0, Number(position) || 0);
      }
      if (latest !== undefined) positions.push(latest);
    }
    const ranked = positions.filter((position) => position > 0);
    return {
      day,
      checked: positions.length,
      visibility: round(
        (positions.reduce((sum, position) => sum + clickShare(position), 0) / (positions.length * best)) * 100
      ),
      average: round(positions.reduce((sum, position) => sum + (position || unranked), 0) / positions.length),
      top3: ranked.filter((position) => position <= 3).length,
      top10: ranked.filter((position) => position <= 10).length,
      top20: ranked.filter((position) => position <= 20).length
    };
  });
}

/** @template {{ day: string }} T
 * @param {T[]} [points]
 * @param {number} [days]
 * @param {number} [now] */
export function trendWithin(points = [], days = 30, now = Date.now()) {
  const from = new Date(now - days * DAY_MS).toISOString().slice(0, 10);
  const inside = points.filter((point) => point.day >= from);
  const before = points.filter((point) => point.day < from).at(-1);
  return before && inside[0]?.day !== from ? [{ ...before, day: from }, ...inside] : inside;
}
