import { MONTHLY_DATA_BUDGET_USD } from "./spend-budget.js";

export const LIVE_COST_USD = Object.freeze({ dataforseo: 0.003, serper: 0.001 });
export const QUEUED_PAGE_COST_USD = 0.0006;
export const DEEP_DEPTH = 100;
export const DAILY_DEPTH = 30;
export const queuedCost = (depth) => Number((Math.ceil(depth / 10) * QUEUED_PAGE_COST_USD).toFixed(6));
export const QUEUED_DEEP_COST_USD = queuedCost(DEEP_DEPTH);
export const QUEUED_DAILY_COST_USD = queuedCost(DAILY_DEPTH);
export const RANK_SHARE = 0.7;
const SPLIT = Object.freeze({ keywords: 0.45, deep: 0.2, daily: 0.35 });
const WEEKS_PER_MONTH = 4.35;
const DAYS_PER_MONTH = 31;
const CEILINGS = Object.freeze({
  fix_pack: { keywords: 100, deep: 50, daily: 0 },
  proof_monitoring: { keywords: 1000, deep: 500, daily: 250 },
  agency_workspace: { keywords: 2000, deep: 1000, daily: 500 },
  founder: { keywords: 2000, deep: 1000, daily: 500 }
});

export function rankPlan(plan, { budgetUsd = MONTHLY_DATA_BUDGET_USD[plan], provider = "dataforseo" } = {}) {
  const ceiling = CEILINGS[plan];
  if (!ceiling || !provider || !(Number(budgetUsd) > 0) || !Number.isFinite(Number(budgetUsd)))
    return Number(budgetUsd) === Infinity && ceiling && provider
      ? capped(plan, ceiling, provider)
      : { keywords: 0, deep: 0, daily: 0, depth: 10, monthlyUsd: 0 };
  const units = unitCosts(plan, provider);
  const active = Object.keys(units).filter((field) => ceiling[field] > 0);
  const weight = active.reduce((sum, field) => sum + SPLIT[field], 0);
  const share = Number(budgetUsd) * RANK_SHARE;
  const counts = { keywords: 0, deep: 0, daily: 0 };
  const room = (field) => (field === "keywords" ? ceiling.keywords : Math.min(ceiling[field], counts.keywords));
  const spent = () => active.reduce((sum, field) => sum + counts[field] * units[field], 0);
  for (const field of active)
    counts[field] = Math.min(room(field), Math.floor((share * SPLIT[field]) / weight / units[field] + 1e-9));
  for (const field of active) {
    const extra = Math.floor((share - spent()) / units[field] + 1e-9);
    counts[field] = Math.min(room(field), counts[field] + Math.max(0, extra));
  }
  return {
    ...counts,
    depth: units.deep ? DEEP_DEPTH : 10,
    monthlyUsd: Number(spent().toFixed(4))
  };
}

export function unitCosts(plan, provider = "dataforseo") {
  const live = LIVE_COST_USD[provider] ?? LIVE_COST_USD.dataforseo;
  const weeks = plan === "fix_pack" ? 1 : WEEKS_PER_MONTH;
  const units = { keywords: live * weeks };
  if (provider !== "dataforseo") return units;
  units.deep = QUEUED_DEEP_COST_USD * weeks;
  if (plan !== "fix_pack") units.daily = QUEUED_DAILY_COST_USD * DAYS_PER_MONTH;
  return units;
}

function capped(plan, ceiling, provider) {
  const units = unitCosts(plan, provider);
  const counts = {
    keywords: ceiling.keywords,
    deep: units.deep ? ceiling.deep : 0,
    daily: units.daily ? ceiling.daily : 0
  };
  const usd = Object.keys(units).reduce((sum, field) => sum + counts[field] * units[field], 0);
  return { ...counts, depth: units.deep ? DEEP_DEPTH : 10, monthlyUsd: Number(usd.toFixed(4)) };
}
