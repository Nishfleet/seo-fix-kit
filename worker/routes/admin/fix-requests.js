import {
  ADMIN_EDITABLE_FIX_REQUEST_STATUSES,
  FIX_REQUEST_STATUSES,
  repairDeliveryReadiness
} from "../../../shared/fulfillment.js";
import { jsonNoStore } from "../../lib/http.js";
import { cleanText, cleanIsoDateText, cleanUrlText, isSafeUuid } from "../../lib/text.js";
import { body, parseJsonBody, z } from "../../lib/validation.js";
import { adminAccessStatus, adminDeniedJson, logAdminAction } from "../../lib/auth.js";
import { PRESERVED_FIX_REQUEST_STATUSES, preserveFixRequestReports } from "../../lib/report-data.js";
import { repairProposalSummaryForFixRequest } from "../../lib/repair-proposal-summary.js";
import { fixRequestResponse } from "../../lib/serializers.js";
import { logFixRequestEvent, notifyFixRequestStatus } from "../billing/fix-request-notifications.js";
import { isAllowedAdminStatusTransition, validateFinalReportForFixRequest } from "../billing/fix-requests.js";
import { blankToUndefined } from "./fields.js";

/** @typedef {import("../billing/catalog.js").FixRequestRecord} FixRequestRecord */
/** @typedef {Awaited<ReturnType<typeof repairProposalSummaryForFixRequest>>} RepairProposalSummary */
/** @typedef {{ fix_request_id?: string, event: string | null, recipient_type: string, recipient_email: string | null, status: string, provider: string | null, provider_message_id: string | null, error: string | null, created_at: string }} NotificationRow */
/** @typedef {{ fix_request_id?: string, event: string, actor_type: string | null, actor_email: string | null, from_status: string | null, to_status: string | null, reason: string | null, created_at: string }} FixEventRow */

/** @param {number} maxLength */
const kept = (maxLength) =>
  z
    .union([z.string(), z.number()])
    .nullish()
    .transform((value) => (value === undefined ? undefined : cleanText(value ?? "", maxLength)));

const FixRequestAdminBody = body(
  {
    status: z.preprocess(
      (value) => blankToUndefined(typeof value === "string" ? value.trim().toLowerCase() : value),
      z.enum([...FIX_REQUEST_STATUSES], { error: "Choose a valid fulfillment status." }).optional()
    ),
    assignedTo: kept(160),
    adminNote: kept(2000),
    customerNote: kept(2000),
    deliveryUrl: kept(600),
    finalReportId: kept(180),
    dueAt: kept(80),
    nextUpdateAt: kept(80),
    statusReason: kept(500)
  },
  {
    assigned_to: "assignedTo",
    admin_note: "adminNote",
    customer_note: "customerNote",
    delivery_url: "deliveryUrl",
    final_report_id: "finalReportId",
    due_at: "dueAt",
    next_update_at: "nextUpdateAt",
    status_reason: "statusReason"
  }
);

