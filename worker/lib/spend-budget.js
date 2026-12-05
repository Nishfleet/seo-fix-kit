import { MONTHLY_DATA_BUDGET_USD, createAllowance, spendMonth } from "../../shared/spend-budget.js";
import { hasPaidFixPack } from "./paid-features.js";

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

export async function monthlyAllowance(env, ownerEmail, plan, now = Date.now()) {
  const budget = MONTHLY_DATA_BUDGET_USD[plan] ?? 0;
  if (plan === "founder" || !ownerEmail || !env?.WAITLIST_DB) return createAllowance(budget, 0);
  const row = await env.WAITLIST_DB.prepare(
    `SELECT COALESCE(SUM(usd), 0) AS usd FROM vendor_spend WHERE owner_email = ? AND month = ?`
  )
    .bind(ownerEmail, spendMonth(now))
    .first()
    .catch(() => null);
  return createAllowance(budget, Number(row?.usd) || 0);
}

export async function recordSpend(env, ownerEmail, vendor, allowance, now = Date.now()) {
  if (!ownerEmail || !allowance?.calls || !env?.WAITLIST_DB) return;
  await env.WAITLIST_DB.prepare(
    `INSERT INTO vendor_spend (owner_email, month, vendor, calls, usd, updated_at) VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT (owner_email, month, vendor) DO UPDATE SET calls = calls + excluded.calls,
       usd = usd + excluded.usd, updated_at = excluded.updated_at`
  )
    .bind(ownerEmail, spendMonth(now), vendor, allowance.calls, allowance.used, new Date(now).toISOString())
    .run()
    .catch(() => {});
}
