import { json } from "./http.js";

export const PAID_FEATURE_MESSAGE =
  "Branded client reports, custom report domains and the audit widget come with the Fix Pack. Buy one on any report with open problems to unlock them.";

/** @param {Env} env
 * @param {string} ownerEmail
 * @param {{ accessMode?: unknown } | null} [access]
 * @returns {Promise<boolean>}
 */
export async function hasPaidFixPack(env, ownerEmail, access = null) {
  if (access?.accessMode === "founder-override") return true;
  if (!env.WAITLIST_DB || !ownerEmail) return false;
  const row = await env.WAITLIST_DB.prepare(`SELECT 1 AS paid FROM paid_owners WHERE owner_email = ? LIMIT 1`)
    .bind(ownerEmail)
    .first();
  return Boolean(row);
}

export const FIX_KIT_UNLOCKED_STATUSES = ["paid", "in_progress", "delivered"];

/** @param {Env} env
 * @param {string} ownerEmail
 * @param {string} reportId
 * @returns {Promise<boolean>}
 */
export async function hasPaidFixPackForReport(env, ownerEmail, reportId) {
  if (!env.WAITLIST_DB || !ownerEmail || !reportId) return false;
  const row = await env.WAITLIST_DB.prepare(
    // eslint-disable-next-line no-restricted-syntax -- unlocks one report for its own order, which the per-owner view cannot answer
    `SELECT status FROM fix_requests
     WHERE report_id = ? AND owner_email = ? AND status IN (${FIX_KIT_UNLOCKED_STATUSES.map(() => "?").join(", ")})
     LIMIT 1`
  )
    .bind(reportId, ownerEmail, ...FIX_KIT_UNLOCKED_STATUSES)
    .first();
  return Boolean(row);
}

export function paidFeatureLockedResponse() {
  return json({ error: PAID_FEATURE_MESSAGE, code: "PAID_FEATURE_LOCKED" }, 402);
}
