export const MONTHLY_DATA_BUDGET_USD = Object.freeze({
  founder: Infinity,
  agency_workspace: 40,
  proof_monitoring: 5,
  fix_pack: 1
});

export const PAID_DATA_DEADLINE_MS = 180_000;

export function vendorCallBilled(error) {
  const name = String(error?.name || "");
  return name === "TimeoutError" || name === "AbortError";
}

export function spendMonth(now = Date.now()) {
  return new Date(now).toISOString().slice(0, 7);
}

export function createAllowance(budgetUsd, spentUsd) {
  let left = Math.max(0, Number(budgetUsd) - Math.max(0, Number(spentUsd) || 0));
  let used = 0;
  let calls = 0;
  return {
    take(costUsd) {
      const cost = Math.max(0, Number(costUsd) || 0);
      if (cost > left + 1e-9) return false;
      left -= cost;
      used += cost;
      calls += 1;
      return true;
    },
    refund(costUsd) {
      const cost = Math.max(0, Number(costUsd) || 0);
      if (!calls || cost > used + 1e-9) return;
      left += cost;
      used -= cost;
      calls -= 1;
    },
    get left() {
      return left;
    },
    get used() {
      return Number(used.toFixed(6));
    },
    get calls() {
      return calls;
    }
  };
}
