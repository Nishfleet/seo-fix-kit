import {
  AI_PROVIDER_HOSTS,
  aiUsage,
  browserCostUsd,
  estimateAiCostUsd,
  maxAiCostUsd
} from "../../shared/ai-pricing.js";
import {
  MONTHLY_DATA_BUDGET_USD,
  PAID_DATA_DEADLINE_MS,
  burnCapUsd,
  createAllowance,
  nextMonthStart,
  nextUtcMidnight,
  runawayThresholdUsd,
  spendMonth
} from "../../shared/spend-budget.js";
import { AI_METERED, AI_PAUSED_MESSAGE, AI_SPEND_RESERVED, AiBudgetError, requestUrl } from "./ai-spend-guard.js";
import { emailEyebrow, emailHeading, emailText } from "../../shared/email-layout.js";
import { escapeHtml } from "../../shared/html.js";
import { SUPPORT_EMAIL, emailSender } from "./email.js";
import { contentKey, sendOnce } from "./once-email.js";
import { countFixPacksInWindow, hasFixPackInWindow } from "./paid-features.js";
import { sendPushAlert } from "./push-alerts.js";
import { dataCreditsUsd } from "./addons.js";
import { allowanceSummary, spendByFeature } from "../../shared/pricing-flags.js";
import { TRIAL_DATA_BUDGET_USD, proTrialEndsAt } from "./pro-trial.js";

const GLOBAL_OWNER = "*";
const GLOBAL_VENDOR = "all";
/** @type {string} spend with no paying customer behind it (the founder account and system jobs): the only spend a
 * fixed daily ceiling still stops. */
const SYSTEM_OWNER = "*system";
const NO_CAP = 1e15;
const BURN_ALERT_OWNER = "*burn";
const RUNAWAY_ALERT_OWNER = "*runaway";
const DEFAULT_DAILY_CEILING_USD = 20;
const DEFAULT_AI_DAILY_CEILING_USD = 25;
export const AI_SPEND_OWNER = "*ai";
export const BROWSER_SPEND_OWNER = "*browser";
const FREE_CHECK_PAUSE_OWNER = "*free-check-pause";
const DEFAULT_FREE_CHECK_BROWSER_DAILY_USD = 2;

/** @typedef {{ owner: string, period: string, vendor: string, cap: number, kind: string }} SpendLimit */
/** @typedef {{ at: number, left: number, kind?: string }} SpendPool */
/** @typedef {{ reportId?: string, anySite?: boolean, host?: string, at?: string }} FixPackScope */

/** @param {any} job @returns {{ host: string, at: string }} */
export function jobScope(job) {
  let host = String(job?.target_host || "");
  if (!host) {
    try {
      host = new URL(String(job?.target_url || "")).hostname;
    } catch {
      host = "";
    }
  }
  return { host, at: String(job?.created_at || "") };
}

/** @param {Env} env @param {string} ownerEmail @param {string} reportId @returns {Promise<string>} */
async function reportHost(env, ownerEmail, reportId) {
  const row = await env.WAITLIST_DB.prepare(
    `SELECT COALESCE((SELECT target_host FROM audit_reports WHERE id = ? AND owner_email = ? LIMIT 1), (SELECT
      target_host FROM fix_requests WHERE owner_email = ? AND (report_id = ? OR final_report_id = ?) LIMIT 1)) AS
      target_host`
  )
    .bind(reportId, ownerEmail, ownerEmail, reportId, reportId)
    .first()
    .catch(() => null);
  return String(row?.target_host || "");
}

/** @param {Env} env @param {string} ownerEmail @param {FixPackScope | null | undefined} scope @returns {Promise<boolean>} */
async function fixPackCovers(env, ownerEmail, scope) {
  if (scope?.reportId) {
    const host = await reportHost(env, ownerEmail, scope.reportId);
    return host ? fixPackCovers(env, ownerEmail, { host }) : false;
  }
  if (scope?.anySite) {
    return hasFixPackInWindow(env, ownerEmail, { at: new Date().toISOString() }).catch(() => false);
  }
  if (!scope?.host) return false;
  const at = scope.at || new Date().toISOString();
  return hasFixPackInWindow(env, ownerEmail, { at, host: scope.host }).catch(() => false);
}

/** @param {Env} env @param {string | null | undefined} ownerEmail @param {unknown} accessMode @param {FixPackScope | null} [scope]
 * @returns {Promise<string>}
 */
export async function paidPlanKey(env, ownerEmail, accessMode, scope = null) {
  if (accessMode === "founder-override") return "founder";
  if (!ownerEmail || !env?.WAITLIST_DB) return "";
  const rows = await env.WAITLIST_DB.prepare(
    `SELECT offer_key FROM offer_entitlements WHERE owner_email = ? AND offer_key IN ('agency_workspace',
      'proof_monitoring') AND status = 'active' AND revoked_at IS NULL`
  )
    .bind(ownerEmail)
    .all();
  const keys = (rows.results || []).map((row) => row.offer_key);
  if (keys.includes("agency_workspace")) return "agency_workspace";
  if (keys.includes("proof_monitoring")) return "proof_monitoring";
  return (await fixPackCovers(env, ownerEmail, scope)) ? "fix_pack" : "";
}

/** @param {Env} env
 * @param {string} ownerEmail
 * @param {{ accessMode?: unknown } | null} [access]
 * @param {{ host?: string, at?: string } | null} [scope]
 * @returns {Promise<boolean>}
 */
export async function paidDataCovers(env, ownerEmail, access = null, scope = null) {
  const accessMode = String(access?.accessMode || "");
  return Boolean(await paidPlanKey(env, String(ownerEmail || ""), accessMode, scope?.host ? scope : { anySite: true }));
}

/** @param {unknown} raw @param {number} fallback @returns {number} */
function ceilingFrom(raw, fallback) {
  const text = String(raw ?? "").trim();
  const value = Number(text);
  return text && Number.isFinite(value) && value >= 0 ? value : fallback;
}

/** @param {Partial<Env> | null | undefined} env @returns {number} */
export const dailyCeiling = (env) => ceilingFrom(env?.DATA_SPEND_DAILY_USD, DEFAULT_DAILY_CEILING_USD);

/** @param {Partial<Env> | null | undefined} env @returns {number} */
export const aiDailyCeiling = (env) => ceilingFrom(env?.AI_SPEND_DAILY_USD, DEFAULT_AI_DAILY_CEILING_USD);

/** @param {Partial<Env> | null | undefined} env @returns {number} */
export const freeCheckBrowserCeiling = (env) =>
  ceilingFrom(env?.FREE_CHECK_BROWSER_DAILY_USD, DEFAULT_FREE_CHECK_BROWSER_DAILY_USD);

/** @param {number | string | Date} now @returns {string} */
const spendDay = (now) => new Date(now).toISOString().slice(0, 10);

/** @param {Env} env @param {string} owner @param {string} period @param {{ failClosed?: boolean }} [options]
 * @returns {Promise<number>}
 */
async function spentUsd(env, owner, period, { failClosed = false } = {}) {
  const row = await env.WAITLIST_DB.prepare(
    `SELECT COALESCE(SUM(usd), 0) AS usd FROM vendor_spend WHERE owner_email = ? AND month = ?`
  )
    .bind(owner, period)
    .first()
    .catch(() => null);
  if (!row && failClosed) return Infinity;
  return Number(row?.usd) || 0;
}

/** @param {string} month @returns {string} */
function previousMonth(month) {
  const [year, monthNumber] = month.split("-").map(Number);
  return new Date(Date.UTC(year, monthNumber - 2, 1)).toISOString().slice(0, 7);
}

