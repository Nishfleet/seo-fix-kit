export const TREND_MAX_KEYWORDS = 5;
export const TREND_RANGES = Object.freeze([
  { years: 2, label: "2 years" },
  { years: 5, label: "5 years" },
  { years: 0, label: "All" }
]);
const MONTH_NAMES = "Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split(" ");

/** @param {number} year
 * @param {number} month */
const monthKey = (year, month) => `${year}-${String(month).padStart(2, "0")}`;

/** @param {unknown} series */
export function monthPoints(series) {
  /** @type {Map<string, number>} */
  const out = new Map();
  for (const row of Array.isArray(series)
    ? /** @type {Array<{ year?: unknown, month?: unknown, count?: unknown } | null>} @description monthly volume rows */ (
        series
      )
    : []) {
    const year = Number(row?.year);
    const month = Number(row?.month);
    const volume = Number(row?.count);
    if (!Number.isInteger(year) || year < 2000 || !(month >= 1 && month <= 12)) continue;
    if (!Number.isFinite(volume) || volume < 0) continue;
    out.set(monthKey(year, month), Math.round(volume));
  }
  return [...out.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([month, volume]) => ({ month, volume }));
}

/** @param {string} first
 * @param {string} last */
export function monthRange(first, last) {
  const months = [];
  let [year, month] = first.split("-").map(Number);
  const [endYear, endMonth] = last.split("-").map(Number);
  while (year < endYear || (year === endYear && month <= endMonth)) {
    months.push(monthKey(year, month));
    month += 1;
    if (month > 12) {
      month = 1;
      year += 1;
    }
  }
  return months;
}

/** @param {string} key */
export const monthLabel = (key) => {
  const [year, month] = String(key).split("-").map(Number);
  return `${MONTH_NAMES[month - 1]} ${year}`;
};

/** @param {Map<string, number>} byMonth
 * @param {string[]} months */
function yearOverYear(byMonth, months) {
  const recent = months.slice(-3);
  const before = recent.map((key) => {
    const [year, month] = key.split("-").map(Number);
    return monthKey(year - 1, month);
  });
  const now = recent.map((key) => byMonth.get(key));
  const then = before.map((key) => byMonth.get(key));
  if (now.some((value) => value === undefined) || then.some((value) => value === undefined)) return null;
  const recentTotal = /** @type {number[]} @description missing months returned above */ (now);
  const earlierTotal = /** @type {number[]} @description missing months returned above */ (then);
  const total = earlierTotal.reduce((sum, value) => sum + value, 0);
  if (!total) return null;
  return Math.round((recentTotal.reduce((sum, value) => sum + value, 0) / total - 1) * 100);
}

/** @param {Map<string, number>} byMonth */
function peakMonth(byMonth) {
  const totals = Array.from({ length: 12 }, () => ({ sum: 0, count: 0 }));
  for (const [key, value] of byMonth) {
    const month = Number(key.slice(5, 7));
    totals[month - 1].sum += value;
    totals[month - 1].count += 1;
  }
  if (totals.some((slot) => slot.count === 0)) return null;
  const averages = totals.map((slot) => slot.sum / slot.count);
  const best = Math.max(...averages);
  return best > 0 ? MONTH_NAMES[averages.indexOf(best)] : null;
}

export const TREND_SOURCE_LABELS = {
  google_ads: "Google Ads",
  dataforseo: "DataForSEO",
  bing: "Microsoft Advertising"
};

/** @param {{ keywords?: string[], volumes?: Record<string, { month: string, volume: number }[]>, sources?: Record<string, string>, positions?: { keyword: string, month: string, position: number }[], years?: number, now?: number }} [input] */
export function buildKeywordTrends({
  keywords = [],
  volumes = {},
  sources = {},
  positions = [],
  years = 0,
  now = Date.now()
} = {}) {
  const wanted = [...new Set(keywords.map((keyword) => String(keyword).toLowerCase()))].slice(0, TREND_MAX_KEYWORDS);
  const today = new Date(now);
  const last = monthKey(today.getUTCFullYear(), today.getUTCMonth() + 1);
  const floor = years > 0 ? monthKey(today.getUTCFullYear() - years, today.getUTCMonth() + 1) : "";
  const volumeBy = new Map(
    wanted.map((keyword) => [
      keyword,
      new Map(
        (volumes[keyword] || [])
          .filter((row) => row.month >= floor && row.month <= last)
          .map((row) => [row.month, row.volume])
      )
    ])
  );
  const positionBy = new Map(
    wanted.map((keyword) => [
      keyword,
      /** @type {Map<string, number>} @description filled from the positions below */ (new Map())
    ])
  );
  for (const row of positions) {
    const map = positionBy.get(String(row.keyword).toLowerCase());
    if (map && row.month >= floor && row.month <= last && row.position > 0) map.set(row.month, row.position);
  }
  const seen = [...volumeBy.values(), ...positionBy.values()].flatMap((map) => [...map.keys()]).sort();
  if (!seen.length) return { status: "empty", keywords: wanted, months: [], series: [], scale: 0 };
  const months = monthRange(seen[0], /** @type {string} @description the list is not empty */ (seen.at(-1)));
  const scale = Math.max(0, ...[...volumeBy.values()].flatMap((map) => [...map.values()]));
  return {
    status: "ready",
    keywords: wanted,
    months,
    scale,
    series: wanted.map((keyword) => {
      const byMonth = /** @type {Map<string, number>} @description every wanted keyword has one */ (
        volumeBy.get(keyword)
      );
      /** @param {string} key */
      const volumeOf = (key) => /** @type {number} @description only read after has() */ (byMonth.get(key));
      const ranks = /** @type {Map<string, number>} @description every wanted keyword has one */ (
        positionBy.get(keyword)
      );
      return {
        keyword,
        source: byMonth.size ? sources[keyword] || null : null,
        interest: months.map((key) =>
          byMonth.has(key) ? (scale ? Math.round((volumeOf(key) / scale) * 100) : 0) : null
        ),
        volume: months.map((key) => (byMonth.has(key) ? byMonth.get(key) : null)),
        position: months.map((key) => (ranks.has(key) ? ranks.get(key) : null)),
        monthsOfData: byMonth.size,
        yearOverYear: yearOverYear(
          byMonth,
          months.filter((key) => byMonth.has(key))
        ),
        peakMonth: peakMonth(byMonth)
      };
    })
  };
}
