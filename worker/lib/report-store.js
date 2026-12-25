import { reportWithAuditRow } from "../../shared/repair-action-rules.js";
import { ownerReportRow, reportJsonForRow } from "./report-data.js";
import { parseJson } from "./text.js";

/** @typedef {import("./report-data.js").ReportRow} ReportRow */
/** @typedef {import("./report-data.js").ReportAccess} ReportAccess */

/** @param {Env} env @param {{ report_json?: unknown } | null | undefined} row */
export async function parseReportRow(env, row) {
  if (!row?.report_json) return null;
  return parseJson(await reportJsonForRow(env, row), null);
}

/** @param {Env} env @param {unknown} reportId @param {{ ownerEmail?: unknown }} [options] */
export async function readReport(env, reportId, { ownerEmail } = {}) {
  if (!reportId) return null;
  const row = await (
    ownerEmail
      ? env.WAITLIST_DB.prepare(`SELECT report_json FROM audit_reports WHERE id = ? AND owner_email = ? LIMIT 1`).bind(
          reportId,
          ownerEmail
        )
      : env.WAITLIST_DB.prepare(`SELECT report_json FROM audit_reports WHERE id = ? LIMIT 1`).bind(reportId)
  ).first();
  return parseReportRow(env, row);
}

/** @param {Env} env @param {unknown} ownerEmail @param {unknown} siteHost */
export async function latestReportForHost(env, ownerEmail, siteHost) {
  const row = await env.WAITLIST_DB.prepare(
    `SELECT id, report_json FROM audit_reports WHERE owner_email = ? AND target_host IN (?, ?)
      ORDER BY created_at DESC LIMIT 1`
  )
    .bind(ownerEmail, siteHost, `www.${siteHost}`)
    .first();
  const report = await parseReportRow(env, row);
  return row && report ? { id: row.id, report } : null;
}

/** @param {Env} env @param {ReportAccess} access @param {string} reportId
 * @returns {Promise<{ row: ReportRow, report: ReturnType<typeof reportWithAuditRow> } | null>} */
export async function readOwnedReport(env, access, reportId) {
  const row = await ownerReportRow(env, reportId, access);
  const parsed = row ? parseJson(row.report_json, null) : null;
  return row && parsed ? { row, report: reportWithAuditRow(parsed, row, reportId) } : null;
}
