/** @type {Readonly<Record<string, number>>} */
export const MONTHLY_DATA_BUDGET_USD = Object.freeze({
  founder: Infinity,
  agency_workspace: 100,
  proof_monitoring: 30,
  fix_pack: 2
});

/** @type {number} the share of a customer's month that one UTC day may spend before that one account pauses until
 * midnight UTC; normal use spends a few percent a day, so only a fault or abuse reaches it. */
export const BURN_DAY_SHARE = 0.5;

/** @type {{ floorUsd: number, headroom: number }} the runaway alert fires when the whole app spends more in a UTC
 * day than paying customers' allowances would on an average day times the headroom. It never stops anyone. */
export const RUNAWAY_ALERT = Object.freeze({ floorUsd: 20, headroom: 3 });

/** @param {number} monthUsd */
export const burnCapUsd = (monthUsd) => Math.max(0, Number(monthUsd) || 0) * BURN_DAY_SHARE;

/** @param {{ allowancesUsd: number, overrideUsd?: unknown }} input */
export function runawayThresholdUsd({ allowancesUsd, overrideUsd }) {
  const text = String(overrideUsd ?? "").trim();
  const override = Number(text);
  if (text && Number.isFinite(override) && override > 0) return override;
  const daily = (Math.max(0, Number(allowancesUsd) || 0) / 30) * RUNAWAY_ALERT.headroom;
  return Number(Math.max(RUNAWAY_ALERT.floorUsd, daily).toFixed(2));
}

/** @param {number} [now] */
export const nextUtcMidnight = (now = Date.now()) => {
  const at = new Date(now);
  return new Date(Date.UTC(at.getUTCFullYear(), at.getUTCMonth(), at.getUTCDate() + 1)).toISOString();
};

/** @param {number} [now] */
/** @param {number} [now] @returns {string} */
export const nextMonthStart = (now = Date.now()) => {
  const at = new Date(now);
  return new Date(Date.UTC(at.getUTCFullYear(), at.getUTCMonth() + 1, 1)).toISOString();
};

export const PAID_DATA_DEADLINE_MS = 180_000;

/** @param {unknown} error @returns {boolean} */
export function vendorCallBilled(error) {
  const name = String(/** @type {{ name?: unknown } | null | undefined} */ (error)?.name || "");
  return name === "TimeoutError" || name === "AbortError";
}

/** @param {number} [now] @returns {string} */
export function spendMonth(now = Date.now()) {
  return new Date(now).toISOString().slice(0, 7);
}

/** @param {unknown} budgetUsd @param {unknown} spentUsd */
export function createAllowance(budgetUsd, spentUsd) {
  const budget = Number(budgetUsd);
  let left = Math.max(0, (Number.isNaN(budget) ? 0 : budget) - Math.max(0, Number(spentUsd) || 0));
  let used = 0;
  let calls = 0;
  /** @type {Map<string, { calls: number, used: number }>} */
  const split = new Map();
  /** @param {string} vendor @param {number} cost @param {number} step */
  const tally = (vendor, cost, step) => {
    if (!vendor) return;
    const row = split.get(vendor) || { calls: 0, used: 0 };
    row.calls += step;
    row.used += step * cost;
    if (row.calls > 0) split.set(vendor, row);
    else split.delete(vendor);
  };
  return {
    /** @param {unknown} costUsd @param {string} [vendor] @returns {boolean} */
    take(costUsd, vendor = "") {
      const cost = Math.max(0, Number(costUsd) || 0);
      if (cost > left + 1e-9) return false;
      left -= cost;
      used += cost;
      calls += 1;
      tally(vendor, cost, 1);
      return true;
    },
    /** @param {unknown} costUsd @param {string} [vendor] */
    owe(costUsd, vendor = "") {
      const cost = Math.max(0, Number(costUsd) || 0);
      left = Math.max(0, left - cost);
      used += cost;
      calls += 1;
      tally(vendor, cost, 1);
    },
    /** @param {unknown} costUsd @param {string} [vendor] */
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
