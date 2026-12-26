import { logFixRequestEvent, notifyFixRequestStatus } from "../routes/billing/fix-request-notifications.js";
import { validateFinalReportForFixRequest } from "../routes/billing/fix-requests.js";
import { syncRepairProposalDeliveryState } from "../routes/admin.js";
import { preserveFixRequestReports } from "./report-data.js";
import { repairProposalSummaryForFixRequest } from "./repair-proposal-summary.js";
import { isoDaysFromDate, safeHostname } from "./text.js";
import { fixPacksAwaitingDelivery, fixPacksDueRerun } from "./paid-features.js";

const OPEN_STATUSES = ["paid", "in_progress"];
const RERUN_AFTER_DAYS = 3;
const RERUN_FOR_DAYS = 30;

/** @param {{ beforeScore: number, afterScore: number, beforeFindings: number, afterFindings: number } | null | undefined} proof */
function improved(proof) {
  if (!proof) return false;
  if (proof.afterScore < proof.beforeScore) return false;
  return proof.afterScore > proof.beforeScore || proof.afterFindings < proof.beforeFindings;
}

/** @param {{ beforeScore: number, afterScore: number, beforeFindings: number, afterFindings: number }} proof */
function deliveryNote(proof) {
  const fixed = Math.max(0, proof.beforeFindings - proof.afterFindings);
  const score =
    proof.afterScore > proof.beforeScore
      ? `${proof.afterScore}, up from ${proof.beforeScore},`
      : `${proof.afterScore}, the same as before,`;
  return `Your re-audit scored ${score} with ${fixed} finding${
    fixed === 1 ? "" : "s"
  } fixed and ${proof.afterFindings} left. The before-and-after report is at the link.`;
}

/** @param {Env} env
 * @param {string} reportId
 * @param {string} appOrigin
 * @param {import("../routes/billing/fix-requests.js").FixRequestRecord} fixRequest */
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
  const customerNote = deliveryNote(/** @type {NonNullable<typeof proof>} improved() is false without it */ (proof));
  const updated = await env.WAITLIST_DB.prepare(
    `UPDATE fix_requests SET status = 'delivered', customer_note = ?, delivery_url = ?, final_report_id = ?,
      before_after_summary_json = ?, delivered_at = COALESCE(delivered_at, ?), updated_at = ? WHERE id = ? AND status
      IN ('paid', 'in_progress')`
  )
    .bind(customerNote, deliveryUrl, reportId, JSON.stringify(proof), now, now, fixRequest.id)
    .run();
  if (updated.meta.changes !== 1) return { status: "skipped", reason: "Already moved on." };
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
  await notifyFixRequestStatus(
    env,
    /** @type {import("../routes/billing/fix-requests.js").FixRequestRecord} */ (row),
    "delivered"
  );
  return { status: "delivered", proof };
}

/** @param {Env} env
 * @param {string} appOrigin
 * @param {{ id?: string, owner_email?: string, target_host?: string | null, url?: string } | null | undefined} report */
async function deliverFixPacksForReport(env, report, appOrigin) {
  const host = report?.target_host || safeHostname(report?.url || "");
  if (!report?.id || !report.owner_email || !host) return [];
  const results = [];
  for (const fixRequest of await fixPacksAwaitingDelivery(env, report.owner_email, host)) {
    results.push(
      await deliverFixPackFromReport(
        env,
        /** @type {import("../routes/billing/fix-requests.js").FixRequestRecord} */ (fixRequest),
        report.id,
        appOrigin
      )
    );
  }
  return results;
}

/** @param {Env} env
 * @param {{ now?: string, limit?: number, startAudit?: (fixRequest: import("../routes/billing/fix-requests.js").FixRequestRecord) => Promise<{ id?: string } | null | undefined> }} [options] */
async function rerunPaidFixPacks(env, { now = new Date().toISOString(), limit = 10, startAudit } = {}) {
  if (!startAudit) return [];
  const rerunBefore = isoDaysFromDate(now, -RERUN_AFTER_DAYS);
  const due = await fixPacksDueRerun(env, {
    paidBefore: rerunBefore,
    paidSince: isoDaysFromDate(now, -RERUN_FOR_DAYS),
    limit
  });
  const started = [];
  for (const fixRequest of /** @type {import("../routes/billing/fix-requests.js").FixRequestRecord[]} */ (due)) {
    try {
      const job = await startAudit(fixRequest);
      started.push({ fixRequestId: fixRequest.id, jobId: job?.id || "" });
    } catch (error) {
      console.error("Fix Pack re-audit failed to start", fixRequest.id, error);
    }
  }
  return started;
}

export { deliveryNote, deliverFixPackFromReport, deliverFixPacksForReport, rerunPaidFixPacks };