/** @param {Env} env @param {string} ownerEmail @param {string} plan @param {string} month @returns {Promise<number>} */
async function creditsWithCarryover(env, ownerEmail, plan, month) {
  const before = previousMonth(month);
  const [current, earlier, earlierSpent] = await Promise.all([
    dataCreditsUsd(env, ownerEmail, month),
    dataCreditsUsd(env, ownerEmail, before),
    spentUsd(env, ownerEmail, before)
  ]);
  const planBudget = MONTHLY_DATA_BUDGET_USD[plan] ?? 0;
  const unused = Math.max(0, earlier - Math.max(0, earlierSpent - planBudget));
  return current + unused;
}

/** @param {Env} env @param {string} ownerEmail @param {string} plan @param {number} now @returns {Promise<number>} */
async function planBudgetUsd(env, ownerEmail, plan, now) {
  const budget = MONTHLY_DATA_BUDGET_USD[plan] ?? 0;
  if (!["proof_monitoring", "agency_workspace"].includes(plan) || !ownerEmail) return budget;
  return (await proTrialEndsAt(env, ownerEmail, now)) ? Math.min(budget, TRIAL_DATA_BUDGET_USD) : budget;
}

/** @type {WeakMap<D1Database, Map<string, SpendPool>>} */
const spendPools = new WeakMap();

/** @param {Env} env @param {string} key @param {number} left @param {number} now @returns {SpendPool} */
function spendPool(env, key, left, now) {
  let pools = spendPools.get(env.WAITLIST_DB);
  if (!pools) spendPools.set(env.WAITLIST_DB, (pools = new Map()));
  const open = pools.get(key);
  if (open && now - open.at < PAID_DATA_DEADLINE_MS && now >= open.at) {
    open.left = Math.min(open.left, left);
    return open;
  }
  /** @type {SpendPool} */
  const pool = { at: now, left };
  pools.set(key, pool);
  return pool;
}

const RESERVED_VENDOR = "reserved";
const RESERVE_SPEND = `INSERT INTO vendor_spend (owner_email, month, vendor, calls, usd, updated_at)
  SELECT ?1, ?2, ?3, 1, ?4, ?5 WHERE (SELECT COALESCE(SUM(usd), 0) FROM vendor_spend WHERE owner_email = ?1 AND
  month = ?2) + ?4 <= ?6 + 1e-9 ON CONFLICT (owner_email, month, vendor) DO UPDATE SET calls = calls + 1,
  usd = usd + excluded.usd, updated_at = excluded.updated_at`;
const OWE_SPEND = `INSERT INTO vendor_spend (owner_email, month, vendor, calls, usd, updated_at) VALUES (?1, ?2, ?3, 1, ?4,
  ?5) ON CONFLICT (owner_email, month, vendor) DO UPDATE SET calls = calls + 1, usd = usd + excluded.usd, updated_at =
  excluded.updated_at`;
const RELEASE_SPEND = `UPDATE vendor_spend SET calls = MAX(0, calls - ?4), usd = MAX(0, usd - ?5), updated_at = ?6
  WHERE owner_email = ?1 AND month = ?2 AND vendor = ?3`;

/** @param {D1Database} db @param {SpendLimit[]} limits @param {number} usd @param {number} [calls] */
function releaseSpend(db, limits, usd, calls = 1) {
  const stamp = new Date().toISOString();
  return Promise.all(
    limits.map((limit) =>
      db.prepare(RELEASE_SPEND).bind(limit.owner, limit.period, limit.vendor, calls, usd, stamp).run()
    )
  );
}

/** @param {D1Database} db @param {SpendLimit} limit @param {number} cost @returns {Promise<boolean>} */
async function reserveOne(db, limit, cost) {
  const result = await db
    .prepare(RESERVE_SPEND)
    .bind(limit.owner, limit.period, limit.vendor, cost, new Date().toISOString(), limit.cap)
    .run()
    .catch(() => null);
  return Number(result?.meta?.changes || 0) === 1;
}

/** @param {D1Database} db @param {SpendLimit[]} limits @param {number} cost @returns {Promise<SpendLimit | null>} */
async function reserveSpend(db, limits, cost) {
  /** @type {SpendLimit[]} */
  const taken = [];
  for (const limit of limits) {
    if (!(await reserveOne(db, limit, cost))) {
      await releaseSpend(db, taken, cost).catch(() => {});
      return limit;
    }
    taken.push(limit);
  }
  return null;
}

/** @param {string | undefined} kind */
const refusedBy = (kind) => (kind === "burn" || kind === "system" ? kind : "month");

/** @param {D1Database} db @param {SpendPool[]} pools @param {SpendLimit[]} limits @param {(kind: string) => unknown} [onRefused] */
function pooledAllowance(db, pools, limits, onRefused = () => {}) {
  const own = createAllowance(Infinity, 0);
  /** @type {Promise<unknown>[]} */
  const pending = [];
  /** @type {"" | "month" | "burn" | "system"} */
  let refused = "";
  /** @param {number} cost */
  const give = (cost) => {
    for (const pool of pools) pool.left += cost;
  };
  /** @param {string | undefined} kind */
  const refuse = (kind) => {
    refused = refusedBy(kind);
    pending.push(Promise.resolve(onRefused(refused)).catch(() => {}));
    return false;
  };
  return {
    /** @param {unknown} costUsd @param {string} [vendor] @returns {Promise<boolean>} */
    async take(costUsd, vendor = "") {
      const cost = Math.max(0, Number(costUsd) || 0);
      const short = pools.find((pool) => cost > pool.left + 1e-9);
      if (short) return refuse(short.kind);
      for (const pool of pools) pool.left -= cost;
      if (cost > 0) {
        const failed = await reserveSpend(db, limits, cost);
        if (failed) {
          give(cost);
          return refuse(failed.kind);
        }
      }
      return own.take(cost, vendor);
    },
    /** @param {number} costUsd @param {string} [vendor] records a cost already paid that no longer fits, so the books
     * match the vendor's bill and the next call is refused */
    async owe(costUsd, vendor = "") {
      const cost = Math.max(0, Number(costUsd) || 0);
      if (!cost) return;
      for (const pool of pools) pool.left -= cost;
      own.owe(cost, vendor);
      const stamp = new Date().toISOString();
      await Promise.all(
        limits.map((limit) =>
          db
            .prepare(OWE_SPEND)
            .bind(limit.owner, limit.period, limit.vendor, cost, stamp)
            .run()
            .catch((error) => console.error("Spend overage write failed", error))
        )
      );
    },
    /** @param {unknown} costUsd @param {string} [vendor] */
    refund(costUsd, vendor = "") {
      const cost = Math.max(0, Number(costUsd) || 0);
      const before = own.used;
      own.refund(cost, vendor);
      if (own.used >= before) return;
      give(cost);
      if (cost > 0) pending.push(releaseSpend(db, limits, cost).catch(() => {}));
    },
    async settled() {
      await Promise.all(pending.splice(0));
    },
    reserved: limits,
    /** @returns {"" | "month" | "burn" | "system"} which cap refused the last call that did not fit */
    get refusedBy() {
      return refused;
    },
    get byVendor() {
      return own.byVendor;
    },
    get left() {
      return Math.max(0, Math.min(...pools.map((pool) => pool.left)));
    },
    /** @returns {string} which cap has the least left: "month", "burn" or "system" */
    get tightest() {
      return pools.reduce((low, pool) => (pool.left < low.left ? pool : low)).kind || "";
    },
    get used() {
      return own.used;
    },
    get calls() {
      return own.calls;
    }
  };
}

