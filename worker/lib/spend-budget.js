import { AI_PROVIDER_HOSTS, browserCostUsd, estimateAiCostUsd } from "../../shared/ai-pricing.js";
import { MONTHLY_DATA_BUDGET_USD, createAllowance, spendMonth } from "../../shared/spend-budget.js";
import { emailEyebrow, emailHeading, emailText } from "../../shared/email-layout.js";
import { escapeHtml } from "../../shared/html.js";
import { SUPPORT_EMAIL, emailSender, sendWorkerEmail } from "./email.js";
import { FIX_KIT_UNLOCKED_STATUSES, FIX_PACK_RERUN_DAYS, MONEY_KEPT_SQL } from "./paid-features.js";
import { sendPushAlert } from "./push-alerts.js";
import { dataCreditsUsd } from "./addons.js";
import { allowanceSummary } from "../../shared/pricing-flags.js";

const GLOBAL_OWNER = "*";
const GLOBAL_VENDOR = "all";
const DEFAULT_DAILY_CEILING_USD = 20;
const DEFAULT_AI_DAILY_CEILING_USD = 25;
export const AI_SPEND_OWNER = "*ai";
export const BROWSER_SPEND_OWNER = "*browser";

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

async function fixPackCovers(env, ownerEmail, scope) {
  if (scope?.reportId) {
    const host = await reportHost(env, ownerEmail, scope.reportId);
    return host ? fixPackCovers(env, ownerEmail, { host }) : false;
  }
  if (!scope?.host) return false;
  const at = scope.at || new Date().toISOString();
  const row = await env.WAITLIST_DB.prepare(
    // eslint-disable-next-line no-restricted-syntax -- a Fix Pack covers one site's reruns, which the per-owner paid view cannot answer
    `SELECT 1 AS paid FROM fix_requests WHERE owner_email = ? AND target_host = ? AND status IN
      (${FIX_KIT_UNLOCKED_STATUSES.map(() => "?").join(", ")}) AND ${MONEY_KEPT_SQL} AND paid_at IS NOT NULL AND
      paid_at <= ? AND ? <= strftime('%Y-%m-%dT%H:%M:%fZ', paid_at, '+${FIX_PACK_RERUN_DAYS} days') LIMIT 1`
  )
    .bind(ownerEmail, scope.host, ...FIX_KIT_UNLOCKED_STATUSES, at, at)
    .first()
    .catch(() => null);
  return Boolean(row);
}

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

function ceilingFrom(raw, fallback) {
  const text = String(raw ?? "").trim();
  const value = Number(text);
  return text && Number.isFinite(value) && value >= 0 ? value : fallback;
}

export const dailyCeiling = (env) => ceilingFrom(env?.DATA_SPEND_DAILY_USD, DEFAULT_DAILY_CEILING_USD);

export const aiDailyCeiling = (env) => ceilingFrom(env?.AI_SPEND_DAILY_USD, DEFAULT_AI_DAILY_CEILING_USD);

const spendDay = (now) => new Date(now).toISOString().slice(0, 10);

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

function previousMonth(month) {
  const [year, monthNumber] = month.split("-").map(Number);
  return new Date(Date.UTC(year, monthNumber - 2, 1)).toISOString().slice(0, 7);
}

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

export async function monthlyAllowance(env, ownerEmail, plan, now = Date.now()) {
  const planBudget = MONTHLY_DATA_BUDGET_USD[plan] ?? 0;
  if (!env?.WAITLIST_DB) return createAllowance(Math.min(planBudget, dailyCeiling(env)), 0);
  const metered = plan !== "founder" && Boolean(ownerEmail);
  const [ownerSpent, todaySpent, credits] = await Promise.all([
    metered ? spentUsd(env, ownerEmail, spendMonth(now), { failClosed: true }) : 0,
    spentUsd(env, GLOBAL_OWNER, spendDay(now), { failClosed: true }),
    metered && plan ? creditsWithCarryover(env, ownerEmail, plan, spendMonth(now)) : 0
  ]);
  const budget = planBudget + credits;
  const ownerLeft = Math.max(0, budget - ownerSpent);
  const globalLeft = Math.max(0, dailyCeiling(env) - todaySpent);
  const limits = [{ owner: GLOBAL_OWNER, period: spendDay(now), vendor: GLOBAL_VENDOR, cap: dailyCeiling(env) }];
  if (metered) limits.push({ owner: ownerEmail, period: spendMonth(now), vendor: RESERVED_VENDOR, cap: budget });
  return reservingAllowance(env, limits, Math.min(ownerLeft, globalLeft), { ownerEmail, now });
}

const RESERVED_VENDOR = "reserved";
const RESERVE_SPEND = `INSERT INTO vendor_spend (owner_email, month, vendor, calls, usd, updated_at)
  SELECT ?1, ?2, ?3, 1, ?4, ?5
   WHERE (SELECT COALESCE(SUM(usd), 0) FROM vendor_spend WHERE owner_email = ?1 AND month = ?2) + ?4 <= ?6 + 1e-9
  ON CONFLICT (owner_email, month, vendor) DO UPDATE SET
  calls = calls + 1, usd = usd + excluded.usd, updated_at = excluded.updated_at`;
