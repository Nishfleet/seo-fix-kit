import { logFixRequestEvent, notifyFixRequestStatus, validateFinalReportForFixRequest } from "../routes/billing.js";
import { syncRepairProposalDeliveryState } from "../routes/admin.js";
import { preserveFixRequestReports } from "./report-data.js";
import { repairProposalSummaryForFixRequest } from "./repair-proposal-summary.js";
import { isoDaysFromDate, safeHostname } from "./text.js";

const OPEN_STATUSES = ["paid", "in_progress"];
const RERUN_AFTER_DAYS = 3;
const RERUN_FOR_DAYS = 30;

function improved(proof) {
  if (!proof) return false;
  if (proof.afterScore < proof.beforeScore) return false;
  return proof.afterScore > proof.beforeScore || proof.afterFindings < proof.beforeFindings;
}

function deliveryNote(proof) {
  const fixed = Math.max(0, proof.beforeFindings - proof.afterFindings);
  return `Your re-audit scored ${proof.afterScore}, up from ${proof.beforeScore}, with ${fixed} finding${
    fixed === 1 ? "" : "s"
  } fixed and ${proof.afterFindings} left. The before-and-after report is at the link.`;
}

async function deliverFixPackFromReport(env, fixRequest, reportId, appOrigin, now = new Date().toISOString()) {
  if (!OPEN_STATUSES.includes(fixRequest?.status) || !fixRequest.paid_at) return { status: "skipped" };
  const final = await validateFinalReportForFixRequest(env, fixRequest, reportId);
  if (!final.ok) return { status: "skipped", reason: final.error };
  const proof = final.beforeAfterSummary;
  if (!improved(proof)) return { status: "waiting", reason: "The re-audit shows no improvement yet." };
  const proposals = await repairProposalSummaryForFixRequest(env, fixRequest.id, fixRequest.owner_email);
  if (proposals.status === "unavailable") return { status: "waiting", reason: "Repair proposals unavailable." };
  if (proposals.status === "ready" && proposals.executable > 0 && proposals.approvedExecutable < 1) {
    return { status: "waiting", reason: "No repair proposal approved yet." };
  }
  const deliveryUrl = `${appOrigin.replace(/\/+$/, "")}/beta/reports/${encodeURIComponent(reportId)}`;
  const customerNote = deliveryNote(proof);
  const updated = await env.WAITLIST_DB.prepare(
    `UPDATE fix_requests
     SET status = 'delivered',
         customer_note = ?,
         delivery_url = ?,
         final_report_id = ?,
         before_after_summary_json = ?,
         delivered_at = COALESCE(delivered_at, ?),
         updated_at = ?
     WHERE id = ? AND status IN ('paid', 'in_progress')`
  )
    .bind(customerNote, deliveryUrl, reportId, JSON.stringify(proof), now, now, fixRequest.id)
    .run();
  if (Number(updated?.meta?.changes || 0) !== 1) return { status: "skipped", reason: "Already moved on." };
  await syncRepairProposalDeliveryState(env, {
    fixRequestId: fixRequest.id,
    status: "delivered",
    deliveryUrl,
    finalReportId: reportId,
    now
  });
  await logFixRequestEvent(env, {
    fixRequestId: fixRequest.id,
    event: "auto_delivered",
    actorType: "system",
    fromStatus: fixRequest.status,
    toStatus: "delivered",
    reason: "Re-audit after payment showed the fixes landed.",
    detail: { finalReportId: reportId, deliveryUrl }
  });
  const row = await env.WAITLIST_DB.prepare("SELECT * FROM fix_requests WHERE id = ? LIMIT 1")
    .bind(fixRequest.id)
    .first();
  await preserveFixRequestReports(env, row);
  await notifyFixRequestStatus(env, row, "delivered");
  return { status: "delivered", proof };
}

async function deliverFixPacksForReport(env, report, appOrigin) {
  const host = report?.target_host || safeHostname(report?.url || "");
  if (!env.WAITLIST_DB || !report?.id || !report.owner_email || !host) return [];
  const open = await env.WAITLIST_DB.prepare(
    // eslint-disable-next-line no-restricted-syntax -- finds orders still awaiting delivery, which the per-owner paid view cannot answer
    `SELECT * FROM fix_requests
     WHERE owner_email = ? AND target_host = ? AND status IN ('paid', 'in_progress') AND paid_at IS NOT NULL
     ORDER BY paid_at ASC
     LIMIT 5`
  )
    .bind(report.owner_email, host)
    .all();
  const results = [];
  for (const fixRequest of open.results || []) {
    results.push(await deliverFixPackFromReport(env, fixRequest, report.id, appOrigin));
  }
  return results;
}

async function rerunPaidFixPacks(env, { now = new Date().toISOString(), limit = 10, startAudit } = {}) {
  if (!env.WAITLIST_DB || !startAudit) return [];
  const rerunBefore = isoDaysFromDate(now, -RERUN_AFTER_DAYS);
  const due = await env.WAITLIST_DB.prepare(
    // eslint-disable-next-line no-restricted-syntax -- finds orders still awaiting delivery, which the per-owner paid view cannot answer
    `SELECT f.* FROM fix_requests f
     WHERE f.status IN ('paid', 'in_progress')
       AND f.paid_at IS NOT NULL
       AND f.paid_at <= ?
       AND f.paid_at >= ?
       AND COALESCE(f.is_test, 0) = 0
       AND NOT EXISTS (
         SELECT 1 FROM audit_jobs j
         WHERE j.owner_email = f.owner_email
           AND j.target_host = f.target_host
           AND (j.created_at > ? OR j.status IN ('queued', 'running'))
       )
     ORDER BY f.paid_at ASC
     LIMIT ?`
  )
    .bind(rerunBefore, isoDaysFromDate(now, -RERUN_FOR_DAYS), rerunBefore, limit)
    .all();
  const started = [];
  for (const fixRequest of due.results || []) {
    try {
      const job = await startAudit(fixRequest);
      started.push({ fixRequestId: fixRequest.id, jobId: job?.id || "" });
    } catch (error) {
      console.error("Fix Pack re-audit failed to start", fixRequest.id, error);
    }
  }
  return started;
}

export { deliverFixPackFromReport, deliverFixPacksForReport, rerunPaidFixPacks };
