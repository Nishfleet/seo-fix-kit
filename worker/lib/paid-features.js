import { FIX_REQUEST_PAID_LIKE } from "../../shared/billing-states.js";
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
export const REPORT_GRANT_RERUN_DAYS = 60;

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

export const FIX_KIT_UNLOCKED_STATUSES = FIX_REQUEST_PAID_LIKE;

export const DISPUTE_KEPT_EVENTS = ["dispute.won", "dispute.cancelled", "dispute.expired"];

export const MONEY_KEPT_SQL = `refunded_at IS NULL
       AND (dispute_event IS NULL OR dispute_event = '' OR dispute_event IN (${DISPUTE_KEPT_EVENTS.map((event) => `'${event}'`).join(", ")}))`;

export function keptFixPackSql({ includeTest = false } = {}) {
  return `delivered_at IS NOT NULL AND ${includeTest ? "" : "is_test = 0 AND "}payment_amount > 0 AND ${MONEY_KEPT_SQL}`;
}

export const KEPT_FIX_PACK_SQL = keptFixPackSql();

/** @param {Env} env
 * @param {string} ownerEmail
 * @param {string} reportId
 * @returns {Promise<boolean>}
 */
export async function hasPaidFixPackForReport(env, ownerEmail, reportId) {
  if (!ownerEmail || !reportId) return false;
  const row = await env.WAITLIST_DB.prepare(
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

/** @param {Env} env
 * @param {string} ownerEmail
 * @param {string} reportId
 * @returns {Promise<boolean>}
 */
export async function hasActiveReportGrant(env, ownerEmail, reportId) {
  if (!ownerEmail || !reportId) return false;
  const row = await env.WAITLIST_DB.prepare(
    `SELECT 1 AS granted FROM report_grants g WHERE g.owner_email = ? AND g.revoked_at IS NULL AND (g.report_id = ?
      OR (g.target_host != '' AND EXISTS (SELECT 1 FROM audit_reports r WHERE r.id = ? AND r.owner_email = g.owner_email
        AND ${bareHostSql("r.target_host")} = ${bareHostSql("g.target_host")} AND r.created_at >= g.granted_at
        AND r.created_at <= strftime('%Y-%m-%dT%H:%M:%fZ', g.granted_at, '+${REPORT_GRANT_RERUN_DAYS} days')))) LIMIT 1`
  )
    .bind(ownerEmail, reportId, reportId)
    .first();
  return Boolean(row);
}

/** @param {Env} env
 * @param {string} ownerEmail
 * @param {string} reportId
 * @returns {Promise<boolean>}
 */
export async function hasReportUnlock(env, ownerEmail, reportId) {
  if (await hasPaidFixPackForReport(env, ownerEmail, reportId)) return true;
  return hasActiveReportGrant(env, ownerEmail, reportId);
}

const FIX_PACK_WINDOW_SQL = `status IN (${FIX_KIT_UNLOCKED_STATUSES.map(() => "?").join(", ")}) AND ${MONEY_KEPT_SQL}
  AND paid_at IS NOT NULL AND paid_at <= ? AND ? <= strftime('%Y-%m-%dT%H:%M:%fZ', paid_at, '+${FIX_PACK_RERUN_DAYS} days')`;

/** @param {Env} env
 * @param {string} ownerEmail
 * @param {{ at: string, host?: string }} scope
 * @returns {Promise<boolean>}
 */
export async function hasFixPackInWindow(env, ownerEmail, { at, host }) {
  const hosts = host ? wwwPair(host) : [];
  const row = await env.WAITLIST_DB.prepare(
    `SELECT 1 AS paid FROM fix_requests WHERE owner_email = ?${host ? " AND target_host IN (?, ?)" : ""} AND
      ${FIX_PACK_WINDOW_SQL} LIMIT 1`
  )
    .bind(ownerEmail, ...hosts, ...FIX_KIT_UNLOCKED_STATUSES, at, at)
    .first();
  return Boolean(row);
}

/** @param {Env} env
 * @param {string} at
 * @returns {Promise<number>}
 */
export async function countFixPacksInWindow(env, at) {
  const row = await env.WAITLIST_DB.prepare(
    `SELECT COUNT(DISTINCT owner_email || '|' || target_host) AS packs FROM fix_requests WHERE ${FIX_PACK_WINDOW_SQL}`
  )
    .bind(...FIX_KIT_UNLOCKED_STATUSES, at, at)
    .first();
  return Number(row?.packs) || 0;
}

const AWAITING_DELIVERY_SQL = "status IN ('paid', 'in_progress') AND paid_at IS NOT NULL";

/** @param {Env} env
 * @param {string} ownerEmail
 * @param {string} host
 */
export async function fixPacksAwaitingDelivery(env, ownerEmail, host) {
  const { results = [] } = await env.WAITLIST_DB.prepare(
    `SELECT * FROM fix_requests WHERE owner_email = ? AND target_host IN (?, ?) AND ${AWAITING_DELIVERY_SQL}
      ORDER BY paid_at ASC LIMIT 5`
  )
    .bind(ownerEmail, ...wwwPair(host))
    .all();
  return results;
}

/** @param {Env} env
 * @param {{ paidBefore: string, paidSince: string, limit: number }} window
 */
export async function fixPacksDueRerun(env, { paidBefore, paidSince, limit }) {
  const { results = [] } = await env.WAITLIST_DB.prepare(
    `SELECT f.* FROM fix_requests f WHERE f.status IN ('paid', 'in_progress', 'delivered') AND ${MONEY_KEPT_SQL}
      AND f.paid_at IS NOT NULL AND f.paid_at <= ? AND f.paid_at >= ? AND COALESCE(f.is_test, 0) = 0 AND NOT EXISTS (SELECT 1 FROM audit_jobs j
      WHERE j.owner_email = f.owner_email AND ${bareHostSql("j.target_host")} = ${bareHostSql("f.target_host")} AND
      (j.created_at > ? OR j.status IN ('queued', 'running'))) ORDER BY f.paid_at ASC LIMIT ?`
  )
    .bind(paidBefore, paidSince, paidBefore, limit)
    .all();
  return results;
}

/** @param {Env} env
 * @param {string} ownerEmail
 * @param {readonly string[]} statuses
 * @returns {Promise<number>}
 */
export async function countFixRequestsIn(env, ownerEmail, statuses) {
  const row = await env.WAITLIST_DB.prepare(
    `SELECT COUNT(*) AS count FROM fix_requests WHERE owner_email = ? AND is_test = 0 AND status IN
      (${statuses.map(() => "?").join(", ")})`
  )
    .bind(ownerEmail, ...statuses)
    .first();
  return Number(row?.count) || 0;
}

/** @param {string} ownerColumn
 * @param {string} sinceColumn
 * @returns {string}
 */
export const fixPackPaidSinceSql = (ownerColumn, sinceColumn) =>
  `EXISTS (SELECT 1 FROM fix_requests f WHERE f.owner_email = ${ownerColumn} AND f.is_test = 0 AND f.paid_at >= ${sinceColumn})`;

/** @param {string} reportColumn
 * @param {string} ownerColumn
 * @returns {string}
 */
export const fixPackPaidForReportSql = (reportColumn, ownerColumn) =>
  `EXISTS (SELECT 1 FROM fix_requests f WHERE f.report_id = ${reportColumn} AND f.owner_email = ${ownerColumn} AND f.paid_at IS NOT NULL)`;

/** @param {string} idColumn
 * @returns {string}
 */
export const fixRequestOpenSql = (idColumn) =>
  `EXISTS (SELECT 1 FROM fix_requests WHERE fix_requests.id = ${idColumn} AND fix_requests.status IN ('paid', 'in_progress'))`;

/** @param {D1Database} db
 * @param {string} sinceIso
 */
export const fixPackPaymentsSince = (db, sinceIso) =>
  db
    .prepare(
      `SELECT lower(owner_email) AS owner, paid_at, payment_amount, payment_currency, refund_amount, refunded_at
        FROM fix_requests WHERE is_test = 0 AND payment_amount > 0 AND paid_at >= ?`
    )
    .bind(sinceIso);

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
