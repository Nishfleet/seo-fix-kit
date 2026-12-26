import { adminAccessStatus, adminDeniedJson, logAdminAction } from "../lib/auth.js";
import { jsonNoStore } from "../lib/http.js";
import { sendReportUnlockedEmail } from "../lib/report-grant-email.js";
import { REPORT_GRANT_RERUN_DAYS, bareHostSql, hasActiveReportGrant } from "../lib/paid-features.js";
import {
  REPORT_RETENTION_DAYS,
  preserveReportIds,
  protectedFixRequestForReport,
  protectedRepairExecutionForReport,
  reportRetentionDaysFor
} from "../lib/report-data.js";
import { cleanText, isSafeReportId, isoDaysFromNow, normalizeEmail } from "../lib/text.js";
import { bareHost } from "../../shared/url.js";

/** @typedef {{ id: string, owner_email: string, report_id: string, target_host: string, note: string, granted_by: string, granted_at: string, revoked_by: string | null, revoked_at: string | null, email_sent_at: string | null, email_error: string | null, previous_expires_at: string | null }} ReportGrantRow A report_grants row */
/** @typedef {{ id: string, target_host: string, expires_at: string | null }} GrantedReport */

const LIST_LIMIT = 100;
const NOTE_MAX = 300;

/** @param {Env} env @param {string} reportId */
async function stillProtected(env, reportId) {
  const otherGrant = await env.WAITLIST_DB.prepare(
    `SELECT 1 AS kept FROM report_grants WHERE report_id = ? AND revoked_at IS NULL LIMIT 1`
  )
    .bind(reportId)
    .first();
  if (otherGrant) return true;
  if (await protectedFixRequestForReport(env, reportId)) return true;
  return Boolean(await protectedRepairExecutionForReport(env, reportId));
}

const DAY_MS = 86_400_000;

/** @param {Env} env @param {ReportGrantRow} grant @param {string} now */
async function relockReruns(env, grant, now) {
  const host = siteHost(grant.target_host);
  if (!host) return;
  const windowEnd = new Date(Date.parse(grant.granted_at) + REPORT_GRANT_RERUN_DAYS * DAY_MS).toISOString();
  /** @type {D1Result<{ id: string, created_at: string }>} */
  const reruns = await env.WAITLIST_DB.prepare(
    `SELECT id, created_at FROM audit_reports WHERE owner_email = ? AND id != ? AND expires_at IS NULL
      AND ${bareHostSql("target_host")} = ? AND created_at >= ? AND created_at <= ?`
  )
    .bind(grant.owner_email, grant.report_id, host, grant.granted_at, windowEnd)
    .all();
  const rows = reruns.results || [];
  if (!rows.length) return;
  const days = await reportRetentionDaysFor(env, grant.owner_email);
  for (const row of rows) {
    if (await stillProtected(env, row.id)) continue;
    if (await hasActiveReportGrant(env, grant.owner_email, row.id)) continue;
    const usual = new Date(Date.parse(row.created_at) + days * DAY_MS).toISOString();
    await env.WAITLIST_DB.prepare(
      `UPDATE audit_reports SET expires_at = ?, updated_at = ? WHERE id = ? AND expires_at IS NULL`
    )
      .bind(usual > now ? usual : isoDaysFromNow(REPORT_RETENTION_DAYS), now, row.id)
      .run();
  }
}

/** @param {ReportGrantRow} row */
function grantView(row) {
  return {
    id: row.id,
    email: row.owner_email,
    reportId: row.report_id,
    host: row.target_host,
    note: row.note,
    grantedBy: row.granted_by,
    grantedAt: row.granted_at,
    revokedBy: row.revoked_by || null,
    revokedAt: row.revoked_at || null,
    emailSentAt: row.email_sent_at || null,
    emailError: row.email_error || null
  };
}