/** @returns {Promise<any>} an allowance. Each paying customer is stopped only by their own allowance: the month's budget plus credits, and a burn cap of
 * half of it in one UTC day, which pauses just that account until midnight UTC and tells support. Spend with no
 * customer behind it keeps the fixed DATA_SPEND_DAILY_USD ceiling. The app-wide day total is still counted, for the
 * runaway alert, but it never stops a call.
 * @param {Env} env @param {string} ownerEmail @param {string} plan @param {number} [now] */
export async function monthlyAllowance(env, ownerEmail, plan, now = Date.now()) {
  const metered = plan !== "founder" && Boolean(ownerEmail);
  if (!env?.WAITLIST_DB) return createAllowance(metered ? (MONTHLY_DATA_BUDGET_USD[plan] ?? 0) : dailyCeiling(env), 0);
  const day = spendDay(now);
  const month = spendMonth(now);
  const tally = { owner: GLOBAL_OWNER, period: day, vendor: GLOBAL_VENDOR, cap: NO_CAP, kind: "tally" };
  if (!metered) {
    const ceiling = dailyCeiling(env);
    const systemSpent = await spentUsd(env, SYSTEM_OWNER, day, { failClosed: true });
    const pool = spendPool(env, `${SYSTEM_OWNER}|${day}|${ceiling}`, Math.max(0, ceiling - systemSpent), now);
    pool.kind = "system";
    const limits = [{ owner: SYSTEM_OWNER, period: day, vendor: GLOBAL_VENDOR, cap: ceiling, kind: "system" }, tally];
    return pooledAllowance(env.WAITLIST_DB, [pool], limits, () =>
      alertSystemCeilingOnce(env, day, ceiling).catch(() => {})
    );
  }
  const planBudget = await planBudgetUsd(env, ownerEmail, plan, now);
  const [ownerSpent, daySpent, credits] = await Promise.all([
    spentUsd(env, ownerEmail, month, { failClosed: true }),
    spentUsd(env, ownerEmail, day, { failClosed: true }),
    plan ? creditsWithCarryover(env, ownerEmail, plan, month) : 0
  ]);
  const budget = planBudget + credits;
  const burnCap = burnCapUsd(budget);
  const monthPool = spendPool(env, `${ownerEmail}|${month}|${plan}|${budget}`, Math.max(0, budget - ownerSpent), now);
  monthPool.kind = "month";
  const dayPool = spendPool(env, `${ownerEmail}|${day}|${burnCap}`, Math.max(0, burnCap - daySpent), now);
  dayPool.kind = "burn";
  const limits = [
    { owner: ownerEmail, period: month, vendor: RESERVED_VENDOR, cap: budget, kind: "month" },
    { owner: ownerEmail, period: day, vendor: GLOBAL_VENDOR, cap: burnCap, kind: "burn" },
    tally
  ];
  return pooledAllowance(env.WAITLIST_DB, [monthPool, dayPool], limits, (kind) =>
    kind === "burn" ? alertBurnOnce(env, ownerEmail, { day, budget, burnCap, plan }) : null
  );
}

/** @param {"" | "month" | "burn" | "system"} refused
 * @param {number} [now]
 * @returns {string} what the customer is told when a paid call did not fit, with when it starts again */
export function allowancePausedMessage(refused, now = Date.now()) {
  if (refused === "burn")
    return `Paid data is paused for your account until ${hourText(nextUtcMidnight(now))} after unusually heavy use today, so a fault can't use up your month. Support has been told.`;
  if (refused === "system") return "Today's paid data ceiling is reached. It resets at midnight UTC.";
  return `This month's paid data allowance is used up. It starts again on ${dayText(nextMonthStart(now))}, or straight away when you add data credits.`;
}

/** @param {string} iso */
const dayText = (iso) =>
  new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });

/** @param {string} iso */
const hourText = (iso) => `midnight UTC (${String(iso).slice(0, 16).replace("T", " ")} UTC)`;

/** @param {Env} env @param {string} ownerEmail @param {string} [accessMode] @param {number} [now] */
export async function dataAllowanceForOwner(env, ownerEmail, accessMode = "", now = Date.now()) {
  const plan = await paidPlanKey(env, ownerEmail, accessMode);
  const month = spendMonth(now);
  if (!plan || plan === "founder" || !ownerEmail || !env?.WAITLIST_DB) {
    return { plan, month, ...allowanceSummary({ budgetUsd: plan === "founder" ? Infinity : 0, spentUsd: 0 }) };
  }
  const [spent, credits, budgetUsd, rows, paused] = await Promise.all([
    spentUsd(env, ownerEmail, month),
    creditsWithCarryover(env, ownerEmail, plan, month),
    planBudgetUsd(env, ownerEmail, plan, now),
    env.WAITLIST_DB.prepare(`SELECT vendor, calls, usd FROM vendor_spend WHERE owner_email = ? AND month = ?`)
      .bind(ownerEmail, month)
      .all()
      .then((result) => result?.results || [])
      .catch(() => []),
    burnPaused(env, ownerEmail, spendDay(now))
  ]);
  return {
    plan,
    month,
    resetsOn: nextMonthStart(now),
    pausedUntil: paused ? nextUtcMidnight(now) : null,
    trial: budgetUsd < (MONTHLY_DATA_BUDGET_USD[plan] ?? 0),
    ...allowanceSummary({ budgetUsd, creditsUsd: credits, spentUsd: spent }),
    byFeature: spendByFeature(/** @type {Array<{ vendor?: string, usd?: number, calls?: number }>} */ (rows))
  };
}

const UPSERT_SPEND = `INSERT INTO vendor_spend (owner_email, month, vendor, calls, usd, updated_at)
  VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT (owner_email, month, vendor) DO UPDATE SET
  calls = calls + excluded.calls, usd = usd + excluded.usd, updated_at = excluded.updated_at`;

/** @param {string} ownerEmail @param {string} month @param {string} vendor @param {any} allowance @returns {unknown[][]} */
function ownerSpendRows(ownerEmail, month, vendor, allowance) {
  const tagged = Array.isArray(allowance.byVendor) ? allowance.byVendor : [];
  const feature = String(vendor || "").includes("-") ? String(vendor).slice(String(vendor).indexOf("-")) : "";
  const rows = tagged.map((/** @type {any} */ row) => [
    ownerEmail,
    month,
    `${row.vendor}${feature}`,
    row.calls,
    row.used
  ]);
  const calls =
    allowance.calls - tagged.reduce((/** @type {number} */ sum, /** @type {any} */ row) => sum + row.calls, 0);
  const used = Number(
    (allowance.used - tagged.reduce((/** @type {number} */ sum, /** @type {any} */ row) => sum + row.used, 0)).toFixed(
      6
    )
  );
  if (calls > 0 || used > 1e-9) rows.push([ownerEmail, month, vendor, Math.max(0, calls), Math.max(0, used)]);
  return rows;
}

/** @param {Env} env @param {string} ownerEmail @param {string} vendor @param {any} allowance @param {number} now @returns {Promise<boolean>} */
async function settleReserved(env, ownerEmail, vendor, allowance, now) {
  await allowance.settled();
  if (!allowance.calls) return false;
  const stamp = new Date(now).toISOString();
  const db = env.WAITLIST_DB;
  /** @type {SpendLimit | undefined} */
  const owner = allowance.reserved.find((/** @type {SpendLimit} */ limit) => limit.vendor === RESERVED_VENDOR);
  const moves = owner
    ? [db.prepare(RELEASE_SPEND).bind(owner.owner, owner.period, owner.vendor, allowance.calls, allowance.used, stamp)]
    : [];
  const who = owner?.owner || ownerEmail;
  if (who)
    for (const row of ownerSpendRows(who, owner?.period || spendMonth(now), vendor, allowance))
      moves.push(db.prepare(UPSERT_SPEND).bind(...row, stamp));
  if (moves.length) await db.batch(moves);
  return true;
}