/** @param {Request} request @param {Env} env */
export async function updateFixRequestAdmin(request, env) {
  const admin = await adminAccessStatus(request, env, "update-fix-request");
  if (!admin.ok) return adminDeniedJson(admin);

  const id = decodeURIComponent(new URL(request.url).pathname.slice("/admin/fix-requests/".length));
  if (!isSafeUuid(id)) return jsonNoStore({ error: "Fix request not found." }, 404);

  /** @type {FixRequestRecord | null} */
  const existing = await env.WAITLIST_DB.prepare("SELECT * FROM fix_requests WHERE id = ? LIMIT 1").bind(id).first();
  if (!existing?.id) return jsonNoStore({ error: "Fix request not found." }, 404);

  const parsed = await parseJsonBody(request, FixRequestAdminBody);
  if (parsed.error) return jsonNoStore(parsed.error, 400);
  const body = parsed.data;
  const requestedStatus = body.status || existing.status || "new";
  const unchangedWebhookStatus = requestedStatus === existing.status && requestedStatus === "paid";
  if (!ADMIN_EDITABLE_FIX_REQUEST_STATUSES.has(requestedStatus) && !unchangedWebhookStatus) {
    return jsonNoStore({ error: "Choose a valid fulfillment status." }, 400);
  }
  if (!isAllowedAdminStatusTransition(existing.status || "new", requestedStatus)) {
    return jsonNoStore(
      { error: "This status change is blocked. Payment and refund states are controlled by Dodo." },
      409
    );
  }
  if (
    ["in_progress", "delivered"].includes(requestedStatus) &&
    (!existing.paid_at || !existing.payment_id) &&
    existing.status !== "paid" &&
    existing.status !== "in_progress" &&
    existing.status !== "delivered"
  ) {
    return jsonNoStore({ error: "Payment must be confirmed before fulfillment starts." }, 409);
  }

  const now = new Date().toISOString();
  /** @param {string | undefined} value @param {unknown} saved */
  const keep = (value, saved) => (value === undefined ? String(saved || "") : value);
  const assignedTo = keep(body.assignedTo, existing.assigned_to);
  const adminNote = keep(body.adminNote, existing.admin_note);
  const customerNote = keep(body.customerNote, existing.customer_note);
  const finalReportId = keep(body.finalReportId, existing.final_report_id);
  const statusReason = keep(body.statusReason, existing.status_reason);
  const sentDeliveryUrl = typeof body.deliveryUrl === "string" ? body.deliveryUrl.trim() : "";
  if (sentDeliveryUrl && !/^https:\/\//i.test(cleanUrlText(sentDeliveryUrl, 600))) {
    return jsonNoStore({ error: "Use a full https:// link for the delivery link.", field: "deliveryUrl" }, 400);
  }
  let deliveryUrl = cleanUrlText(keep(body.deliveryUrl, existing.delivery_url), 600);
  const dueAt = cleanIsoDateText(keep(body.dueAt, existing.due_at)) || null;
  const nextUpdateAt = cleanIsoDateText(keep(body.nextUpdateAt, existing.next_update_at)) || null;
  for (const [field, value, cleaned] of [
    ["dueAt", body.dueAt, dueAt],
    ["nextUpdateAt", body.nextUpdateAt, nextUpdateAt]
  ]) {
    if (value && !cleaned) return jsonNoStore({ error: "Use a date like 2026-12-31T17:00.", field }, 400);
  }
  const finalReportStatus = finalReportId
    ? await validateFinalReportForFixRequest(env, existing, finalReportId)
    : { ok: true, beforeAfterSummary: null };
  if (!finalReportStatus.ok)
    return jsonNoStore({ error: "error" in finalReportStatus ? finalReportStatus.error : "" }, 400);
  const proposalSummary =
    requestedStatus === "delivered"
      ? await repairProposalSummaryForFixRequest(env, existing.id, existing.owner_email)
      : { status: "skipped", total: 0, approved: 0, approvedExecutable: 0, executable: 0 };
  if (requestedStatus === "delivered" && !deliveryUrl && finalReportId) {
    deliveryUrl = `${new URL(request.url).origin}/beta/reports/${encodeURIComponent(finalReportId)}`;
  }
  if (requestedStatus === "delivered" && proposalSummary.status === "unavailable") {
    return jsonNoStore(
      { error: "Delivery cannot be marked complete until repair proposal state can be verified." },
      503
    );
  }
  if (
    requestedStatus === "delivered" &&
    proposalSummary.status === "ready" &&
    proposalSummary.executable > 0 &&
    proposalSummary.approvedExecutable < 1
  ) {
    return jsonNoStore(
      { error: "Delivery needs at least one owner-approved repair proposal before it can be marked delivered." },
      400
    );
  }
  if (requestedStatus === "delivered" && (!deliveryUrl || !finalReportId || !customerNote)) {
    return jsonNoStore(
      { error: "Delivery needs a delivery link, validated final rerun report, and customer-facing note." },
      400
    );
  }
  const inProgressAt =
    requestedStatus === "in_progress" && !existing.in_progress_at ? now : existing.in_progress_at || null;
  const deliveredAt = requestedStatus === "delivered" && !existing.delivered_at ? now : existing.delivered_at || null;
  const beforeAfterSummaryJson = finalReportStatus.beforeAfterSummary
    ? JSON.stringify(finalReportStatus.beforeAfterSummary)
    : existing.before_after_summary_json || "";

  const saved = await env.WAITLIST_DB.prepare(
    `UPDATE fix_requests SET status = ?, assigned_to = ?, admin_note = ?, customer_note = ?, delivery_url = ?,
      final_report_id = ?, due_at = ?, next_update_at = ?, status_reason = ?, in_progress_at = ?, delivered_at = ?,
      before_after_summary_json = ?, updated_at = ? WHERE id = ? AND status IS ? AND updated_at IS ?`
  )
    .bind(
      requestedStatus,
      assignedTo,
      adminNote,
      customerNote,
      deliveryUrl,
      finalReportId,
      dueAt,
      nextUpdateAt,
      statusReason,
      inProgressAt,
      deliveredAt,
      beforeAfterSummaryJson,
      now,
      id,
      existing.status,
      existing.updated_at
    )
    .run();
  if (!saved?.meta?.changes) {
    return jsonNoStore(
      { error: "This order changed while you were editing it. Reload it and try again.", code: "FIX_REQUEST_CHANGED" },
      409
    );
  }
  await syncRepairProposalDeliveryState(env, {
    fixRequestId: id,
    status: requestedStatus,
    deliveryUrl,
    finalReportId,
    now
  });
  await logFixRequestEvent(env, {
    fixRequestId: id,
    event: "admin_status_update",
    actorType: "admin",
    actorEmail: admin.actorEmail,
    fromStatus: existing.status || "new",
    toStatus: requestedStatus,
    reason: statusReason || adminNote,
    detail: { assignedTo, deliveryUrl, finalReportId, dueAt, nextUpdateAt, hadCustomerNote: Boolean(customerNote) }
  });
  await logAdminAction(request, env, "update-fix-request", true, admin.actorEmail, `${id}:${requestedStatus}`);

  const updated = /** @type {FixRequestRecord | null} */ (
    await env.WAITLIST_DB.prepare("SELECT * FROM fix_requests WHERE id = ? LIMIT 1").bind(id).first()
  );
  if (!updated) return jsonNoStore({ error: "Fix request not found." }, 404);
  if (PRESERVED_FIX_REQUEST_STATUSES.includes(updated.status)) await preserveFixRequestReports(env, updated);
  if (requestedStatus === "in_progress" && existing.status !== "in_progress") {
    await notifyFixRequestStatus(env, updated, "in_progress");
  }
  if (
    requestedStatus === "delivered" &&
    (!updated.delivery_notified_at ||
      existing.status !== "delivered" ||
      existing.delivery_url !== updated.delivery_url ||
      existing.final_report_id !== updated.final_report_id)
  ) {
    await notifyFixRequestStatus(env, updated, "delivered");
  }
  /** @type {D1Result<NotificationRow>} */
  const notifications = await env.WAITLIST_DB.prepare(
    `SELECT event, recipient_type, recipient_email, status, provider, provider_message_id, error, created_at FROM
      fix_request_notifications WHERE fix_request_id = ? ORDER BY created_at DESC LIMIT 20`
  )
    .bind(id)
    .all();
  /** @type {D1Result<FixEventRow>} */
  const events = await env.WAITLIST_DB.prepare(
    `SELECT event, actor_type, actor_email, from_status, to_status, reason, created_at FROM fix_request_events WHERE
      fix_request_id = ? ORDER BY created_at DESC LIMIT 20`
  )
    .bind(id)
    .all();

  return jsonNoStore({
    ok: true,
    request: fixRequestAdminResponse(
      updated,
      notifications.results,
      events.results,
      await repairProposalSummaryForFixRequest(env, id, updated.owner_email)
    )
  });
}

