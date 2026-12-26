import { MONTHLY_DATA_BUDGET_USD } from "./spend-budget.js";

export const LIVE_COST_USD = Object.freeze({ dataforseo: 0.004, serper: 0.001, litescrape: 0.0003 });
/** @type {Readonly<Record<string, number | undefined>>} */
const LIVE_COST_BY_PROVIDER = LIVE_COST_USD;
export const QUEUED_PAGE_COST_USD = 0.0006;
export const DEEP_DEPTH = 100;
export const DAILY_DEPTH = 10;
export const WEEKLY_DEPTH = 10;
/** @param {number} depth */
export const queuedCost = (depth) => Number((Math.ceil(depth / 10) * QUEUED_PAGE_COST_USD).toFixed(6));
export const QUEUED_DEEP_COST_USD = queuedCost(DEEP_DEPTH);
export const QUEUED_DAILY_COST_USD = queuedCost(DAILY_DEPTH);
export const QUEUED_WEEKLY_COST_USD = queuedCost(WEEKLY_DEPTH);
export const RANK_SHARE = 0.7;
export const RANK_ADDON_DAILY = 500;
export const RANK_ADDON_USD = 10;
export const SEARCH_CONSOLE_MOVE = 3;
export const SEARCH_CONSOLE_CHECKS_PER_DAY = 10;
const WEEKS_PER_MONTH = 4.35;
const DAYS_PER_MONTH = 31;
/** @typedef {{ live: number, keywords: number, deep: number, daily: number }} RankCounts */

/** @type {Readonly<Record<string, RankCounts | undefined>>} */
const CEILINGS = Object.freeze({
  fix_pack: { live: 25, keywords: 100, deep: 0, daily: 0 },
  proof_monitoring: { live: 25, keywords: 300, deep: 0, daily: 100 },
  agency_workspace: { live: 50, keywords: 1000, deep: 0, daily: 250 },
  founder: { live: 50, keywords: 1000, deep: 0, daily: 250 }
});
const EMPTY = Object.freeze({ live: 0, keywords: 0, deep: 0, daily: 0, depth: 10, monthlyUsd: 0 });

/** @param {string} plan @param {{ dailyAddon?: boolean }} [options] */
export function rankCeiling(plan, { dailyAddon = false } = {}) {
  const base = CEILINGS[plan];
  if (!base) return null;
  if (!dailyAddon || !base.daily) return { ...base };
  const daily = Math.max(base.daily, RANK_ADDON_DAILY);
  return { ...base, daily, keywords: Math.max(base.keywords, daily) };
}

/** @param {string} plan @param {string} [provider] */
export function unitCosts(plan, provider = "dataforseo") {
  const weeks = plan === "fix_pack" ? 1 : WEEKS_PER_MONTH;
  const live = (LIVE_COST_BY_PROVIDER[provider] ?? LIVE_COST_USD.dataforseo) * weeks;
  if (provider !== "dataforseo") return { live, weekly: live };
  return {
    live,
    weekly: QUEUED_WEEKLY_COST_USD * weeks,
    deep: QUEUED_DEEP_COST_USD * weeks,
    daily: plan === "fix_pack" ? 0 : QUEUED_DAILY_COST_USD * DAYS_PER_MONTH
  };
}

/** @param {RankCounts} counts @param {{ live: number, weekly: number, deep?: number, daily?: number }} units */
export function rankCost(counts, units) {
  const weeklyOnly = Math.max(0, counts.keywords - Math.max(counts.live, counts.daily));
  return (
    counts.live * units.live +
    weeklyOnly * units.weekly +
    counts.deep * (units.deep || 0) +
    counts.daily * (units.daily || 0)
  );
}

/** @param {string} plan @param {{ budgetUsd?: number, provider?: string, dailyAddon?: boolean }} [options] */
export function rankPlan(
  plan,
  {
    budgetUsd = /** @type {Readonly<Record<string, number | undefined>>} */ (MONTHLY_DATA_BUDGET_USD)[plan],
    provider = "dataforseo",
    dailyAddon = false
  } = {}
) {
  const ceiling = rankCeiling(plan, { dailyAddon });
  const budget = Number(budgetUsd);
  if (!ceiling || !provider || !(budget > 0)) return { ...EMPTY };
  const units = unitCosts(plan, provider);
  const queued = provider === "dataforseo";
  const top = {
    live: queued ? ceiling.live : ceiling.keywords,
    keywords: ceiling.keywords,
    deep: queued ? ceiling.deep : 0,
    daily: queued && units.daily ? ceiling.daily : 0
  };
  const share = budget * RANK_SHARE + (dailyAddon && top.daily ? RANK_ADDON_USD : 0);
  /** @type {RankCounts} */
  const counts = { live: 0, keywords: 0, deep: 0, daily: 0 };
  const fits = () => rankCost(counts, units) <= share + 1e-9;
  /** @param {keyof RankCounts} field @param {boolean} alsoKeywords */
  const fill = (field, alsoKeywords) => {
    let low = counts[field];
    let high = top[field];
    while (low < high) {
      const mid = Math.ceil((low + high) / 2);
      const before = { ...counts };
      counts[field] = mid;
      if (alsoKeywords) counts.keywords = Math.max(before.keywords, mid);
      const ok = fits();
      Object.assign(counts, before);
      if (ok) low = mid;
      else high = mid - 1;
    }
    counts[field] = low;
    if (alsoKeywords) counts.keywords = Math.max(counts.keywords, low);
  };
  fill("live", true);
  fill("keywords", false);
  fill("daily", true);
  fill("deep", false);
  counts.deep = Math.min(counts.deep, counts.keywords);
  return { ...counts, depth: counts.deep ? DEEP_DEPTH : 10, monthlyUsd: Number(rankCost(counts, units).toFixed(4)) };
}