/** @param {Env} env @param {string} ownerEmail @param {string} vendor @param {any} allowance @param {number} [now] */
export async function recordSpend(env, ownerEmail, vendor, allowance, now = Date.now()) {
  if (!env?.WAITLIST_DB) return;
  const stamp = new Date(now).toISOString();
  const day = spendDay(now);
  if (Array.isArray(allowance?.reserved)) {
    try {
      if (!(await settleReserved(env, ownerEmail, vendor, allowance, now))) return;
      await checkRunaway(env, day, allowance.used, now);
    } catch {
      return;
    }
    return;
  }
  if (!allowance?.calls) return;
  const rows = [[GLOBAL_OWNER, day, GLOBAL_VENDOR, allowance.calls, allowance.used]];
  if (ownerEmail) {
    rows.push([ownerEmail, day, GLOBAL_VENDOR, allowance.calls, allowance.used]);
    rows.push(...ownerSpendRows(ownerEmail, spendMonth(now), vendor, allowance));
  }
  try {
    for (const row of rows) {
      await env.WAITLIST_DB.prepare(UPSERT_SPEND)
        .bind(...row, stamp)
        .run();
    }
    await checkRunaway(env, day, allowance.used, now);
  } catch {
    return;
  }
}

/** @param {Env} env @param {string} ownerEmail @param {string} vendor @param {unknown} usd @param {number} [at] */
export async function refundSpend(env, ownerEmail, vendor, usd, at = Date.now()) {
  const cost = Math.max(0, Number(usd) || 0);
  if (!cost || !env?.WAITLIST_DB) return;
  const stamp = new Date().toISOString();
  const keys = [[GLOBAL_OWNER, spendDay(at), GLOBAL_VENDOR]];
  if (ownerEmail) keys.push([ownerEmail, spendDay(at), GLOBAL_VENDOR], [ownerEmail, spendMonth(at), vendor]);
  for (const key of keys) {
    await env.WAITLIST_DB.prepare(
      `UPDATE vendor_spend SET calls = MAX(0, calls - 1), usd = MAX(0, usd - ?), updated_at = ? WHERE owner_email = ?
        AND month = ? AND vendor = ?`
    )
      .bind(cost, stamp, ...key)
      .run()
      .catch(() => null);
  }
}

const CEILING_COPY = {
  data: {
    what: "Google data",
    calls: "Paid Google data calls (rank checks, AI Overviews, Maps grid)",
    after: "No more paid calls run until midnight UTC.",
    setting: "DATA_SPEND_DAILY_USD",
    preheader: "Paid calls are paused until midnight UTC."
  },
  ai: {
    what: "AI provider",
    calls:
      "Estimated AI provider calls nobody pays for (judge drafts, report and app translation, ad copy and the other AI features)",
    after:
      "No more AI provider calls the app pays for run until midnight UTC: those AI features show a paused message and scheduled AI checks wait until tomorrow. Calls a customer's own allowance pays for carry on.",
    setting: "AI_SPEND_DAILY_USD",
    preheader: "AI calls are paused until midnight UTC."
  }
};

/** @param {any[] | null | undefined} rows @returns {string[]} */
function breakdownLines(rows) {
  return (rows || [])
    .filter((row) => Number(row.usd) > 0.0049)
    .slice(0, 8)
    .map((row) => {
      const span = row.firstAt
        ? `, ${String(row.firstAt).slice(11, 16)} to ${String(row.lastAt).slice(11, 16)} UTC`
        : "";
      return `${row.vendor}: $${Number(row.usd).toFixed(2)} (${Number(row.calls) || 0} calls${span})`;
    });
}

/** @param {{ spent: string, limit: string, day: string, kind?: string, breakdown?: any[] }} input */
export function buildSpendCeilingEmail({ spent, limit, day, kind = "data", breakdown = [] }) {
  if (kind === "ai") {
    const copy = CEILING_COPY.ai;
    const lines = breakdownLines(breakdown);
    const listText = lines.length ? ` Biggest today: ${lines.join("; ")}.` : "";
    return {
      subject: `${copy.what} spend hit the ${limit} daily ceiling`,
      text: `${copy.calls} reached ${spent} on ${day} UTC, the daily ceiling of ${limit}. ${copy.after}${listText} Raise ${copy.setting} to move the ceiling.`,
      html: [
        emailEyebrow("Ops alert", "bad"),
        emailHeading(`${copy.what} spend hit the ${limit} daily ceiling`),
        emailText(
          `${escapeHtml(copy.calls)} reached <strong style="font-weight:600">${escapeHtml(spent)}</strong> on ${escapeHtml(day)} UTC, the daily ceiling of ${escapeHtml(limit)}.`,
          { html: true }
        ),
        emailText(escapeHtml(copy.after)),
        lines.length ? emailText(`Biggest today: ${lines.map(escapeHtml).join("<br>")}`, { html: true }) : "",
        emailText(`Raise <code>${copy.setting}</code> to move the ceiling.`, { html: true })
      ].join(""),
      preheader: `${spent} spent on ${day} UTC. ${copy.preheader}`
    };
  }
  return {
    subject: `Founder and system data spend hit the ${limit} daily ceiling`,
    text: `Paid data calls with no paying customer behind them (the founder account and system jobs) reached ${spent} on ${day} UTC, the daily ceiling of ${limit}. Those calls stop until midnight UTC; customers keep their own allowances. Raise DATA_SPEND_DAILY_USD to allow more.`,
    html: [
      emailEyebrow("Ops alert", "bad"),
      emailHeading(`Founder and system data spend hit the ${limit} daily ceiling`),
      emailText(
        `Paid data calls with no paying customer behind them (the founder account and system jobs) reached <strong style="font-weight:600">${escapeHtml(spent)}</strong> on ${escapeHtml(day)} UTC, the daily ceiling of ${escapeHtml(limit)}.`,
        { html: true }
      ),
      emailText(
        `Those calls stop until midnight UTC; customers keep their own allowances. Raise <code style="font-family:ui-monospace,Menlo,Consolas,monospace;font-size:14px">DATA_SPEND_DAILY_USD</code> to allow more.`,
        { html: true }
      )
    ].join(""),
    preheader: `${spent} spent on ${day} UTC. Founder and system calls are paused until midnight UTC.`
  };
}

/** @param {{ spent: string, threshold: string, percent: number, day: string, top?: Array<{ owner: string, usd: number }> }} input */
export function buildRunawayEmail({ spent, threshold, percent, day, top = [] }) {
  const lines = top.filter((row) => row.usd > 0.0049).map((row) => `${row.owner}: $${row.usd.toFixed(2)}`);
  const heading = `Paid data spend reached ${percent}% of today's expected level`;
  const what = `The whole app spent ${spent} on paid data on ${day} UTC. Paying customers' allowances suggest ${threshold} for a busy day.`;
  const after =
    "Nobody is paused by this: each customer still stops only at their own allowance. Check the biggest accounts below for a fault or abuse.";
  return {
    subject: heading,
    text: `${what} ${after}${lines.length ? ` Biggest today: ${lines.join("; ")}.` : ""} DATA_SPEND_ALERT_USD sets the level by hand.`,
    html: [
      emailEyebrow("Ops alert", percent >= 100 ? "bad" : "accent"),
      emailHeading(heading),
      emailText(escapeHtml(what)),
      emailText(escapeHtml(after)),
      lines.length ? emailText(`Biggest today: ${lines.map(escapeHtml).join("<br>")}`, { html: true }) : "",
      emailText(`<code>DATA_SPEND_ALERT_USD</code> sets the level by hand.`, { html: true })
    ].join(""),
    preheader: `${spent} spent on ${day} UTC, ${percent}% of ${threshold}. Nobody is paused.`
  };
}

