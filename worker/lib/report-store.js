import { reportWithAuditRow } from "../../shared/repair-action-rules.js";
import { ownerReportRow, reportJsonForRow } from "./report-data.js";
import { parseJson } from "./text.js";

export async function parseReportRow(env, row) {
  if (!row?.report_json) return null;
  return parseJson(await reportJsonForRow(env, row), null);
}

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

export async function latestReportForHost(env, ownerEmail, siteHost) {
  const row = await env.WAITLIST_DB.prepare(
    `SELECT id, report_json FROM audit_reports WHERE owner_email = ? AND target_host IN (?, ?)
      ORDER BY created_at DESC LIMIT 1`
  )
    .bind(ownerEmail, siteHost, `www.${siteHost}`)
    .first();
  const report = await parseReportRow(env, row);
  return report ? { id: row.id, report } : null;
}

export async function readOwnedReport(env, access, reportId) {
  const row = await ownerReportRow(env, reportId, access);
  const parsed = row ? parseJson(row.report_json, null) : null;
  return parsed ? { row, report: reportWithAuditRow(parsed, row, reportId) } : null;
}