/** @param {Env} env @param {{ fixRequestId: string, status: string, deliveryUrl: string, finalReportId: string, now: string }} change */
export async function syncRepairProposalDeliveryState(env, { fixRequestId, status, deliveryUrl, finalReportId, now }) {
  if (!fixRequestId || !["in_progress", "delivered"].includes(status)) return;
  if (status === "in_progress") {
    await env.WAITLIST_DB.prepare(
      `UPDATE repair_proposals SET delivery_status = 'in_progress', updated_at = ? WHERE fix_request_id = ? AND
        approval_status = 'approved' AND execution_mode != 'unsupported' AND delivery_status = 'draft'`
    )
      .bind(now, fixRequestId)
      .run();
    return;
  }
  await env.WAITLIST_DB.prepare(
    `UPDATE repair_proposals SET delivery_status = 'delivered', delivery_url = ?, final_report_id = ?, delivered_at =
      ?, updated_at = ? WHERE fix_request_id = ? AND approval_status = 'approved' AND execution_mode != 'unsupported'`
  )
    .bind(deliveryUrl || null, finalReportId || null, now, now, fixRequestId)
    .run();
}

/** @param {FixRequestRecord} row @param {NotificationRow[]} [notifications] @param {FixEventRow[]} [events]
 * @param {RepairProposalSummary | null} [proposalSummary] @param {string} [now] */
