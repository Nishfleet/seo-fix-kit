import { MONTHLY_DATA_BUDGET_USD } from "./spend-budget.js";

export const LIVE_COST_USD = Object.freeze({ dataforseo: 0.003, serper: 0.001 });
export const QUEUED_PAGE_COST_USD = 0.0006;
export const DEEP_DEPTH = 100;
export const DAILY_DEPTH = 30;
export const queuedCost = (depth) => Number((Math.ceil(depth / 10) * QUEUED_PAGE_COST_USD).toFixed(6));
export const QUEUED_DEEP_COST_USD = queuedCost(DEEP_DEPTH);
export const QUEUED_DAILY_COST_USD = queuedCost(DAILY_DEPTH);
export const RANK_SHARE = 0.7;
const SPLIT = Object.freeze({ weekly: 0.45, deep: 0.2, daily: 0.35 });
const WEEKS_PER_MONTH = 4.35;
const DAYS_PER_MONTH = 31;
const CEILINGS = Object.freeze({
  fix_pack: { keywords: 100, deep: 50, daily: 0 },
  proof_monitoring: { keywords: 1000, deep: 500, daily: 250 },
  agency_workspace: { keywords: 2000, deep: 1000, daily: 500 },
  founder: { keywords: 2000, deep: 1000, daily: 500 }
});

const fit = (usd, unitCost, ceiling) =>
  Number.isFinite(usd) ? Math.max(0, Math.min(ceiling, Math.floor(usd / unitCost + 1e-9))) : ceiling;

export function rankPlan(plan, { budgetUsd = MONTHLY_DATA_BUDGET_USD[plan], provider = "dataforseo" } = {}) {
  const ceiling = CEILINGS[plan];
  if (!ceiling || !provider || !(Number(budgetUsd) > 0))
    return { keywords: 0, deep: 0, daily: 0, depth: 10, monthlyUsd: 0 };
  const live = LIVE_COST_USD[provider] ?? LIVE_COST_USD.dataforseo;
  const queued = provider === "dataforseo";
  const oneOff = plan === "fix_pack";
  const share = Number(budgetUsd) * RANK_SHARE;
  const weeks = oneOff ? 1 : WEEKS_PER_MONTH;
  const weeklyShare = queued ? SPLIT.weekly + (oneOff ? SPLIT.daily : 0) : 1;
  const keywords = fit(share * weeklyShare, live * weeks, ceiling.keywords);
  const deep = queued ? Math.min(keywords, fit(share * SPLIT.deep, QUEUED_DEEP_COST_USD * weeks, ceiling.deep)) : 0;
  const daily =
    queued && !oneOff
      ? Math.min(keywords, fit(share * SPLIT.daily, QUEUED_DAILY_COST_USD * DAYS_PER_MONTH, ceiling.daily))
      : 0;
  const monthlyUsd = Number(
    (
      keywords * live * weeks +
      deep * QUEUED_DEEP_COST_USD * weeks +
      daily * QUEUED_DAILY_COST_USD * DAYS_PER_MONTH
    ).toFixed(4)
  );
  return { keywords, deep, daily, depth: queued ? DEEP_DEPTH : 10, monthlyUsd };
}
