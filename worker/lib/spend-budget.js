import { MONTHLY_DATA_BUDGET_USD, createAllowance, spendMonth } from "../../shared/spend-budget.js";
import { emailEyebrow, emailHeading, emailText } from "../../shared/email-layout.js";
import { escapeHtml } from "../../shared/html.js";
import { SUPPORT_EMAIL, emailSender, sendWorkerEmail } from "./email.js";
import { hasPaidFixPack } from "./paid-features.js";

const GLOBAL_OWNER = "*";
const GLOBAL_VENDOR = "all";
const DEFAULT_DAILY_CEILING_USD = 20;

export async function paidPlanKey(env, ownerEmail, accessMode) {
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
  return (await hasPaidFixPack(env, ownerEmail)) ? "fix_pack" : "";
}

export function dailyCeiling(env) {
  const raw = String(env?.DATA_SPEND_DAILY_USD ?? "").trim();
  const value = Number(raw);
  return raw && Number.isFinite(value) && value >= 0 ? value : DEFAULT_DAILY_CEILING_USD;
}

const spendDay = (now) => new Date(now).toISOString().slice(0, 10);

async function spentUsd(env, owner, period) {
  const row = await env.WAITLIST_DB.prepare(
    `SELECT COALESCE(SUM(usd), 0) AS usd FROM vendor_spend WHERE owner_email = ? AND month = ?`
  )
    .bind(owner, period)
    .first()
    .catch(() => null);
  return Number(row?.usd) || 0;
}

export async function monthlyAllowance(env, ownerEmail, plan, now = Date.now()) {
  const budget = MONTHLY_DATA_BUDGET_USD[plan] ?? 0;
  if (!env?.WAITLIST_DB) return createAllowance(Math.min(budget, dailyCeiling(env)), 0);
  const [ownerSpent, todaySpent] = await Promise.all([
    plan === "founder" || !ownerEmail ? 0 : spentUsd(env, ownerEmail, spendMonth(now)),
    spentUsd(env, GLOBAL_OWNER, spendDay(now))
  ]);
  const ownerLeft = Math.max(0, budget - ownerSpent);
  const globalLeft = Math.max(0, dailyCeiling(env) - todaySpent);
  return createAllowance(Math.min(ownerLeft, globalLeft), 0);
}

const UPSERT_SPEND = `INSERT INTO vendor_spend (owner_email, month, vendor, calls, usd, updated_at)
  VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT (owner_email, month, vendor) DO UPDATE SET
  calls = calls + excluded.calls, usd = usd + excluded.usd, updated_at = excluded.updated_at`;

export async function recordSpend(env, ownerEmail, vendor, allowance, now = Date.now()) {
  if (!allowance?.calls || !env?.WAITLIST_DB) return;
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

export function buildSpendCeilingEmail({ spent, limit, day }) {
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

async function alertCeiling(env, today, ceiling, day) {
  if (!env?.EMAIL || !emailSender(env)) return;
  const spent = `$${today.toFixed(2)}`;
  const limit = `$${ceiling}`;
  await sendWorkerEmail(env, {
    to: SUPPORT_EMAIL,
    ...buildSpendCeilingEmail({ spent, limit, day }),
    tag: "ops-alert"
  }).catch(() => {});
}