export function fixRequestAdminResponse(
  row,
  notifications = [],
  events = [],
  proposalSummary = null,
  now = new Date().toISOString()
) {
  const repairProposalSummary = proposalSummary || {
    status: "unavailable",
    total: 0,
    approved: 0,
    approvedExecutable: 0,
    dismissed: 0,
    executable: 0,
    delivered: 0
  };
  return {
    ...fixRequestResponse(row, now),
    reportId: row.report_id,
    ownerEmail: row.owner_email,
    note: row.note || "",
    adminNote: row.admin_note || "",
    assignedTo: row.assigned_to || "",
    checkoutUrl: row.checkout_url || "",
    checkoutCreatedAt: row.checkout_created_at || "",
    productId: row.product_id || "",
    paymentId: row.payment_id || "",
    lastNotificationAt: row.last_notification_at || "",
    notificationError: row.notification_error || "",
    deliveryNotifiedAt: row.delivery_notified_at || "",
    deliveryNotificationError: row.delivery_notification_error || "",
    reportPath: `/beta/reports/${row.report_id}`,
    briefPath: `/api/reports/${row.report_id}/brief.md`,
    repairProposalSummary,
    deliveryReadiness: repairDeliveryReadiness(row, repairProposalSummary),
    notifications: notifications.map((notification) => ({
      event: notification.event || "",
      recipientType: notification.recipient_type,
      recipientEmail: notification.recipient_email || "",
      status: notification.status,
      provider: notification.provider || "",
      providerMessageId: notification.provider_message_id || "",
      error: notification.error || "",
      createdAt: notification.created_at
    })),
    events: events.map((event) => ({
      event: event.event,
      actorType: event.actor_type || "",
      actorEmail: event.actor_email || "",
      fromStatus: event.from_status || "",
      toStatus: event.to_status || "",
      reason: event.reason || "",
      createdAt: event.created_at
    }))
  };
}

/** @param {NotificationRow[]} rows @returns {Map<string | undefined, NotificationRow[]>} */
export function groupNotificationsByFixRequest(rows) {
  const groups = new Map();
  for (const row of rows) {
    if (!groups.has(row.fix_request_id)) groups.set(row.fix_request_id, []);
    groups.get(row.fix_request_id).push(row);
  }
  return groups;
}

/** @param {FixEventRow[]} rows @returns {Map<string | undefined, FixEventRow[]>} */
export function groupEventsByFixRequest(rows) {
  const groups = new Map();
  for (const row of rows) {
    if (!groups.has(row.fix_request_id)) groups.set(row.fix_request_id, []);
    groups.get(row.fix_request_id).push(row);
  }
  return groups;
}
