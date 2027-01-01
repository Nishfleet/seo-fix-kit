import { forCount } from "./for-count.js";

const MONEY_KEYWORDS = 20;
const GAP_FLAG = 5;

/** @param {(number | null | undefined)[]} values */
const median = (values) => {
  const list = values
    .filter(
      /** @returns {value is number} */
      (value) => Number.isFinite(value)
    )
    .sort((a, b) => a - b);
  if (!list.length) return null;
  const middle = Math.floor(list.length / 2);
  return list.length % 2 ? list[middle] : Math.round((list[middle - 1] + list[middle]) / 2);
};

/** @typedef {{ domain?: string, authority?: number | null }} RankHit */
/** @typedef {{ keyword: string, top?: RankHit[] | null }} RankRow */
/** @typedef {{ status?: string, domain?: string, ownAuthority?: number | null, keywords?: RankRow[] | null }} AuthorityRankTracking */
/** @typedef {{ status?: string, rivals?: { name?: string, authority?: number | null }[] | null }} AuthorityGrid */
/** @typedef {{ keyword?: string, monthly?: number | null, volume?: number | null }} VolumeRow */

/** @param {{ rankTracking?: AuthorityRankTracking | null, grid?: AuthorityGrid | null, volumes?: VolumeRow[] | null }} input the report's rank checks, map grid and keyword volumes
 * @description The site's authority next to the median of the top 3 organic and map rivals for its money keywords, with the gap to close. */
export function authorityTarget({ rankTracking = null, grid = null, volumes = [] } = {}) {
  if (rankTracking?.status !== "ready") return null;
  const own = Number.isFinite(rankTracking.ownAuthority)
    ? /** @type {number} isFinite checked */ (rankTracking.ownAuthority)
    : null;
  const domain = String(rankTracking.domain || "");
  const volume = new Map(
    (volumes || []).map((row) => [String(row.keyword || "").toLowerCase(), Number(row.monthly ?? row.volume) || 0])
  );
  const keywords = [...(rankTracking.keywords || [])]
    .sort((a, b) => (volume.get(b.keyword.toLowerCase()) || 0) - (volume.get(a.keyword.toLowerCase()) || 0))
    .slice(0, MONEY_KEYWORDS);
  /** @type {Map<string, number>} */
  const organic = new Map();
  for (const row of keywords) {
    for (const hit of (row.top || []).filter((item) => item.domain && item.domain !== domain).slice(0, 3)) {
      const key = /** @type {string} the filter kept only truthy domains */ (hit.domain);
      if (Number.isFinite(hit.authority) && !organic.has(key))
        organic.set(key, /** @type {number} isFinite checked */ (hit.authority));
    }
  }
  const map = (grid?.status === "ready" ? grid.rivals || [] : [])
    .slice(0, 3)
    .filter((rival) => Number.isFinite(rival.authority))
    .map((rival) => ({ name: rival.name, authority: rival.authority }));
  const organicMedian = median([...organic.values()]);
  const mapMedian = median(map.map((row) => row.authority));
  const target = median([...organic.values(), ...map.map((row) => row.authority)]);
  if (target === null) return null;
  return {
    own,
    target,
    gap: own === null ? null : Math.max(0, target - own),
    organicMedian,
    mapMedian,
    keywords: keywords.length,
    organic: [...organic.entries()].slice(0, 10).map(([name, authority]) => ({ name, authority })),
    map
  };
}

/** @param {ReturnType<typeof authorityTarget>} target authorityTarget output
 * @description A finding when the site's authority trails its market by more than a few points. */
export function authorityTargetFindings(target) {
  if (!target || target.gap === null || target.gap < GAP_FLAG) return [];
  return [
    {
      type: "issue",
      severity: "notice",
      title: `Your site's authority is ${target.gap} ${forCount(target.gap, "point", "points")} below the businesses you compete with`,
      why: "Links are still how Google judges whether a site deserves the top results. If the sites above you for your money keywords have more authority than you, content alone rarely closes the gap.",
      evidence: `Your authority: ${target.own}. Median of the top 3 for your ${target.keywords} main ${forCount(target.keywords, "keyword", "keywords")}: ${target.target}${target.organicMedian !== null ? ` (organic results ${target.organicMedian}` : ""}${target.mapMedian !== null ? `${target.organicMedian !== null ? ", " : " ("}map pack ${target.mapMedian}` : ""}${target.organicMedian !== null || target.mapMedian !== null ? ")" : ""}.`,
      fix: "Aim for that number, not for the biggest site in your industry. Links from your own area move local rankings most: sponsor a local club, school or event, pitch local press, and join your chamber of commerce. Then win links from niche sites in your trade. The link opportunities list ranks prospects that way.",
      acceptance: `Your authority reaches ${target.target}, the median of the sites you compete with.`,
      source: "https://developers.google.com/search/docs/fundamentals/how-search-works",
      workType: "outreach",
      effort: "ongoing"
    }
  ];
}