/** @param {{ owner: string, plan: string, spent: string, budget: string, until: string, day: string }} input */
export function buildBurnEmail({ owner, plan, spent, budget, until, day }) {
  const heading = `One account was paused after spending half its month in a day`;
  const what = `${owner} (${plan}) spent ${spent} of paid data on ${day} UTC, half of its ${budget} month.`;
  const after = `Only this account's paid calls are paused, until ${until}. Everyone else carries on. If it was a real need, add data credits to the account; if it was a fault, look at its jobs before the pause ends.`;
  return {
    subject: heading,
    text: `${what} ${after}`,
    html: [
      emailEyebrow("Ops alert", "bad"),
      emailHeading(heading),
      emailText(escapeHtml(what)),
      emailText(escapeHtml(after))
    ].join(""),
    preheader: `${owner} paused until ${until}.`
  };
}

/** @param {Env} env @param {number} today @param {number} ceiling @param {string} day @param {string} [kind] @param {any[]} [breakdown] */
async function alertCeiling(env, today, ceiling, day, kind = "data", breakdown = []) {
  const spent = `$${today.toFixed(2)}`;
  const limit = `$${ceiling}`;
  const email = buildSpendCeilingEmail({ spent, limit, day, kind, breakdown });
  await sendPushAlert(env, email.subject).catch(() => 0);
  await emailSupport(env, email);
}

/** @param {Env} env @param {{ subject: string, text: string, html: string, preheader: string }} email */
async function emailSupport(env, email) {
  if (!env?.EMAIL || !emailSender(env)) return;
  const day = new Date().toISOString().slice(0, 10);
  await sendOnce(env, {
    key: `spend:${day}:${await contentKey(`${email.subject}\n${email.text}`)}`,
    message: { to: SUPPORT_EMAIL, ...email, tag: "ops-alert" }
  }).catch(() => {});
}

/** @param {Env} env @param {{ subject: string, text: string, html: string, preheader: string }} email */
async function sendOpsAlert(env, email) {
  await sendPushAlert(env, email.subject).catch(() => 0);
  await emailSupport(env, email);
}

/** @param {Env} env @param {string} owner @param {string} day @param {string} vendor @returns {Promise<boolean>} */
async function markOnce(env, owner, day, vendor) {
  const marked = await env.WAITLIST_DB.prepare(
    `INSERT INTO vendor_spend (owner_email, month, vendor, calls, usd, updated_at) VALUES (?, ?, ?, 1, 0, ?)
      ON CONFLICT (owner_email, month, vendor) DO NOTHING`
  )
    .bind(owner, day, vendor, new Date().toISOString())
    .run()
    .catch(() => null);
  return Number(marked?.meta?.changes || 0) === 1;
}

/** @param {Env} env @param {string} day @param {number} ceiling */
async function alertSystemCeilingOnce(env, day, ceiling) {
  if (!(await markOnce(env, SYSTEM_OWNER, day, "alerted"))) return;
  await alertCeiling(env, await spentUsd(env, SYSTEM_OWNER, day), ceiling, day);
}

/** @param {Env} env @param {string} ownerEmail @param {{ day: string, budget: number, burnCap: number, plan: string }} burn */
async function alertBurnOnce(env, ownerEmail, { day, budget, burnCap, plan }) {
  if (!(await markOnce(env, BURN_ALERT_OWNER, day, ownerEmail))) return;
  const spent = await spentUsd(env, ownerEmail, day);
  await sendOpsAlert(
    env,
    buildBurnEmail({
      owner: ownerEmail,
      plan: plan || "plan",
      spent: `$${Math.max(spent, burnCap).toFixed(2)}`,
      budget: `$${budget.toFixed(2)}`,
      until: `${nextUtcMidnight(Date.parse(`${day}T12:00:00Z`)).slice(0, 10)} 00:00 UTC`,
      day
    })
  );
}

/** @param {Env} env @param {string} ownerEmail @param {string} day @returns {Promise<boolean>} */
async function burnPaused(env, ownerEmail, day) {
  const row = await env.WAITLIST_DB.prepare(
    `SELECT 1 AS paused FROM vendor_spend WHERE owner_email = ? AND month = ? AND vendor = ?`
  )
    .bind(BURN_ALERT_OWNER, day, ownerEmail)
    .first()
    .catch(() => null);
  return Boolean(row);
}

/** @type {WeakMap<D1Database, { at: number, usd: number }>} */
const runawayCache = new WeakMap();

/** @returns {Promise<number>} the sum of the monthly allowances of every paying customer right now: Pro and Agency
 * plans that are active, and Fix Packs still inside their 30 days of paid data.
 * @param {Env} env @param {number} [now] */
export async function payingAllowancesUsd(env, now = Date.now()) {
  const at = new Date(now).toISOString();
  const [plans, packs] = await Promise.all([
    env.WAITLIST_DB.prepare(
      `SELECT MAX(CASE offer_key WHEN 'agency_workspace' THEN ?1 ELSE ?2 END) AS usd FROM offer_entitlements WHERE
        offer_key IN ('agency_workspace', 'proof_monitoring') AND status = 'active' AND revoked_at IS NULL GROUP BY
        owner_email`
    )
      .bind(MONTHLY_DATA_BUDGET_USD.agency_workspace, MONTHLY_DATA_BUDGET_USD.proof_monitoring)
      .all()
      .then((result) => result?.results || []),
    countFixPacksInWindow(env, at)
  ]);
  const planUsd = plans.reduce((sum, row) => sum + (Number(row.usd) || 0), 0);
  return planUsd + packs * MONTHLY_DATA_BUDGET_USD.fix_pack;
}

/** @param {Env} env @param {number} [now] @returns {Promise<number>} */
export async function runawayThreshold(env, now = Date.now()) {
  const override = env?.DATA_SPEND_ALERT_USD;
  const fixed = Number(String(override ?? "").trim() || NaN);
  if (Number.isFinite(fixed) && fixed > 0) return fixed;
  const cached = runawayCache.get(env.WAITLIST_DB);
  if (cached && now - cached.at < 600_000 && now >= cached.at) return cached.usd;
  const allowancesUsd = await payingAllowancesUsd(env, now).catch(() => 0);
  const usd = runawayThresholdUsd({ allowancesUsd, overrideUsd: override });
  runawayCache.set(env.WAITLIST_DB, { at: now, usd });
  return usd;
}

const RUNAWAY_LEVELS = [80, 100];