const RELEASE_SPEND = `UPDATE vendor_spend SET calls = MAX(0, calls - ?4), usd = MAX(0, usd - ?5), updated_at = ?6
  WHERE owner_email = ?1 AND month = ?2 AND vendor = ?3`;

function reservingAllowance(env, limits, startLeft, { ownerEmail, now }) {
  const db = env.WAITLIST_DB;
  const stamp = () => new Date(now).toISOString();
  let left = Math.max(0, startLeft);
  let used = 0;
  let calls = 0;
  let settled = false;
  const pending = [];
  const release = (taken, usd, count = 1) =>
    Promise.all(
      taken.map((limit) =>
        db.prepare(RELEASE_SPEND).bind(limit.owner, limit.period, limit.vendor, count, usd, stamp()).run()
      )
    );
  const reserveAll = async (cost) => {
    const taken = [];
    try {
      for (const limit of limits) {
        const result = await db
          .prepare(RESERVE_SPEND)
          .bind(limit.owner, limit.period, limit.vendor, cost, stamp(), limit.cap)
          .run();
        if (Number(result?.meta?.changes || 0) !== 1) {
          await release(taken, cost);
          return false;
        }
        taken.push(limit);
      }
      return true;
    } catch {
      await release(taken, cost).catch(() => {});
      return false;
    }
  };
  return {
    async take(costUsd) {
      const cost = Math.max(0, Number(costUsd) || 0);
      if (cost > left + 1e-9) return false;
      left -= cost;
      if (cost > 0 && !(await reserveAll(cost))) {
        left = 0;
        return false;
      }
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
      if (cost > 0) pending.push(release(limits, cost).catch(() => {}));
    },
    async settle(vendor) {
      await Promise.all(pending);
      if (settled || !calls) return;
      settled = true;
      if (!ownerEmail || !vendor || vendor === RESERVED_VENDOR) return;
      const amount = Number(used.toFixed(6));
      const owner = limits.find((limit) => limit.vendor === RESERVED_VENDOR);
      const byVendor = db.prepare(UPSERT_SPEND).bind(ownerEmail, spendMonth(now), vendor, calls, amount, stamp());
      if (!owner) return void (await byVendor.run());
      const unreserve = db.prepare(RELEASE_SPEND).bind(owner.owner, owner.period, owner.vendor, calls, amount, stamp());
      await db.batch([unreserve, byVendor]);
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

export async function dataAllowanceForOwner(env, ownerEmail, accessMode = "", now = Date.now()) {
  const plan = await paidPlanKey(env, ownerEmail, accessMode);
  const month = spendMonth(now);
  if (!plan || plan === "founder" || !ownerEmail || !env?.WAITLIST_DB) {
    return { plan, month, ...allowanceSummary({ budgetUsd: plan === "founder" ? Infinity : 0, spentUsd: 0 }) };
  }
  const [spent, credits] = await Promise.all([
    spentUsd(env, ownerEmail, month),
    creditsWithCarryover(env, ownerEmail, plan, month)
  ]);
  return {
    plan,
    month,
    ...allowanceSummary({ budgetUsd: MONTHLY_DATA_BUDGET_USD[plan] ?? 0, creditsUsd: credits, spentUsd: spent })
  };
}

const UPSERT_SPEND = `INSERT INTO vendor_spend (owner_email, month, vendor, calls, usd, updated_at)
  VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT (owner_email, month, vendor) DO UPDATE SET
  calls = calls + excluded.calls, usd = usd + excluded.usd, updated_at = excluded.updated_at`;

export async function recordSpend(env, ownerEmail, vendor, allowance, now = Date.now()) {
  if (!env?.WAITLIST_DB) return;
  if (typeof allowance?.settle === "function") {
    try {
      await allowance.settle(vendor);
      if (!allowance.calls) return;
      const day = spendDay(now);
      const today = await spentUsd(env, GLOBAL_OWNER, day);
      const ceiling = dailyCeiling(env);
      if (today >= ceiling && today - allowance.used < ceiling) await alertCeiling(env, today, ceiling, day);
    } catch {
      return;
    }
    return;
  }
  if (!allowance?.calls) return;
  const stamp = new Date(now).toISOString();
  const day = spendDay(now);
  const keys = [[GLOBAL_OWNER, day, GLOBAL_VENDOR]];
  if (ownerEmail) keys.push([ownerEmail, spendMonth(now), vendor]);
  try {
    for (const key of keys) {
      await env.WAITLIST_DB.prepare(UPSERT_SPEND)
        .bind(...key, allowance.calls, allowance.used, stamp)
        .run();
    }
    const today = await spentUsd(env, GLOBAL_OWNER, day);
    const ceiling = dailyCeiling(env);
    if (today >= ceiling && today - allowance.used < ceiling) await alertCeiling(env, today, ceiling, day);
  } catch {
    return;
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
    calls: "Estimated AI provider calls (AI visibility, report and app translation, ad copy)",
    after: "Calls keep running: check the provider consoles and their hard caps.",
    setting: "AI_SPEND_DAILY_USD",
    preheader: "Check the AI provider consoles."
  }
};

export function buildSpendCeilingEmail({ spent, limit, day, kind = "data" }) {
  if (kind === "ai") {
    const copy = CEILING_COPY.ai;
    return {
      subject: `${copy.what} spend hit the ${limit} daily ceiling`,
      text: `${copy.calls} reached ${spent} on ${day} UTC, the daily ceiling of ${limit}. ${copy.after} Raise ${copy.setting} to move the ceiling.`,
      html: [
        emailEyebrow("Ops alert", "bad"),
        emailHeading(`${copy.what} spend hit the ${limit} daily ceiling`),
        emailText(
          `${escapeHtml(copy.calls)} reached <strong style="font-weight:600">${escapeHtml(spent)}</strong> on ${escapeHtml(day)} UTC, the daily ceiling of ${escapeHtml(limit)}.`,
          { html: true }
        ),
        emailText(`${escapeHtml(copy.after)} Raise <code>${copy.setting}</code> to move the ceiling.`, { html: true })
      ].join(""),
      preheader: `${spent} spent on ${day} UTC. ${copy.preheader}`
    };
  }
  return {
    subject: `Google data spend hit the ${limit} daily ceiling`,
    text: `Paid Google data calls (rank checks, AI Overviews, Maps grid) reached ${spent} on ${day} UTC, the daily ceiling of ${limit}. No more paid calls run until midnight UTC. Raise DATA_SPEND_DAILY_USD to allow more.`,
    html: [
      emailEyebrow("Ops alert", "bad"),
      emailHeading(`Google data spend hit the ${limit} daily ceiling`),
      emailText(
        `Paid Google data calls (rank checks, AI Overviews, Maps grid) reached <strong style="font-weight:600">${escapeHtml(spent)}</strong> on ${escapeHtml(day)} UTC, the daily ceiling of ${escapeHtml(limit)}.`,
        { html: true }
      ),
      emailText(
        `No more paid calls run until midnight UTC. Raise <code style="font-family:ui-monospace,Menlo,Consolas,monospace;font-size:14px">DATA_SPEND_DAILY_USD</code> to allow more.`,
        { html: true }
      )
    ].join(""),
    preheader: `${spent} spent on ${day} UTC. Paid calls are paused until midnight UTC.`
  };
}

async function alertCeiling(env, today, ceiling, day, kind = "data") {
  const spent = `$${today.toFixed(2)}`;
  const limit = `$${ceiling}`;
  const email = buildSpendCeilingEmail({ spent, limit, day, kind });
  await sendPushAlert(env, email.subject).catch(() => 0);
  if (!env?.EMAIL || !emailSender(env)) return;
  await sendWorkerEmail(env, { to: SUPPORT_EMAIL, ...email, tag: "ops-alert" }).catch(() => {});
}

async function addGlobalSpend(env, owner, vendor, usd, now) {
  const day = spendDay(now);
  await env.WAITLIST_DB.prepare(UPSERT_SPEND).bind(owner, day, vendor, 1, usd, new Date(now).toISOString()).run();
  return spentUsd(env, owner, day);
}

export async function recordAiSpend(env, { provider, model, feature, payload }, now = Date.now()) {
  if (!env?.WAITLIST_DB || !provider) return 0;
  const usd = estimateAiCostUsd(provider, model, payload);
  try {
    const today = await addGlobalSpend(env, AI_SPEND_OWNER, `${provider}:${feature}`, usd, now);
    const ceiling = aiDailyCeiling(env);
    if (today >= ceiling && today - usd < ceiling) await alertCeiling(env, today, ceiling, spendDay(now), "ai");
  } catch {
    return usd;
  }
  return usd;
}

function requestModel(url, init) {
  const fromPath = url.pathname.match(/\/models\/([^/:]+)/)?.[1];
  if (fromPath) return decodeURIComponent(fromPath);
  try {
    return String(JSON.parse(String(init?.body || "{}"))?.model || "");
  } catch {
    return "";
  }
}

export function meteredAiFetch(env, feature, fetcher) {
  return async (input, init) => {
    const response = await fetcher(input, init);
    let url;
    try {
      url = new URL(typeof input === "string" ? input : input.url);
    } catch {
      return response;
    }
    const provider = AI_PROVIDER_HOSTS[url.hostname];
    if (!provider || !env?.WAITLIST_DB || !response?.ok || typeof response.clone !== "function") return response;
    const payload = await response
      .clone()
      .json()
      .catch(() => null);
    if (payload) await recordAiSpend(env, { provider, model: requestModel(url, init), feature, payload });
    return response;
  };
}

export async function recordBrowserSeconds(env, seconds, now = Date.now()) {
  if (!env?.WAITLIST_DB || !(seconds > 0)) return;
  await addGlobalSpend(env, BROWSER_SPEND_OWNER, "browser-rendering", browserCostUsd(seconds), now).catch(() => 0);
}

export function timedBrowser(env, browser, now = () => Date.now()) {
  if (!browser || typeof browser.close !== "function") return browser;
  const started = now();
  const close = browser.close.bind(browser);
  let recorded = false;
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
