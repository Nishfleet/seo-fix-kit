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

export const AGENCY_WORKSPACE_MESSAGE = "This comes with Agency Workspace. Choose it under Billing to turn it on.";

export const AGENCY_WORKSPACE_OWNERS_SQL = `SELECT owner_email FROM offer_entitlements WHERE offer_key =
  'agency_workspace' AND status = 'active' AND revoked_at IS NULL`;

/** @param {Env} env
 * @param {string} ownerEmail
 * @param {{ accessMode?: unknown } | null} [access]
 * @returns {Promise<boolean>}
 */
export async function hasAgencyWorkspace(env, ownerEmail, access = null) {
  if (access?.accessMode === "founder-override") return true;
  if (!ownerEmail) return false;
  const row = await env.WAITLIST_DB.prepare(
    `SELECT 1 AS paid FROM (${AGENCY_WORKSPACE_OWNERS_SQL}) w WHERE w.owner_email = ? LIMIT 1`
  )
    .bind(ownerEmail)
    .first();
  return Boolean(row);
}

export const SUBSCRIPTION_MESSAGE =
  "This keeps running every day, so it comes with Pro and Agency Workspace. A Fix Pack is one-time and doesn't include it.";

export const SUBSCRIPTION_OWNERS_SQL = `SELECT owner_email FROM offer_entitlements WHERE offer_key IN
  ('proof_monitoring', 'agency_workspace') AND status = 'active' AND revoked_at IS NULL`;

/** @param {Env} env
 * @param {string} ownerEmail
 * @param {{ accessMode?: unknown } | null} [access]
 * @returns {Promise<boolean>}
 */
export async function hasSubscriptionPlan(env, ownerEmail, access = null) {
  if (access?.accessMode === "founder-override") return true;
  if (!ownerEmail) return false;
  const row = await env.WAITLIST_DB.prepare(
    `SELECT 1 AS paid FROM (${SUBSCRIPTION_OWNERS_SQL}) s WHERE s.owner_email = ? LIMIT 1`
  )
    .bind(ownerEmail)
    .first();
  return Boolean(row);
}

export function agencyWorkspaceLockedResponse() {
  return json({ error: AGENCY_WORKSPACE_MESSAGE, code: "PAID_FEATURE_LOCKED" }, 402);
}

export const DATA_CONNECTION_MESSAGE =
  "Connecting Search Console, GA4 and Bing Webmaster Tools comes with Pro or Agency Workspace, or with a Fix Pack for the 30 days after you buy it, on that site.";

export const FIX_PACK_RERUN_DAYS = 30;

/** @param {string} column */
export const bareHostSql = (column) =>
  `(CASE WHEN ${column} LIKE 'www.%' THEN substr(${column}, 5) ELSE ${column} END)`;

/** @param {string} host */
export function wwwPair(host) {
  const bare = String(host || "")
    .toLowerCase()
    .replace(/^www\./, "");
  return [bare, `www.${bare}`];
}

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
    `SELECT f.status FROM fix_requests f WHERE f.owner_email = ? AND f.status IN
      (${FIX_KIT_UNLOCKED_STATUSES.map(() => "?").join(", ")}) AND ${MONEY_KEPT_SQL} AND (f.report_id = ? OR
      f.final_report_id = ? OR EXISTS (SELECT 1 FROM audit_jobs j WHERE j.report_id = ? AND j.owner_email =
      f.owner_email AND ${bareHostSql("j.target_host")} = ${bareHostSql("f.target_host")} AND f.paid_at IS NOT NULL AND j.created_at >= f.paid_at AND
      j.created_at <= strftime('%Y-%m-%dT%H:%M:%fZ', f.paid_at, '+${FIX_PACK_RERUN_DAYS} days'))) LIMIT 1`
  )
    .bind(ownerEmail, ...FIX_KIT_UNLOCKED_STATUSES, reportId, reportId, reportId)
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