/** @param {Env} env @param {string} day @param {number} used @param {number} now */
async function checkRunaway(env, day, used, now) {
  if (!(used > 0)) return;
  const today = await spentUsd(env, GLOBAL_OWNER, day);
  const threshold = await runawayThreshold(env, now);
  for (const percent of RUNAWAY_LEVELS) {
    const level = (threshold * percent) / 100;
    if (today < level - 1e-9) continue;
    if (!(await markOnce(env, RUNAWAY_ALERT_OWNER, day, String(percent)))) continue;
    const top = await env.WAITLIST_DB.prepare(
      `SELECT owner_email AS owner, usd FROM vendor_spend WHERE month = ? AND vendor = ? AND owner_email NOT LIKE '*%'
        ORDER BY usd DESC LIMIT 5`
    )
      .bind(day, GLOBAL_VENDOR)
      .all()
      .then((result) =>
        (result?.results || []).map((row) => ({ owner: /** @type {string} */ (row.owner), usd: Number(row.usd) || 0 }))
      )
      .catch(() => []);
    await sendOpsAlert(
      env,
      buildRunawayEmail({ spent: `$${today.toFixed(2)}`, threshold: `$${threshold.toFixed(2)}`, percent, day, top })
    );
  }
}

/** @param {Env} env @param {string} owner @param {string} vendor @param {number} usd @param {number} now @returns {Promise<number>} */
async function addGlobalSpend(env, owner, vendor, usd, now) {
  const day = spendDay(now);
  await env.WAITLIST_DB.prepare(UPSERT_SPEND).bind(owner, day, vendor, 1, usd, new Date(now).toISOString()).run();
  return spentUsd(env, owner, day);
}

const DEFAULT_TRANSLATION_DAILY_USD = 2;

/** @param {Partial<Env> | null | undefined} env @param {string} feature @returns {number | null} */
export function aiFeatureCeiling(env, feature) {
  if (feature !== "ui-translation") return null;
  return Math.min(ceilingFrom(env?.AI_TRANSLATION_DAILY_USD, DEFAULT_TRANSLATION_DAILY_USD), aiDailyCeiling(env));
}

const PAID_AI_SUFFIX = "+paid";
const APP_PAID_AI = `vendor NOT LIKE '%${PAID_AI_SUFFIX}'`;
const RESERVE_AI = `INSERT INTO vendor_spend (owner_email, month, vendor, calls, usd, updated_at)
  SELECT ?1, ?2, ?3, 1, ?4, ?5 WHERE (SELECT COALESCE(SUM(usd), 0) FROM vendor_spend WHERE owner_email = ?1 AND
  month = ?2 AND (?9 = 0 OR ${APP_PAID_AI})) + ?4 <= ?6 + 1e-9 AND (?7 IS NULL OR (SELECT COALESCE(SUM(usd), 0) FROM vendor_spend WHERE
  owner_email = ?1 AND month = ?2 AND vendor LIKE ?8) + ?4 <= ?7 + 1e-9) ON CONFLICT (owner_email, month, vendor)
  DO UPDATE SET calls = calls + 1, usd = usd + excluded.usd, updated_at = excluded.updated_at`;
const SETTLE_AI = `UPDATE vendor_spend SET usd = MAX(0, usd + ?4), updated_at = ?5 WHERE owner_email = ?1 AND
  month = ?2 AND vendor = ?3`;
const AI_ALERT_OWNER = "*ai-alert";
const AI_RUNAWAY_MULTIPLE = 10;

/** @param {Env} env @param {string} day @param {number} [limit]
 * @returns {Promise<Array<{ vendor: string, calls: number, usd: number, firstAt: unknown, lastAt: unknown }>>}
 */
export async function aiCallBreakdown(env, day, limit = 8) {
  const rows = await env.WAITLIST_DB.prepare(
    `SELECT feature, provider, model, COUNT(*) AS calls, SUM(usd) AS usd, MIN(at) AS first_at, MAX(at) AS last_at
      FROM ai_call_log WHERE day = ? GROUP BY feature, provider, model ORDER BY usd DESC LIMIT ?`
  )
    .bind(day, limit)
    .all()
    .catch(() => null);
  return (rows?.results || []).map((row) => ({
    vendor: `${row.provider}:${row.feature}${row.model ? ` on ${row.model}` : ""}`,
    calls: Number(row.calls) || 0,
    usd: Number(row.usd) || 0,
    firstAt: row.first_at,
    lastAt: row.last_at
  }));
}

/** @param {Env} env @param {string} day @returns {Promise<any[]>} */
async function aiBreakdown(env, day) {
  const logged = await aiCallBreakdown(env, day);
  if (logged.length) return logged;
  const rows = await env.WAITLIST_DB.prepare(
    `SELECT vendor, calls, usd FROM vendor_spend WHERE owner_email = ? AND month = ? ORDER BY usd DESC LIMIT 8`
  )
    .bind(AI_SPEND_OWNER, day)
    .all()
    .catch(() => null);
  return rows?.results || [];
}

/** @param {Env} env @param {string} day */
async function alertAiCeilingOnce(env, day) {
  try {
    const marked = await env.WAITLIST_DB.prepare(
      `INSERT INTO vendor_spend (owner_email, month, vendor, calls, usd, updated_at) VALUES (?, ?, 'sent', 1, 0, ?)
        ON CONFLICT (owner_email, month, vendor) DO NOTHING`
    )
      .bind(AI_ALERT_OWNER, day, new Date().toISOString())
      .run();
    if (Number(marked?.meta?.changes || 0) !== 1) return;
    const [today, breakdown] = await Promise.all([appPaidAiUsd(env, day), aiBreakdown(env, day)]);
    await alertCeiling(env, today, aiDailyCeiling(env), day, "ai", breakdown);
  } catch {
    return;
  }
}

/** @param {Env} env @param {string} day @param {{ failClosed?: boolean }} [options] @returns {Promise<number>} */
async function appPaidAiUsd(env, day, { failClosed = false } = {}) {
  const row = await env.WAITLIST_DB.prepare(
    `SELECT COALESCE(SUM(usd), 0) AS usd FROM vendor_spend WHERE owner_email = ? AND month = ? AND ${APP_PAID_AI}`
  )
    .bind(AI_SPEND_OWNER, day)
    .first()
    .catch(() => null);
  if (!row && failClosed) return Infinity;
  return Number(row?.usd) || 0;
}

/** @param {any} env
 * @param {string} [feature]
 * @param {number | string} [now]
 * @returns {Promise<number>} what is left today of the AI ceiling for calls nobody pays for (judge drafts,
 *   translation and other app-paid work). Calls a customer's allowance pays for are not counted here: their own
 *   allowance stops them, and app-wide only the much higher runaway ceiling does. */
export async function aiBudgetLeftUsd(env, feature = "", now = Date.now()) {
  if (!env?.WAITLIST_DB) return 0;
  const day = spendDay(now);
  let left = aiDailyCeiling(env) - (await appPaidAiUsd(env, day, { failClosed: true }));
  const featureCap = feature ? aiFeatureCeiling(env, feature) : null;
  if (featureCap !== null && Number.isFinite(left)) {
    const row = await env.WAITLIST_DB.prepare(
      `SELECT COALESCE(SUM(usd), 0) AS usd FROM vendor_spend WHERE owner_email = ? AND month = ? AND vendor LIKE ?`
    )
      .bind(AI_SPEND_OWNER, day, `%:${feature}`)
      .first()
      .catch(() => null);
    left = row ? Math.min(left, featureCap - (Number(row.usd) || 0)) : 0;
  }
  return Number.isFinite(left) ? Math.max(0, left) : 0;
}

/** @param {any} env
 * @param {number | string} [now]
 * @returns {Promise<number>} the app-wide AI ceiling for one UTC day that even customer-paid calls stop at: a guard
 *   against a fault, far above normal paid use. AI_SPEND_RUNAWAY_USD sets it by hand. */
export async function aiRunawayCeiling(env, now = Date.now()) {
  const fixed = ceilingFrom(env?.AI_SPEND_RUNAWAY_USD, NaN);
  if (Number.isFinite(fixed)) return fixed;
  const paying = env?.WAITLIST_DB ? await runawayThreshold(env, new Date(now).getTime()).catch(() => 0) : 0;
  return Math.max(AI_RUNAWAY_MULTIPLE * aiDailyCeiling(env), paying);
}

