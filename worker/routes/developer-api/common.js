/** @description What several developer API routes share: reading an audit id from the path, loading the report an API key may see, the repair queue overlay and the plan-required teaser lock. */
import { PLAN_REQUIRED_MESSAGE, hasFullReportAccess } from "../../lib/plan-access.js";
import { deriveRepairQueueItems } from "../../../shared/repair-queue.js";
import { deleteReportRowsWithBlobs, reportJsonForRow } from "../../lib/report-data.js";
import { isSafeReportId, isSafeUuid, parseJson } from "../../lib/text.js";
import { reportWithAuditRow } from "../../../shared/repair-action-rules.js";

/** @param {string} rawUrl @param {string} prefix @param {string} [suffix] @returns {string} */
export function apiAuditIdFromPath(rawUrl, prefix, suffix = "") {
  const pathname = new URL(rawUrl).pathname;
  const withoutPrefix = pathname.slice(prefix.length);
  const value = suffix && withoutPrefix.endsWith(suffix) ? withoutPrefix.slice(0, -suffix.length) : withoutPrefix;
  return decodeURIComponent(value.replace(/^\/|\/$/g, ""));
}

/** @param {Env} env @param {{ ownerEmail: string, accessMode?: unknown }} access @param {string} id
 * @param {{ allowTeaser?: boolean }} [options]
 */
export async function resolveApiAuditReport(env, access, id, { allowTeaser = false } = {}) {
  /** @type {Record<string, any> | null} */
  let job = null;
  let reportId = id;
  if (isSafeUuid(id)) {
    job = await env.WAITLIST_DB.prepare(`SELECT * FROM audit_jobs WHERE id = ? AND owner_email = ? LIMIT 1`)
      .bind(id, access.ownerEmail)
      .first();
    if (job?.id) reportId = job.report_id || "";
  }
  if (!reportId) {
    if (job?.status === "failed") return { ok: false, status: 409, error: job.error || "Audit failed." };
    return {
      ok: false,
      status: 409,
      error: "This audit is still running. Poll the audit status and try again when it finishes."
    };
  }
  if (!isSafeReportId(reportId)) return { ok: false, status: 404, error: "Report not found." };
  const locked = !(await hasFullReportAccess(env, access, reportId));
  if (locked && !allowTeaser) return { ok: false, status: 402, error: PLAN_REQUIRED_MESSAGE, lock: true };
  const row = await env.WAITLIST_DB.prepare(
    `SELECT id, report_json, owner_email, expires_at, url, target_host, created_at, updated_at FROM audit_reports WHERE
      id = ? AND owner_email = ? LIMIT 1`
  )
    .bind(reportId, access.ownerEmail)
    .first();
  if (!row?.report_json) {
    if (job?.status === "queued" || job?.status === "running")
      return {
        ok: false,
        status: 409,
        error: "This audit is still running. Poll the audit status and try again when it finishes."
      };
    return { ok: false, status: 404, error: "Report not found." };
  }
  if (row.expires_at && row.expires_at <= new Date().toISOString()) {
    const deleted = await deleteReportRowsWithBlobs(env, [{ id: reportId, report_json: row.report_json }]);
    if (!deleted.protectedIds.includes(reportId))
      return { ok: false, status: 404, error: "This report expired. Run a new audit to get a fresh report." };
    row.expires_at = null;
  }
  const reportJson = await reportJsonForRow(env, row);
  if (!reportJson) return { ok: false, status: 404, error: "Report not found." };
  const parsedReport = parseJson(reportJson, null);
  if (!parsedReport) return { ok: false, status: 404, error: "Report not found." };
  return { ok: true, locked, job, report: reportWithAuditRow(parsedReport, row, reportId) };
}

/** @param {Env} env @param {{ ownerEmail: string }} access @param {string} reportId @param {any} [report] */
export async function apiRepairQueueOverlay(env, access, reportId, report = {}) {
  if (!isSafeReportId(reportId)) return { items: [], byIssue: new Map() };
  const [queueRows, actionRows] = await Promise.all([
    env.WAITLIST_DB.prepare(`SELECT * FROM repair_queue_items WHERE report_id = ? AND owner_email = ?`)
      .bind(reportId, access.ownerEmail)
      .all(),
    env.WAITLIST_DB.prepare(
      `SELECT * FROM repair_agent_actions WHERE report_id = ? AND owner_email = ? ORDER BY updated_at DESC LIMIT 200`
    )
      .bind(reportId, access.ownerEmail)
      .all()
  ]);
  const items = deriveRepairQueueItems(report, queueRows.results, actionRows.results);
  return { items, byIssue: new Map(items.map((item) => [item.issueId, item])) };
}

/** @param {Request} request */
export const teaserLock = (request) => ({
  teaser: true,
  code: "PLAN_REQUIRED",
  message: PLAN_REQUIRED_MESSAGE,
  upgrade_url: `${new URL(request.url).origin}/pricing`
});