/** @param {unknown} value */
function siteHost(value) {
  const text = String(value || "")
    .trim()
    .toLowerCase();
  if (!text) return "";
  return bareHost(/^https?:\/\//.test(text) ? text : `https://${text}`);
}

/** @param {D1Database} db @param {string} ownerEmail @param {{ reportId: string, host: string }} target
 * @returns {Promise<GrantedReport | null>} */
async function reportToGrant(db, ownerEmail, { reportId, host }) {
  if (reportId) {
    if (!isSafeReportId(reportId)) return null;
    return db
      .prepare(`SELECT id, target_host, expires_at FROM audit_reports WHERE id = ? AND owner_email = ? LIMIT 1`)
      .bind(reportId, ownerEmail)
      .first();
  }
  return db
    .prepare(
      `SELECT id, target_host, expires_at FROM audit_reports WHERE owner_email = ? AND ${bareHostSql("target_host")} = ?
        ORDER BY created_at DESC LIMIT 1`
    )
    .bind(ownerEmail, host)
    .first();
}

/** @param {Request} request @param {Env} env @param {{ id: string, ownerEmail: string, report: GrantedReport }} grant */
async function emailTheUnlock(request, env, { id, ownerEmail, report }) {
  const origin = new URL(request.url).origin;
  const outcome = await sendReportUnlockedEmail(env, {
    to: ownerEmail,
    host: bareHost(`https://${report.target_host}`) || report.target_host,
    reportUrl: `${origin}/beta/reports/${encodeURIComponent(report.id)}`
  });
  await env.WAITLIST_DB.prepare(
    `UPDATE report_grants SET email_sent_at = ?, email_error = ? WHERE id = ? AND email_sent_at IS NULL`
  )
    .bind(outcome.sent ? new Date().toISOString() : null, outcome.sent ? null : outcome.error, id)
    .run();
}

/** @param {Request} request @param {Env} env */
export async function listReportGrants(request, env) {
  const admin = await adminAccessStatus(request, env, "list-report-grants");
  if (!admin.ok) return adminDeniedJson(admin);
  /** @type {D1Result<ReportGrantRow>} */
  const rows = await env.WAITLIST_DB.prepare(`SELECT * FROM report_grants ORDER BY granted_at DESC LIMIT ?`)
    .bind(LIST_LIMIT)
    .all();
  return jsonNoStore({ ok: true, grants: (rows.results || []).map((row) => grantView(row)) });
}

/** @param {Request} request @param {Env} env */
export async function createReportGrant(request, env) {
  const admin = await adminAccessStatus(request, env, "grant-report");
  if (!admin.ok) return adminDeniedJson(admin);
  /** @type {{ email?: unknown, reportId?: unknown, site?: unknown, note?: unknown } | null} */
  const body = await request.json().catch(() => ({}));
  const ownerEmail = normalizeEmail(body?.email || "");
  if (!ownerEmail) return jsonNoStore({ error: "Enter the account's email." }, 400);
  const reportId = String(body?.reportId || "").trim();
  const host = siteHost(body?.site);
  if (!reportId && !host) return jsonNoStore({ error: "Enter the client site or a report ID." }, 400);
  const db = env.WAITLIST_DB;
  const report = await reportToGrant(db, ownerEmail, { reportId, host });
  if (!report) {
    return jsonNoStore(
      { error: "That account has no report for this site yet. Ask them to run a check on it first." },
      404
    );
  }
  const now = new Date().toISOString();
  const id = crypto.randomUUID();
  const inserted = await db
    .prepare(
      `INSERT OR IGNORE INTO report_grants (id, owner_email, report_id, target_host, note, granted_by, granted_at,
        previous_expires_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .bind(
      id,
      ownerEmail,
      report.id,
      report.target_host || "",
      cleanText(body?.note || "", NOTE_MAX),
      admin.actorEmail,
      now,
      report.expires_at || null
    )
    .run();
  if (!inserted?.meta?.changes) {
    return jsonNoStore({ error: "This report is already unlocked for that account.", code: "ALREADY_GRANTED" }, 409);
  }
  await preserveReportIds(env, [report.id]);
  await logAdminAction(request, env, "grant-report", true, admin.actorEmail, `${ownerEmail} ${report.id}`);
  await emailTheUnlock(request, env, { id, ownerEmail, report });
  /** @type {ReportGrantRow | null} */
  const row = await db.prepare(`SELECT * FROM report_grants WHERE id = ?`).bind(id).first();
  return jsonNoStore({ ok: true, grant: grantView(/** @type {ReportGrantRow} inserted just above */ (row)) });
}

/** @param {Request} request @param {Env} env @param {{ id?: string } | undefined} params */
export async function revokeReportGrant(request, env, params) {
  const admin = await adminAccessStatus(request, env, "revoke-report-grant");
  if (!admin.ok) return adminDeniedJson(admin);
  const db = env.WAITLIST_DB;
  const now = new Date().toISOString();
  /** @type {ReportGrantRow | null} */
  const grant = await db
    .prepare(`UPDATE report_grants SET revoked_at = ?, revoked_by = ? WHERE id = ? AND revoked_at IS NULL RETURNING *`)
    .bind(now, admin.actorEmail, String(params?.id || ""))
    .first();
  if (!grant) return jsonNoStore({ error: "No active unlock with that ID." }, 404);
  if (grant.previous_expires_at && !(await stillProtected(env, grant.report_id))) {
    const restored =
      grant.previous_expires_at > now ? grant.previous_expires_at : isoDaysFromNow(REPORT_RETENTION_DAYS);
    await db
      .prepare(`UPDATE audit_reports SET expires_at = ?, updated_at = ? WHERE id = ? AND expires_at IS NULL`)
      .bind(restored, now, grant.report_id)
      .run();
  }
  await relockReruns(env, grant, now);
  await logAdminAction(
    request,
    env,
    "revoke-report-grant",
    true,
    admin.actorEmail,
    `${grant.owner_email} ${grant.report_id}`
  );
  return jsonNoStore({ ok: true, grant: grantView(grant) });
}