/** @param {any} env
 * @param {number | string} [now]
 * @returns {Promise<number>} what is left today of the runaway ceiling, counting every AI call, paid or not */
export async function aiRunawayLeftUsd(env, now = Date.now()) {
  if (!env?.WAITLIST_DB) return 0;
  const spent = await spentUsd(env, AI_SPEND_OWNER, spendDay(now), { failClosed: true });
  const left = (await aiRunawayCeiling(env, now)) - spent;
  return Number.isFinite(left) ? Math.max(0, left) : 0;
}

/** @param {{ spent: string, limit: string, day: string }} input */
export function buildAiRunawayEmail({ spent, limit, day }) {
  const heading = `AI provider spend hit the ${limit} runaway ceiling`;
  const what = `All AI provider calls, customer-paid ones included, reached ${spent} on ${day} UTC, the runaway ceiling of ${limit}.`;
  const after =
    "Every AI provider call is paused until midnight UTC, scheduled AI visibility checks too. Normal paid use stays far below this, so look for a fault or abuse. Raise AI_SPEND_RUNAWAY_USD to move the ceiling.";
  return {
    subject: heading,
    text: `${what} ${after}`,
    html: [
      emailEyebrow("Ops alert", "bad"),
      emailHeading(heading),
      emailText(escapeHtml(what)),
      emailText(escapeHtml(after))
    ].join(""),
    preheader: `${spent} spent on ${day} UTC. All AI calls are paused until midnight UTC.`
  };
}

/** @param {Env} env @param {string} day @param {number | string} now */
async function alertAiRunawayOnce(env, day, now) {
  if (!(await markOnce(env, AI_ALERT_OWNER, day, "runaway"))) return;
  const [today, ceiling] = await Promise.all([spentUsd(env, AI_SPEND_OWNER, day), aiRunawayCeiling(env, now)]);
  await sendOpsAlert(env, buildAiRunawayEmail({ spent: `$${today.toFixed(2)}`, limit: `$${ceiling}`, day }));
}

/** @param {any} env
 * @param {number | string} [now]
 * @returns {Promise<"" | "ceiling" | "runaway">} why scheduled AI work should not start now: "ceiling" when the
 *   day's AI spend nobody pays for is used up, "runaway" when all AI spend reached the runaway ceiling */
export async function scheduledAiPause(env, now = Date.now()) {
  if (!((await aiBudgetLeftUsd(env, "", now).catch(() => 0)) > 0)) return "ceiling";
  if (!((await aiRunawayLeftUsd(env, now).catch(() => 0)) > 0)) return "runaway";
  return "";
}

/** @param {any} env
 * @param {string} feature
 * @param {"ceiling" | "runaway"} reason
 * @param {number | string} [now]
 * @returns {Promise<boolean>} true the first time today: logs the pause and makes sure ops have been alerted */
export async function notePausedOnce(env, feature, reason, now = Date.now()) {
  const day = spendDay(now);
  if (!env?.WAITLIST_DB || !(await markOnce(env, AI_ALERT_OWNER, day, `paused:${feature}`))) return false;
  console.warn(JSON.stringify({ aiPaused: { feature, reason, day } }));
  if (reason === "runaway") await alertAiRunawayOnce(env, day, now).catch(() => {});
  else await alertAiCeilingOnce(env, day);
  return true;
}

/** @param {Env} env
 * @param {{ provider: string, model: string, feature: string, bodyText: string, charged?: boolean }} call
 * @param {number} [now]
 * @returns {Promise<{ day: string, vendor: string, usd: number }>}
 */
export async function reserveAiSpend(env, { provider, model, feature, bodyText, charged = false }, now = Date.now()) {
  if (!env?.WAITLIST_DB) throw new AiBudgetError(AI_PAUSED_MESSAGE, "no-counter");
  const day = spendDay(now);
  const vendor = `${provider}:${feature}${charged ? PAID_AI_SUFFIX : ""}`;
  const usd = Number(maxAiCostUsd(provider, model, bodyText).toFixed(6));
  const featureCap = charged ? null : aiFeatureCeiling(env, feature);
  let ceiling;
  let result;
  try {
    ceiling = charged ? await aiRunawayCeiling(env, now) : aiDailyCeiling(env);
    result = await env.WAITLIST_DB.prepare(RESERVE_AI)
      .bind(
        AI_SPEND_OWNER,
        day,
        vendor,
        usd,
        new Date(now).toISOString(),
        ceiling,
        featureCap,
        `%:${feature}`,
        charged ? 0 : 1
      )
      .run();
  } catch {
    throw new AiBudgetError(AI_PAUSED_MESSAGE, "no-counter");
  }
  if (Number(result?.meta?.changes || 0) !== 1) {
    const total = charged
      ? await spentUsd(env, AI_SPEND_OWNER, day, { failClosed: true })
      : await appPaidAiUsd(env, day, { failClosed: true });
    const whole = total + usd > ceiling + 1e-9;
    if (whole && charged) await alertAiRunawayOnce(env, day, now).catch(() => {});
    else if (whole) await alertAiCeilingOnce(env, day);
    throw new AiBudgetError(AI_PAUSED_MESSAGE, !whole ? "feature-share" : charged ? "runaway" : "ceiling");
  }
  return { day, vendor, usd };
}

/** @param {Env} env @param {{ day: string, vendor: string, usd: number }} reservation @param {unknown} actualUsd */
export async function settleAiSpend(env, reservation, actualUsd) {
  const delta = Number((Math.max(0, Number(actualUsd) || 0) - reservation.usd).toFixed(6));
  if (!delta) return;
  await env.WAITLIST_DB.prepare(SETTLE_AI)
    .bind(AI_SPEND_OWNER, reservation.day, reservation.vendor, delta, new Date().toISOString())
    .run()
    .catch(() => null);
}

/** @param {any} init @returns {string} */
function requestBodyText(init) {
  return typeof init?.body === "string" ? init.body : "";
}

/** @param {URL} url @param {any} init @returns {string} */
function requestModel(url, init) {
  const fromPath = url.pathname.match(/\/models\/([^/:]+)/)?.[1];
  if (fromPath) return decodeURIComponent(fromPath);
  try {
    return String(JSON.parse(String(init?.body || "{}"))?.model || "");
  } catch {
    return "";
  }
}

export { AI_PAUSED_MESSAGE, AiBudgetError, isAiBudgetError, installAiFetchGuard } from "./ai-spend-guard.js";

const AI_CALL_LOG = `INSERT INTO ai_call_log (at, day, feature, provider, model, status, outcome, input_tokens,
  output_tokens, searches, reserved_usd, usd, ms) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13)`;

/** @param {unknown} usd @returns {number} */
const roundUsd = (usd) => Number((Number(usd) || 0).toFixed(6));
/** @param {unknown} value @returns {number} */
const wholeCount = (value) => Math.max(0, Math.round(Number(value) || 0));

