const MIN_RANKED = 5;
const MIN_RANKED_WITHOUT_GSC = 10;
const MIN_GSC_DAYS = 28;

/** @typedef {{ keyword?: string, market?: string | null, checkedAt?: unknown, position?: unknown,
 *   aiSources?: string[] | null }} Snapshot */

/** @param {{ snapshots?: Snapshot[], domain?: string, aiDays?: Array<{ impressions?: unknown }> | null }} [input] */
export function googleAiExclusion({ snapshots = [], domain = "", aiDays = null } = {}) {
  if (!domain) return null;
  /** @type {Map<string, Snapshot>} */
  const latest = new Map();
  let cited = false;
  for (const row of snapshots) {
    if (!Array.isArray(row.aiSources)) continue;
    if (row.aiSources.includes(domain)) cited = true;
    const key = `${row.keyword}\u0000${row.market || ""}`;
    const seen = latest.get(key);
    if (!seen || String(row.checkedAt) > String(seen.checkedAt)) latest.set(key, row);
  }
  const ranked = [...latest.values()].filter(
    (row) =>
      /** @type {string[]} @description only rows with a list are kept */ (row.aiSources).length > 0 &&
      Number(row.position) >= 1 &&
      Number(row.position) <= 10
  );
  const days = /** @type {Array<{ impressions?: unknown }> | null} @description isArray narrows a list or null */ (
    Array.isArray(aiDays) ? aiDays : null
  );
  const gscImpressions = days ? days.reduce((sum, day) => sum + (Number(day.impressions) || 0), 0) : null;
  const gscZero = days ? days.length >= MIN_GSC_DAYS && gscImpressions === 0 : false;
  const enough = gscZero ? ranked.length >= MIN_RANKED : ranked.length >= MIN_RANKED_WITHOUT_GSC;
  const likely =
    !cited && enough && !(/** @type {number} @description no data compares as none */ (gscImpressions) > 0);
  return {
    likely,
    confidence: likely ? (gscZero ? "strong" : "possible") : null,
    rankedWithOverview: ranked.length,
    examples: ranked
      .sort((a, b) => Number(a.position) - Number(b.position))
      .slice(0, 3)
      .map((row) => ({ keyword: row.keyword, position: Number(row.position) })),
    gscDays: days ? days.length : 0,
    gscImpressions
  };
}
