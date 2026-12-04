import { json } from "./http.js";

export const PAID_FEATURE_MESSAGE =
  "Branded client reports, custom report domains and the audit widget come with Agency Workspace. Choose it under Billing to turn them on.";

export const AGENCY_EXTRAS_GRANDFATHER_BEFORE = "2026-12-05T00:00:00Z";

/** @param {Env} env
 * @param {string} ownerEmail
 * @param {{ accessMode?: unknown } | null} [access]
 * @returns {Promise<boolean>}
 */
export async function hasPaidFixPack(env, ownerEmail, access = null) {
  if (access?.accessMode === "founder-override") return true;
  if (!ownerEmail) return false;
  const row = await env.WAITLIST_DB.prepare(`SELECT 1 AS paid FROM paid_owners WHERE owner_email = ? LIMIT 1`)
    .bind(ownerEmail)
    .first();
  return Boolean(row);
}

/** @param {Env} env
 * @param {string} ownerEmail
 * @param {{ accessMode?: unknown } | null} [access]
 * @returns {Promise<boolean>}
 */
export async function hasAgencyExtras(env, ownerEmail, access = null) {
  if (access?.accessMode === "founder-override") return true;
  if (!ownerEmail) return false;
  const row = await env.WAITLIST_DB.prepare(`SELECT 1 AS paid FROM agency_extras_owners WHERE owner_email = ? LIMIT 1`)
    .bind(ownerEmail)
    .first();
  return Boolean(row);
}

export const DATA_CONNECTION_MESSAGE =
  "Connecting Search Console, GA4 and Bing Webmaster Tools comes with a Fix Pack, Pro or Agency Workspace.";

export const FIX_KIT_UNLOCKED_STATUSES = ["paid", "in_progress", "delivered"];

export const DISPUTE_KEPT_EVENTS = ["dispute.won", "dispute.cancelled", "dispute.expired"];

export const MONEY_KEPT_SQL = `refunded_at IS NULL
       AND (dispute_event IS NULL OR dispute_event = '' OR dispute_event IN (${DISPUTE_KEPT_EVENTS.map((event) => `'${event}'`).join(", ")}))`;

/** @param {Env} env
 * @param {string} ownerEmail
 * @param {string} reportId
 * @returns {Promise<boolean>}
 */
export async function hasPaidFixPackForReport(env, ownerEmail, reportId) {
  if (!ownerEmail || !reportId) return false;
  const row = await env.WAITLIST_DB.prepare(
    // eslint-disable-next-line no-restricted-syntax -- unlocks one report for its own order, which the per-owner view cannot answer
    `SELECT status FROM fix_requests WHERE report_id = ? AND owner_email = ? AND status IN
      (${FIX_KIT_UNLOCKED_STATUSES.map(() => "?").join(", ")}) AND ${MONEY_KEPT_SQL} LIMIT 1`
  )
    .bind(reportId, ownerEmail, ...FIX_KIT_UNLOCKED_STATUSES)
    .first();
  return Boolean(row);
}

export function paidFeatureLockedResponse() {
  return json({ error: PAID_FEATURE_MESSAGE, code: "PAID_FEATURE_LOCKED" }, 402);
}

/** @param {Env} env
 * @param {string} ownerEmail
 * @param {{ accessMode?: unknown } | null} [access]
 * @returns {Promise<boolean>}
 */
export async function hasAnyPaidPlan(env, ownerEmail, access = null) {
  if (await hasPaidFixPack(env, ownerEmail, access)) return true;
  if (!ownerEmail) return false;
  const row = await env.WAITLIST_DB.prepare(
    `SELECT 1 AS paid FROM offer_entitlements WHERE owner_email = ? AND offer_key = 'proof_monitoring' AND status =
      'active' AND revoked_at IS NULL LIMIT 1`
  )
    .bind(ownerEmail)
    .first();
  return Boolean(row);
}