/** @param {Partial<Env> | null | undefined} env @param {any} call @param {number} [now] */
export async function logAiCall(env, call, now = Date.now()) {
  const row = {
    at: new Date(now).toISOString(),
    day: call.day || spendDay(now),
    feature: String(call.feature || ""),
    provider: String(call.provider || ""),
    model: String(call.model || "").slice(0, 120),
    status: wholeCount(call.status),
    outcome: String(call.outcome || "ok"),
    inputTokens: wholeCount(call.usage?.input),
    outputTokens: wholeCount(call.usage?.output),
    searches: wholeCount(call.usage?.searches),
    reservedUsd: roundUsd(call.reservedUsd),
    usd: roundUsd(call.usd),
    ms: wholeCount(call.ms)
  };
  console.info(JSON.stringify({ aiCall: row }));
  if (!env?.WAITLIST_DB) return row;
  await env.WAITLIST_DB.prepare(AI_CALL_LOG)
    .bind(
      row.at,
      row.day,
      row.feature,
      row.provider,
      row.model,
      row.status,
      row.outcome,
      row.inputTokens,
      row.outputTokens,
      row.searches,
      row.reservedUsd,
      row.usd,
      row.ms
    )
    .run()
    .catch((error) => console.error("AI call log write failed", error));
  return row;
}

/** @param {any} payload @param {string} requested @returns {string} */
function servedModel(payload, requested) {
  const served = payload?.model ?? payload?.modelVersion;
  return typeof served === "string" && served.trim() ? served.trim() : requested;
}

/** @param {any} env
 * @param {string} feature
 * @param {any} fetcher
 * @param {{ allowance?: any, charged?: boolean }} [options] charged: a customer's allowance already pays for this
 * call, so the app-wide AI ceiling only counts it and never stops it. allowance: charge the call's real cost to that
 * customer allowance (the most it can cost is held while it runs), and refuse it when the allowance is out.
 */
export function meteredAiFetch(env, feature, fetcher, { allowance = null, charged = false } = {}) {
  if (fetcher?.[AI_METERED]) return fetcher;
  const owned = Boolean(allowance || charged);
  /** @param {any} input @param {any} [init] */
  const metered = async (input, init) => {
    const url = requestUrl(input);
    const provider = url ? AI_PROVIDER_HOSTS[/** @type {keyof typeof AI_PROVIDER_HOSTS} */ (url.hostname)] : "";
    if (!provider) return fetcher(input, init);
    const model = requestModel(/** @type {URL} */ (url), init);
    const bodyText = requestBodyText(init);
    const held = allowance ? Number(maxAiCostUsd(provider, model, bodyText).toFixed(6)) : 0;
    if (allowance && !(await allowance.take(held, provider)))
      throw new AiBudgetError(allowancePausedMessage(allowance.refusedBy || "month"), "allowance");
    let reservation;
    try {
      reservation = await reserveAiSpend(env, { provider, model, feature, bodyText, charged: owned });
    } catch (error) {
      if (allowance) allowance.refund(held, provider);
      throw error;
    }
    /** @param {number} usd */
    const charge = async (usd) => {
      if (!allowance) return;
      allowance.refund(held, provider);
      if (usd > 0 && !(await allowance.take(usd, provider))) await allowance.owe?.(usd, provider);
    };
    const started = Date.now();
    const call = { day: reservation.day, feature, provider, model, reservedUsd: reservation.usd };
    let response;
    try {
      response = await fetcher(input, { ...init, [AI_SPEND_RESERVED]: true });
    } catch (error) {
      await logAiCall(env, { ...call, outcome: "threw", usd: reservation.usd, ms: Date.now() - started });
      throw error;
    }
    const ms = Date.now() - started;
    const status = Number(response?.status) || 0;
    if (!response?.ok) {
      await charge(0);
      await Promise.all([
        settleAiSpend(env, reservation, 0),
        logAiCall(env, { ...call, status, outcome: "http-error", usd: 0, ms })
      ]);
      return response;
    }
    const payload =
      typeof response.clone === "function"
        ? await response
            .clone()
            .json()
            .catch(() => null)
        : null;
    if (!payload) {
      await logAiCall(env, { ...call, status, outcome: "unread", usd: reservation.usd, ms });
      return response;
    }
    const answered = servedModel(payload, model);
    const usd = estimateAiCostUsd(provider, answered, payload);
    await charge(usd);
    await Promise.all([
      settleAiSpend(env, reservation, usd),
      logAiCall(env, { ...call, model: answered, status, outcome: "ok", usd, usage: aiUsage(provider, payload), ms })
    ]);
    return response;
  };
  /** @type {any} */ (metered)[AI_METERED] = true;
  return metered;
}

/** @param {Env} env @param {number} [now] @returns {Promise<number>} */
export async function browserSpentTodayUsd(env, now = Date.now()) {
  if (!env?.WAITLIST_DB) return 0;
  return spentUsd(env, BROWSER_SPEND_OWNER, spendDay(now));
}

/** @type {Record<string, (detail: any) => { what: string, until: string, setting: string }>} */
const FREE_CHECK_PAUSES = {
  spend: (detail) => ({
    what: `Browser time reached ${detail.spent} today, the free-check ceiling of ${detail.limit}.`,
    until: "midnight UTC",
    setting: "FREE_CHECK_BROWSER_DAILY_USD"
  }),
  hour: (detail) => ({
    what: `Free page checks reached the overall cap of ${detail.limit} this hour.`,
    until: "the top of the hour",
    setting: "PUBLIC_CHECK_HOURLY_CAP"
  }),
  day: (detail) => ({
    what: `Free page checks reached the overall cap of ${detail.limit} today.`,
    until: "midnight UTC",
    setting: "PUBLIC_CHECK_DAILY_CAP"
  })
};

/** @param {{ reason: string, day: string } & Record<string, unknown>} input */
export function buildFreeChecksPausedEmail({ reason, day, ...detail }) {
  const copy = FREE_CHECK_PAUSES[reason](detail);
  const heading = "Free page checks are paused";
  const after = `New free checks at /check get a "paused" message until ${copy.until} (${day} UTC). Paid audits and API checks keep running.`;
  return {
    subject: `${heading}: ${copy.what}`,
    text: `${copy.what} ${after} Raise ${copy.setting} to move the limit.`,
    html: [
      emailEyebrow("Ops alert", "accent"),
      emailHeading(heading),
      emailText(escapeHtml(copy.what)),
      emailText(escapeHtml(after)),
      emailText(`Raise <code>${copy.setting}</code> to move the limit.`, { html: true })
    ].join(""),
    preheader: `${copy.what} Paid audits keep running.`
  };
}

/** @param {Env} env @param {string} reason @param {Record<string, unknown>} [detail] @param {number} [now] */
export async function alertFreeChecksPausedOnce(env, reason, detail = {}, now = Date.now()) {
  if (!env?.WAITLIST_DB) return;
  const day = spendDay(now);
  if (!(await markOnce(env, FREE_CHECK_PAUSE_OWNER, day, reason))) return;
  await sendOpsAlert(env, buildFreeChecksPausedEmail({ reason, day, ...detail }));
}

/** @param {Env} env @param {number} seconds @param {number} [now] */
export async function recordBrowserSeconds(env, seconds, now = Date.now()) {
  if (!env?.WAITLIST_DB || !(seconds > 0)) return;
  await addGlobalSpend(env, BROWSER_SPEND_OWNER, "browser-rendering", browserCostUsd(seconds), now).catch(() => 0);
}

/** @param {Env} env @param {any} browser @param {() => number} [now] @returns {any} */
export function timedBrowser(env, browser, now = () => Date.now()) {
  if (!browser || typeof browser.close !== "function") return browser;
  const started = now();
  const close = browser.close.bind(browser);
  let recorded = false;
  /** @param {...unknown} args */
  browser.close = async (...args) => {
    try {
      return await close(...args);
    } finally {
      if (!recorded) {
        recorded = true;
        await recordBrowserSeconds(env, (now() - started) / 1000);
      }
    }
  };
  return browser;
}
