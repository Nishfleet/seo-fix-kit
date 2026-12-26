export const RANK_RANGES = [
  { days: 30, label: "30 days" },
  { days: 90, label: "90 days" },
  { days: 365, label: "12 months" }
];

const DAY_MS = 86_400_000;
export const HISTORY_POINTS = 52;

/** @typedef {[day: string, position: number]} HistoryPoint */

/** @param {Array<{ keyword?: unknown, checked_at?: unknown, checkedAt?: unknown, position?: unknown }>} [rows]
 * @param {unknown[]} [keywords]
 * @returns {Map<string, HistoryPoint[]>} */
export function keywordHistories(rows = [], keywords = []) {
  const wanted = new Set(keywords.map((keyword) => String(keyword).toLowerCase()));
  /** @type {Map<string, Map<string, { at: string, position: number }>>} */
  const byKeyword = new Map();
  for (const row of rows) {
    const keyword = String(row.keyword || "").toLowerCase();
    if (wanted.size && !wanted.has(keyword)) continue;
    const at = String(row.checked_at || row.checkedAt || "");
    const day = at.slice(0, 10);
    if (!day) continue;
    const days = byKeyword.get(keyword) || new Map();
    const seen = days.get(day);
    if (!seen || at >= seen.at) days.set(day, { at, position: Math.max(0, Number(row.position) || 0) });
    byKeyword.set(keyword, days);
  }
  return new Map(
    [...byKeyword].map(([keyword, days]) => [
      keyword,
      [...days]
        .map(([day, point]) => /** @type {HistoryPoint} @description a day and its position */ ([day, point.position]))
        .sort(([a], [b]) => a.localeCompare(b))
        .slice(-HISTORY_POINTS)
    ])
  );
}

/** @param {HistoryPoint[]} [history]
 * @param {string} [currentDay] */
export function previousPosition(history = [], currentDay = "") {
  const before = currentDay ? history.filter(([day]) => day < currentDay) : history.slice(0, -1);
  return before.length ? before[before.length - 1][1] : null;
}

/** @param {unknown} position
 * @param {unknown} previous */
export function positionChange(position, previous) {
  if (previous === null || previous === undefined) return null;
  const now = Number(position) || 0;
  const before = Number(previous) || 0;
  if (!now && !before) return 0;
  if (!before) return "new";
  if (!now) return "lost";
  return before - now;
}

/** @param {HistoryPoint[]} history
 * @param {number} from
 * @param {number} to */
function latestIn(history, from, to) {
  let found;
  for (const [day, position] of history) {
    const at = Date.parse(day);
    if (at > from && at <= to) found = position;
  }
  return found;
}

/** @param {Array<{ history?: HistoryPoint[] }>} keywords
 * @param {number} from
 * @param {number} to */
function periodStats(keywords, from, to) {
  const positions = keywords.map((row) => latestIn(row.history || [], from, to)).filter((value) => value !== undefined);
  if (!positions.length) return null;
  const ranked = positions.filter((value) => value > 0);
  return {
    checked: positions.length,
    ranked: ranked.length,
    top3: ranked.filter((value) => value <= 3).length,
    top10: ranked.filter((value) => value <= 10).length,
    average: ranked.length
      ? Math.round((ranked.reduce((sum, value) => sum + value, 0) / ranked.length) * 10) / 10
      : null
  };
}

/** @param {Array<{ history?: HistoryPoint[] }>} [keywords]
 * @param {number} [days]
 * @param {number} [now] */
export function rangeComparison(keywords = [], days = 30, now = Date.now()) {
  const end = now;
  const start = end - days * DAY_MS;
  return { current: periodStats(keywords, start, end), previous: periodStats(keywords, start - days * DAY_MS, start) };
}
