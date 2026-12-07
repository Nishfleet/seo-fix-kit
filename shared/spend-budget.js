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
  const split = new Map();
  const tally = (vendor, cost, step) => {
    if (!vendor) return;
    const row = split.get(vendor) || { calls: 0, used: 0 };
    row.calls += step;
    row.used += step * cost;
    if (row.calls > 0) split.set(vendor, row);
    else split.delete(vendor);
  };
  return {
    take(costUsd, vendor = "") {
      const cost = Math.max(0, Number(costUsd) || 0);
      if (cost > left + 1e-9) return false;
      left -= cost;
      used += cost;
      calls += 1;
      tally(vendor, cost, 1);
      return true;
    },
    refund(costUsd, vendor = "") {
      const cost = Math.max(0, Number(costUsd) || 0);
      if (!calls || cost > used + 1e-9) return;
      left += cost;
      used -= cost;
      calls -= 1;
      if (split.has(vendor)) tally(vendor, cost, -1);
    },
    get byVendor() {
      return [...split].map(([vendor, row]) => ({ vendor, calls: row.calls, used: Number(row.used.toFixed(6)) }));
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
