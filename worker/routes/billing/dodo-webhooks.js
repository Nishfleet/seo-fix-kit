import {
  DISPUTE_CLOSED_EVENTS,
  DISPUTE_OPEN_EVENTS,
  changedSubscriptionPlan,
  dodoSubscriptionIdentityStatus,
  endOtherPlansOnSubscription,
  endSupersededProPlans,
  logOfferEntitlementEvent,
  monitoringSubscriptionNextStatus,
  recordFailedUpgrade,
  revokePlanEntitlement,
  startMonitoringAfterPurchase,
  upsertPlanEntitlement
} from "./plan-entitlements.js";
import {
  DODO_DISPUTE_EVENTS,
  DODO_DISPUTE_RESOLVED_EVENTS,
  DODO_PAYMENT_FAILURE_EVENTS,
  DODO_PAYMENT_PROCESSING_EVENTS,
  DODO_PAYMENT_SUCCESS_EVENTS,
  DODO_REFUND_FAILURE_EVENTS,
  DODO_REFUND_SUCCESS_EVENTS,
  PAID_STATUSES,
  dodoSubscriptionEventKind,
  dodoWebhookSecret,
  extractDodoPayment,
  extractDodoSubscription,
  isDodoSubscriptionEvent,
  verifyDodoWebhookSignature
} from "../../../shared/dodo.js";
import {
  FIX_PACK_DUE_DAYS,
  FIX_PACK_NEXT_UPDATE_DAYS,
  FORFEITED_DISPUTE_EVENTS,
  KEEP_STATUS_ON_PAYMENT,
  KEEP_STATUS_ON_PAYMENT_SQL,
  MONEY_RETURNED_SQL,
  MONITORING_PLAN,
  REBUY_BLOCKED_FIX_REQUEST_STATUSES,
  UNATTRIBUTABLE_PAYMENT_IDENTITY_REASONS,
  isRefundOrDisputeEvent,
  subscriptionPlanFor
} from "./catalog.js";
import { OFFER_KEYS } from "../../../shared/offers.js";
import { addonForProductIds } from "../../../shared/pricing-flags.js";
import { carryTrialToPlan, startProTrial } from "../../lib/pro-trial.js";
import { currentAccountEmail } from "../../lib/email-change.js";
import {
  dodoPaymentIdentityStatus,
  findFixRequestForPayment,
  fixRequestById,
  fixRequestPaymentRecord,
  markDodoWebhookProcessed
} from "./payment-identity.js";
import { dodoWebhookRejectionReason, recordRejectedDodoWebhook } from "../../lib/dodo-webhook-rejections.js";
import {
  expectedAmountIssue,
  heldPlanReversalError,
  isPartialRefund,
  processAddonWebhook,
  processDuplicatePaymentMoneyEvent,
  processSubscriptionPaymentReversal,
  recordFixRequestPayment,
  recordFixRequestRefund,
  updateFixRequestPaymentRecord
} from "./payment-records.js";
import { isoDaysFromNow, isoSecondsFromNow, normalizeEmail, parseJson } from "../../lib/text.js";
import { jsonNoStore } from "../../lib/http.js";
import { logFixRequestEvent, notifyAdminBillingAlert, notifyPaymentSucceeded } from "./fix-request-notifications.js";
import { preserveFixRequestReports } from "../../lib/report-data.js";
import { seedRepairProposalsForPaidFixRequest } from "./fix-requests.js";
import { sha256Hex } from "../../lib/security.js";
import { sqlList } from "../../../shared/billing-states.js";

/** @typedef {import("./catalog.js").FixRequestRecord} FixRequestRecord */
/** @typedef {ReturnType<typeof extractDodoPayment>} DodoPayment */
/** @typedef {ReturnType<typeof extractDodoSubscription>} DodoSubscription */
/** @typedef {{ reason: string, fixRequest?: import("./fix-request-notifications.js").AlertFixRequest | null, ownerEmail?: string, detail?: Record<string, unknown> | null, advice?: string }} AdminAlertInput A billing alert, before the event type and webhook id are added */
/** @typedef {{ ok: boolean, status: string, ignored?: boolean, reason?: string, errorText?: string, alertReason?: string, fixRequestId?: string, offerKey?: string, adminAlert?: AdminAlertInput | null, paymentNotification?: { fixRequest: FixRequestRecord, offerKey?: string } | null, [detail: string]: unknown }} WebhookOutcome What processing one Dodo event did; the details are echoed in the webhook answer */

/** @param {Request} request @param {Env} env @param {ExecutionContext} ctx */
export async function handleDodoWebhook(request, env, ctx) {
  if (!dodoWebhookSecret(env)) {
    await recordRejectedDodoWebhook(env, { reason: "secret_missing" });
    return jsonNoStore({ error: "Dodo webhook is not configured." }, 503);
  }

  const payloadText = await request.text();
  const webhookId = request.headers.get("webhook-id") || request.headers.get("svix-id") || "";
  const webhookTimestamp = request.headers.get("webhook-timestamp") || request.headers.get("svix-timestamp") || "";
  const webhookSignature = request.headers.get("webhook-signature") || request.headers.get("svix-signature") || "";

  const verified = await verifyDodoWebhookSignature({
    payload: payloadText,
    webhookId,
    webhookTimestamp,
    webhookSignature,
    secret: dodoWebhookSecret(env)
  });
  if (!verified) {
    await recordRejectedDodoWebhook(env, {
      reason: dodoWebhookRejectionReason({ webhookId, webhookTimestamp, webhookSignature }),
      webhookId,
      webhookTimestamp,
      bodyBytes: payloadText.length
    });
    return jsonNoStore({ error: "Invalid signature." }, 400);
  }

  let event;
  try {
    event = JSON.parse(payloadText);
  } catch {
    return jsonNoStore({ error: "Invalid JSON payload." }, 400);
  }

  const eventType = String(event?.type || "");
  const isSubscriptionEvent = isDodoSubscriptionEvent(eventType);
  const { reserved, result, failed } = await applyDodoEvent(env, ctx, {
    webhookId,
    eventType,
    payment: isSubscriptionEvent ? {} : extractDodoPayment(event?.data || {}),
    subscription: isSubscriptionEvent ? extractDodoSubscription(event?.data || {}) : null,
    payloadHash: await sha256Hex(payloadText),
    payloadText
  });
  if (reserved.duplicate) return jsonNoStore({ received: true, duplicate: true });
  if (reserved.conflict) return jsonNoStore({ error: "This webhook id was already used for another event." }, 409);
  if (reserved.inFlight) return jsonNoStore({ error: "This webhook is already being processed. Retry later." }, 503);
  if (failed) return jsonNoStore({ error: "Webhook processing failed." }, 500);
  return jsonNoStore({ received: true, ...result, adminAlert: result.adminAlert ? true : undefined });
}

/** @param {any} env
 * @param {any} ctx
 * @param {{ webhookId: string, eventType: string, payment: any, subscription: any, payloadHash: string, payloadText: string }} event
 * @returns {Promise<{ reserved: { duplicate?: boolean, conflict?: boolean, inFlight?: boolean }, result?: any, failed?: boolean }>}
 */
export async function applyDodoEvent(
  env,
  ctx,
  { webhookId, eventType, payment, subscription, payloadHash, payloadText }
) {
  await followEmailMoves(env, subscription || payment);
  const webhookIdentity = subscription
    ? { paymentId: subscription.subscriptionId || "", metadataFixRequestId: "" }
    : payment;
  const reserved = await reserveDodoWebhookEvent(env, {
    webhookId,
    eventType,
    payment: webhookIdentity,
    payloadHash,
    payloadText
  });
  if (reserved.duplicate || reserved.conflict || reserved.inFlight) return { reserved };

  try {
    const result = subscription
      ? await processDodoSubscriptionWebhook(env, eventType, subscription, webhookId)
      : await processDodoPaymentWebhook(env, eventType, payment, webhookId);
    await markDodoWebhookProcessed(
      env,
      webhookId,
      result.status || "processed",
      result.errorText || (result.alertReason ? `payment_identity_rejected: ${result.alertReason}` : ""),
      result.fixRequestId || payment.metadataFixRequestId || ""
    );
    if (result.adminAlert) {
      const alert = notifyAdminBillingAlert(env, { ...result.adminAlert, eventType, webhookId });
      if (ctx?.waitUntil) ctx.waitUntil(alert);
      else await alert;
    }
    if (result.paymentNotification?.fixRequest) {
      const notification = notifyPaymentSucceeded(env, result.paymentNotification.fixRequest, payment, {
        offerKey: result.paymentNotification.offerKey || result.offerKey || OFFER_KEYS.FIX_PACK
      });
      if (ctx?.waitUntil) ctx.waitUntil(notification);
      else await notification;
    }
    return { reserved, result };
  } catch (error) {
    await markDodoWebhookProcessed(
      env,
      webhookId,
      "error",
      /** @type {Error | undefined} */ (error)?.message || "Webhook processing failed.",
      payment.metadataFixRequestId || ""
    );
    return { reserved, failed: true };
  }
}

/** @description Points an event at the account it belongs to now. A subscription we already know follows its plan's
 * account, which covers an account recovery (it leaves no email move behind, so the old address can start afresh);
 * anything else follows sign-in email changes.
 * @param {any} env
 * @param {any} record a parsed Dodo payment or subscription */
async function followEmailMoves(env, record) {
  if (!record) return;
  const known = record.subscriptionId
    ? await env.WAITLIST_DB.prepare(
        `SELECT owner_email FROM offer_entitlements WHERE provider = 'dodo' AND subscription_id = ?
          ORDER BY updated_at DESC LIMIT 1`
      )
        .bind(String(record.subscriptionId))
        .first()
        .catch(() => null)
    : null;
  const ownerField = record.metadataOwnerEmail ? "metadataOwnerEmail" : "customerEmail";
  for (const field of ["metadataOwnerEmail", "customerEmail"]) {
    if (!record[field]) continue;
    const moved = await currentAccountEmail(env, record[field]);
    record[field] = field === ownerField && known?.owner_email && moved === record[field] ? known.owner_email : moved;
  }
}

const WEBHOOK_LEASE_SECONDS = 300;

/** @param {Env} env
 * @param {{ webhookId: string, eventType: string, payment: { paymentId?: string, metadataFixRequestId?: string } | null, payloadHash: string, payloadText: string }} event
 * @returns {Promise<{ duplicate: boolean, conflict?: boolean, inFlight?: boolean }>} */
export async function reserveDodoWebhookEvent(env, { webhookId, eventType, payment, payloadHash, payloadText }) {
  if (!webhookId) throw new Error("Missing Dodo webhook id.");
  const now = new Date().toISOString();
  const providerPaymentId = String(payment?.paymentId || "");
  const fixRequestId = String(payment?.metadataFixRequestId || "");
  const inserted = await env.WAITLIST_DB.prepare(
    `INSERT OR IGNORE INTO dodo_webhook_events
      (webhook_id, event_type, payment_id, fix_request_id, status, error, payload_hash, payload_json,
       received_count, first_received_at, last_received_at, processed_at, created_at, updated_at)
     VALUES (?, ?, ?, ?, 'received', '', ?, ?, 1, ?, ?, '', ?, ?)`
  )
    .bind(
      webhookId,
      eventType,
      providerPaymentId,
      fixRequestId,
      payloadHash,
      payloadText.slice(0, 10000),
      now,
      now,
      now,
      now
    )
    .run();

  if (inserted?.meta?.changes === 1) return { duplicate: false };

  /** @type {{ status: string, payload_hash: string | null, last_received_at: string } | null} */
  const existing = await env.WAITLIST_DB.prepare(
    "SELECT status, payload_hash, last_received_at FROM dodo_webhook_events WHERE webhook_id = ?"
  )
    .bind(webhookId)
    .first();
  if (existing?.payload_hash && existing.payload_hash !== payloadHash) {
    console.error("Dodo webhook id replayed with a different payload", webhookId);
    return { duplicate: false, conflict: true };
  }
  if (existing?.status === "processed" || existing?.status === "ignored") return { duplicate: true };
  if (existing) {
    const claimed = await env.WAITLIST_DB.prepare(
      `UPDATE dodo_webhook_events
       SET received_count = received_count + 1, status = 'received', last_received_at = ?, updated_at = ?
       WHERE webhook_id = ? AND (status = 'error' OR (status = 'received' AND last_received_at <= ?))`
    )
      .bind(now, now, webhookId, isoSecondsFromNow(-WEBHOOK_LEASE_SECONDS))
      .run();
    return Number(claimed?.meta?.changes || 0) === 1 ? { duplicate: false } : { duplicate: false, inFlight: true };
  }
  throw new Error("Webhook receipt could not be reserved.");
}

/** @param {Env} env @param {string} eventType @param {DodoPayment} payment @param {string} [webhookId] @returns {Promise<WebhookOutcome>} */
export async function processDodoPaymentWebhook(env, eventType, payment, webhookId = "") {
  const moneyBackEvent = isRefundOrDisputeEvent(eventType);
  if (!payment.paymentId && !payment.checkoutSessionId && !payment.metadataFixRequestId) {
    return {
      ok: false,
      ignored: !moneyBackEvent,
      status: moneyBackEvent ? "error" : "ignored",
      reason: "missing_payment_identity",
      errorText: moneyBackEvent ? "unmatched_refund_or_dispute: missing_payment_identity" : ""
    };
  }

  const addonResult = await processAddonWebhook(env, eventType, payment, webhookId);
  if (addonResult) return addonResult;

  const fixRequest = await findFixRequestForPayment(env, payment);
  if (!fixRequest?.id && moneyBackEvent) {
    const planResult = await processSubscriptionPaymentReversal(env, eventType, payment);
    if (planResult) return planResult;
  }
  if (!fixRequest?.id) {
    const upgradeResult = await recordFailedUpgrade(env, eventType, payment);
    if (upgradeResult) return upgradeResult;
  }
  if (!fixRequest?.id) {
    return {
      ok: false,
      ignored: !moneyBackEvent,
      status: moneyBackEvent ? "error" : "ignored",
      reason: "fix_request_not_found",
      errorText: moneyBackEvent ? "unmatched_refund_or_dispute: fix_request_not_found" : ""
    };
  }

  const now = new Date().toISOString();
  if (payment.metadataWebhookDrill && Number(fixRequest.is_test || 0) !== 1) {
    await logFixRequestEvent(env, {
      fixRequestId: fixRequest.id,
      event: "payment_identity_rejected",
      actorType: "dodo",
      fromStatus: fixRequest.status || "new",
      toStatus: fixRequest.status || "new",
      reason: "webhook_drill_requires_test_request",
      detail: { eventType, paymentId: payment.paymentId, webhookId }
    });
    return {
      ok: false,
      ignored: true,
      status: "ignored",
      reason: "webhook_drill_requires_test_request",
      fixRequestId: fixRequest.id
    };
  }
  const identity = await dodoPaymentIdentityStatus(env, eventType, payment, fixRequest);
  if (!identity.ok) {
    await logFixRequestEvent(env, {
      fixRequestId: fixRequest.id,
      event: "payment_identity_rejected",
      actorType: "dodo",
      fromStatus: fixRequest.status || "new",
      toStatus: fixRequest.status || "new",
      reason: identity.reason,
      detail: { eventType, paymentId: payment.paymentId, webhookId }
    });
    const chargedWithoutAccess =
      DODO_PAYMENT_SUCCESS_EVENTS.has(eventType) && UNATTRIBUTABLE_PAYMENT_IDENTITY_REASONS.has(identity.reason);
    const unattributable = chargedWithoutAccess || moneyBackEvent;
    return {
      ok: false,
      ignored: true,
      status: unattributable ? "error" : "ignored",
      alertReason: unattributable ? identity.reason : "",
      reason: identity.reason,
      fixRequestId: fixRequest.id,
      adminAlert: chargedWithoutAccess
        ? { reason: identity.reason, fixRequest, detail: { paymentId: payment.paymentId } }
        : undefined
    };
  }

  if (DODO_PAYMENT_SUCCESS_EVENTS.has(eventType)) {
    if (payment.status && !PAID_STATUSES.has(payment.status)) {
      return { ok: false, ignored: true, status: "ignored", reason: "not_paid", fixRequestId: fixRequest.id };
    }
    if (
      fixRequest.paid_at &&
      fixRequest.payment_id &&
      payment.paymentId &&
      payment.paymentId !== fixRequest.payment_id
    ) {
      return recordDuplicatePayment(env, eventType, payment, fixRequest, webhookId, now);
    }
    const paymentStatusReason =
      identity.repairTargetState && identity.repairTargetState !== "active"
        ? `repair_target_${identity.repairTargetState}`
        : identity.checkoutSessionState === "superseded"
          ? "checkout_session_superseded"
          : "";
    const amountIssue = expectedAmountIssue(fixRequest, payment);
    const fillOnly = (column = "", param = "") =>
      `CASE WHEN status IN (${MONEY_RETURNED_SQL}) AND COALESCE(${column}, '') != '' THEN ${column} ELSE ${param} END`;
    await env.WAITLIST_DB.prepare(
      `UPDATE fix_requests
       SET status = CASE WHEN status IN (${KEEP_STATUS_ON_PAYMENT_SQL}) THEN status ELSE 'paid' END,
           payment_id = ${fillOnly("payment_id", "?1")},
           checkout_session_id = COALESCE(checkout_session_id, ?2),
           payment_amount = ${fillOnly("payment_amount", "?3")},
           payment_currency = ${fillOnly("payment_currency", "?4")},
           payment_customer_email = ${fillOnly("payment_customer_email", "?5")},
           dodo_business_id = ${fillOnly("dodo_business_id", "?6")},
           dodo_brand_id = ${fillOnly("dodo_brand_id", "?7")},
           paid_at = COALESCE(paid_at, ?8),
           due_at = COALESCE(due_at, ?9),
           next_update_at = COALESCE(next_update_at, ?10),
           status_reason = COALESCE(NULLIF(?11, ''), status_reason),
           updated_at = ?12
       WHERE id = ?13`
    )
      .bind(
        payment.paymentId,
        payment.checkoutSessionId,
        payment.amount || null,
        payment.currency || "",
        payment.customerEmail || "",
        payment.businessId || "",
        payment.brandId || "",
        now,
        isoDaysFromNow(FIX_PACK_DUE_DAYS),
        isoDaysFromNow(FIX_PACK_NEXT_UPDATE_DAYS),
        paymentStatusReason,
        now,
        fixRequest.id
      )
      .run();
    await recordFixRequestPayment(env, { fixRequestId: fixRequest.id, payment, role: "primary", webhookId, now });
    await logFixRequestEvent(env, {
      fixRequestId: fixRequest.id,
      event: "payment_succeeded",
      actorType: "dodo",
      fromStatus: fixRequest.status || "new",
      toStatus: KEEP_STATUS_ON_PAYMENT.has(fixRequest.status) ? fixRequest.status : "paid",
      reason: payment.paymentId,
      detail: {
        webhookId,
        amount: payment.amount,
        currency: payment.currency,
        expectedAmount: fixRequest.expected_amount ?? null,
        expectedCurrency: fixRequest.expected_currency || "",
        amountIssue,
        checkoutSessionId: payment.checkoutSessionId,
        repairIssueId: payment.metadataRepairIssueId || "",
        repairQueueItemId: payment.metadataRepairQueueItemId || "",
        repairTitle: payment.metadataRepairTitle || "",
        checkoutSessionState: identity.checkoutSessionState || "current",
        repairTargetState: identity.repairTargetState || "active",
        repairTargetStatus: identity.repairTargetStatus || ""
      }
    });
    await replayPendingMoneyEvents(env, payment.paymentId, webhookId);
    const updated = (await fixRequestById(env, fixRequest.id)) || { ...fixRequest, status: "paid" };
    await seedRepairProposalsForPaidFixRequest(env, updated, now);
    await preserveFixRequestReports(env, updated);
    const refundedAlready = updated.status === "refunded";
    const moneyReturned = REBUY_BLOCKED_FIX_REQUEST_STATUSES.has(updated.status);
    return {
      ok: true,
      status: amountIssue ? "error" : "processed",
      errorText: amountIssue ? `amount_mismatch: ${amountIssue}` : "",
      reason: amountIssue
        ? "amount_mismatch"
        : refundedAlready
          ? "refund_recorded_before_payment"
          : moneyReturned
            ? "money_returned_before_payment"
            : "",
      paid: !moneyReturned,
      refunded: refundedAlready || undefined,
      fixRequestId: fixRequest.id,
      adminAlert: amountIssue
        ? { reason: "amount_mismatch", fixRequest: updated, detail: { paymentId: payment.paymentId, amountIssue } }
        : undefined,
      paymentNotification: moneyReturned
        ? undefined
        : { fixRequest: updated, offerKey: identity.offerKey || OFFER_KEYS.FIX_PACK }
    };
  }

  if (DODO_PAYMENT_FAILURE_EVENTS.has(eventType)) {
    await env.WAITLIST_DB.prepare(
      `UPDATE fix_requests
       SET status = CASE WHEN paid_at IS NOT NULL THEN status ELSE 'payment_failed' END,
           payment_id = COALESCE(payment_id, ?),
           checkout_session_id = COALESCE(checkout_session_id, ?),
           updated_at = ?
       WHERE id = ?`
    )
      .bind(payment.paymentId, payment.checkoutSessionId, now, fixRequest.id)
      .run();
    await logFixRequestEvent(env, {
      fixRequestId: fixRequest.id,
      event: "payment_failed",
      actorType: "dodo",
      fromStatus: fixRequest.status || "new",
      toStatus: fixRequest.paid_at ? fixRequest.status || "new" : "payment_failed",
      reason: eventType,
      detail: { webhookId, paymentId: payment.paymentId }
    });
    return { ok: true, status: "processed", paid: false, fixRequestId: fixRequest.id };
  }

  if (DODO_PAYMENT_PROCESSING_EVENTS.has(eventType)) {
    await logFixRequestEvent(env, {
      fixRequestId: fixRequest.id,
      event: "payment_processing",
      actorType: "dodo",
      fromStatus: fixRequest.status || "new",
      toStatus: fixRequest.status || "new",
      reason: eventType,
      detail: { webhookId, paymentId: payment.paymentId }
    });
    return { ok: true, status: "processed", processing: true, fixRequestId: fixRequest.id };
  }

  if (identity.paymentRole === "duplicate") {
    return processDuplicatePaymentMoneyEvent(env, eventType, payment, fixRequest, webhookId, now);
  }

  if (DODO_REFUND_SUCCESS_EVENTS.has(eventType)) {
    const newRefund = await recordFixRequestRefund(env, fixRequest, payment, webhookId, now);
    const refundTotal = Number(fixRequest.refund_amount || 0) + (newRefund ? Number(payment.amount || 0) : 0);
    if (isPartialRefund(fixRequest, payment, refundTotal)) {
      if (!newRefund) {
        return { ok: true, status: "processed", partialRefund: true, repeat: true, fixRequestId: fixRequest.id };
      }
      await env.WAITLIST_DB.prepare(
        `UPDATE fix_requests
         SET refund_id = ?,
             refund_amount = ?,
             refund_currency = ?,
             refund_reason = ?,
             updated_at = ?
         WHERE id = ?`
      )
        .bind(
          payment.refundId || "",
          refundTotal,
          payment.currency || "",
          payment.refundReason || "",
          now,
          fixRequest.id
        )
        .run();
      await updateFixRequestPaymentRecord(env, payment, "partially_refunded", now);
      await logFixRequestEvent(env, {
        fixRequestId: fixRequest.id,
        event: "partial_refund_succeeded",
        actorType: "dodo",
        fromStatus: fixRequest.status || "new",
        toStatus: fixRequest.status || "new",
        reason: payment.refundReason || payment.refundId || eventType,
        detail: {
          webhookId,
          paymentId: payment.paymentId,
          refundId: payment.refundId,
          amount: payment.amount,
          currency: payment.currency
        }
      });
      return { ok: true, status: "processed", partialRefund: true, fixRequestId: fixRequest.id };
    }
    await env.WAITLIST_DB.prepare(
      `UPDATE fix_requests
       SET status = 'refunded',
           refund_id = ?,
           refund_amount = ?,
           refund_currency = ?,
           refund_reason = ?,
           refunded_at = COALESCE(refunded_at, ?),
           updated_at = ?
       WHERE id = ?`
    )
      .bind(
        payment.refundId || "",
        refundTotal || null,
        payment.currency || "",
        payment.refundReason || "",
        now,
        now,
        fixRequest.id
      )
      .run();
    await updateFixRequestPaymentRecord(env, payment, "refunded", now);
    await logFixRequestEvent(env, {
      fixRequestId: fixRequest.id,
      event: "refund_succeeded",
      actorType: "dodo",
      fromStatus: fixRequest.status || "new",
      toStatus: "refunded",
      reason: payment.refundId || eventType,
      detail: { webhookId, paymentId: payment.paymentId, amount: payment.amount, currency: payment.currency }
    });
    return { ok: true, status: "processed", refunded: true, fixRequestId: fixRequest.id };
  }

  if (DODO_REFUND_FAILURE_EVENTS.has(eventType)) {
    await env.WAITLIST_DB.prepare(
      `UPDATE fix_requests
       SET status = CASE WHEN status = 'refunded' THEN status ELSE 'refund_failed' END,
           refund_id = COALESCE(refund_id, ?),
           refund_amount = COALESCE(refund_amount, ?),
           refund_currency = COALESCE(refund_currency, ?),
           updated_at = ?
       WHERE id = ?`
    )
      .bind(payment.refundId || "", payment.amount || null, payment.currency || "", now, fixRequest.id)
      .run();
    await logFixRequestEvent(env, {
      fixRequestId: fixRequest.id,
      event: "refund_failed",
      actorType: "dodo",
      fromStatus: fixRequest.status || "new",
      toStatus: fixRequest.status === "refunded" ? "refunded" : "refund_failed",
      reason: payment.refundId || eventType,
      detail: { webhookId, paymentId: payment.paymentId }
    });
    return { ok: true, status: "processed", refundFailed: true, fixRequestId: fixRequest.id };
  }

  if (DODO_DISPUTE_EVENTS.has(eventType)) {
    if (DISPUTE_OPEN_EVENTS.has(eventType) && DISPUTE_CLOSED_EVENTS.has(fixRequest.dispute_event || "")) {
      await logFixRequestEvent(env, {
        fixRequestId: fixRequest.id,
        event: "dispute_event_after_close",
        actorType: "dodo",
        fromStatus: fixRequest.status || "new",
        toStatus: fixRequest.status || "new",
        reason: eventType,
        detail: { webhookId, paymentId: payment.paymentId, closedBy: fixRequest.dispute_event }
      });
      return {
        ok: true,
        ignored: true,
        status: "ignored",
        reason: "dispute_already_closed",
        fixRequestId: fixRequest.id
      };
    }
    await env.WAITLIST_DB.prepare(
      `UPDATE fix_requests
       SET pre_dispute_status = CASE WHEN status = 'disputed' THEN pre_dispute_status ELSE status END,
           status = CASE WHEN status = 'delivered' THEN status ELSE 'disputed' END,
           dispute_event = ?,
           disputed_at = COALESCE(disputed_at, ?),
           updated_at = ?
       WHERE id = ?`
    )
      .bind(eventType, now, now, fixRequest.id)
      .run();
    await updateFixRequestPaymentRecord(env, payment, "disputed", now, eventType);
    await logFixRequestEvent(env, {
      fixRequestId: fixRequest.id,
      event: "dispute_event",
      actorType: "dodo",
      fromStatus: fixRequest.status || "new",
      toStatus: fixRequest.status === "delivered" ? "delivered" : "disputed",
      reason: eventType,
      detail: { webhookId, paymentId: payment.paymentId }
    });
    return { ok: true, status: "processed", disputed: true, fixRequestId: fixRequest.id };
  }

  if (DODO_DISPUTE_RESOLVED_EVENTS.has(eventType)) {
    if (FORFEITED_DISPUTE_EVENTS.includes(fixRequest.dispute_event || "")) {
      await logFixRequestEvent(env, {
        fixRequestId: fixRequest.id,
        event: "dispute_event_after_forfeit",
        actorType: "dodo",
        fromStatus: fixRequest.status || "new",
        toStatus: fixRequest.status || "new",
        reason: eventType,
        detail: { webhookId, paymentId: payment.paymentId, forfeitedBy: fixRequest.dispute_event }
      });
      return {
        ok: true,
        ignored: true,
        status: "ignored",
        reason: "dispute_already_forfeited",
        fixRequestId: fixRequest.id
      };
    }
    await env.WAITLIST_DB.prepare(
      `UPDATE fix_requests
       SET status = CASE
             WHEN status = 'disputed' THEN COALESCE(
               NULLIF(pre_dispute_status, ''),
               CASE WHEN paid_at IS NOT NULL THEN 'paid' ELSE status END
             )
             ELSE status
           END,
           pre_dispute_status = NULL,
           dispute_event = ?,
           updated_at = ?
       WHERE id = ? AND COALESCE(dispute_event, '') NOT IN (${sqlList(FORFEITED_DISPUTE_EVENTS)})`
    )
      .bind(eventType, now, fixRequest.id)
      .run();
    await updateFixRequestPaymentRecord(env, payment, "paid", now, eventType);
    const restored = await fixRequestById(env, fixRequest.id);
    await logFixRequestEvent(env, {
      fixRequestId: fixRequest.id,
      event: "dispute_resolved",
      actorType: "dodo",
      fromStatus: fixRequest.status || "new",
      toStatus: restored?.status || fixRequest.status || "new",
      reason: eventType,
      detail: { webhookId, paymentId: payment.paymentId }
    });
    return { ok: true, status: "processed", disputeResolved: true, fixRequestId: fixRequest.id };
  }

  return { ok: true, ignored: true, status: "ignored", reason: "unsupported_event", fixRequestId: fixRequest.id };
}

/** @param {Env} env @param {string} eventType @param {DodoPayment} payment @param {FixRequestRecord} fixRequest @param {string} webhookId @param {string} now @returns {Promise<WebhookOutcome>} */
async function recordDuplicatePayment(env, eventType, payment, fixRequest, webhookId, now) {
  await recordFixRequestPayment(env, { fixRequestId: fixRequest.id, payment, role: "duplicate", webhookId, now });
  await logFixRequestEvent(env, {
    fixRequestId: fixRequest.id,
    event: "duplicate_payment",
    actorType: "dodo",
    fromStatus: fixRequest.status || "new",
    toStatus: fixRequest.status || "new",
    reason: "duplicate_payment_needs_refund",
    detail: {
      webhookId,
      eventType,
      paymentId: payment.paymentId,
      originalPaymentId: fixRequest.payment_id,
      checkoutSessionId: payment.checkoutSessionId,
      amount: payment.amount,
      currency: payment.currency
    }
  });
  await replayPendingMoneyEvents(env, payment.paymentId, webhookId);
  const record = await fixRequestPaymentRecord(env, payment.paymentId, fixRequest.id);
  if (record?.status === "refunded") {
    return {
      ok: true,
      status: "processed",
      duplicatePayment: true,
      reason: "duplicate_payment_already_refunded",
      fixRequestId: fixRequest.id
    };
  }
  return {
    ok: false,
    status: "error",
    duplicatePayment: true,
    reason: "duplicate_payment_needs_refund",
    errorText: `duplicate_payment_needs_refund: ${payment.paymentId} (kept ${fixRequest.payment_id})`,
    fixRequestId: fixRequest.id,
    adminAlert: {
      reason: "duplicate_payment_needs_refund",
      fixRequest,
      detail: { paymentId: payment.paymentId, originalPaymentId: fixRequest.payment_id }
    }
  };
}

/** @param {Env} env @param {string} paymentId @param {string} [currentWebhookId] */
async function replayPendingMoneyEvents(env, paymentId, currentWebhookId = "") {
  if (!paymentId) return;
  /** @type {D1Result<{ webhook_id: string, event_type: string, payload_json: string | null }>} */
  const rows = await env.WAITLIST_DB.prepare(
    `SELECT webhook_id, event_type, payload_json
     FROM dodo_webhook_events
     WHERE payment_id = ?
       AND status = 'error'
       AND webhook_id != ?
       AND (event_type LIKE 'refund.%' OR event_type LIKE 'dispute.%')
     ORDER BY first_received_at, webhook_id`
  )
    .bind(paymentId, currentWebhookId)
    .all();
  for (const row of rows.results) {
    const event = parseJson(row.payload_json, null);
    if (!event?.data) continue;
    const pending = extractDodoPayment(event.data);
    const result = await processDodoPaymentWebhook(env, row.event_type, pending, row.webhook_id);
    if (result.status === "processed" || result.status === "ignored") {
      await markDodoWebhookProcessed(env, row.webhook_id, result.status, "", result.fixRequestId || "");
    }
  }
}

/** @param {Env} env @param {string} eventType @param {DodoSubscription} subscription @param {string} [webhookId] @returns {Promise<WebhookOutcome>} */
export async function processDodoSubscriptionWebhook(env, eventType, subscription, webhookId = "") {
  if (!subscription?.subscriptionId) {
    return { ok: false, ignored: true, status: "ignored", reason: "missing_subscription_id" };
  }
  const addonSubscription = addonForProductIds(env, subscription.productIds);
  if (addonSubscription) {
    return {
      ok: true,
      ignored: true,
      status: "ignored",
      reason: "addon_subscription_paid_per_payment",
      addonKey: addonSubscription.key
    };
  }

  const changedPlan = await changedSubscriptionPlan(env, subscription);
  const plan = changedPlan || subscriptionPlanFor(subscription) || MONITORING_PLAN;
  const kind = dodoSubscriptionEventKind(eventType);
  if (kind !== "active" && kind !== "inactive") {
    const reason =
      kind === "grace"
        ? "subscription_past_due_grace"
        : kind === "neutral"
          ? `subscription_${eventType.slice("subscription.".length)}`
          : "unsupported_subscription_event";
    await logOfferEntitlementEvent(env, {
      offerKey: plan.offerKey,
      ownerEmail: normalizeEmail(subscription.metadataOwnerEmail || subscription.customerEmail || ""),
      entitlementId: "",
      event: kind === "unknown" ? "subscription_event_ignored" : "subscription_unchanged",
      fromStatus: "",
      toStatus: "unchanged",
      detail: {
        eventType,
        webhookId,
        reason,
        subscriptionId: subscription.subscriptionId || "",
        subscriptionStatus: subscription.status || ""
      }
    });
    return {
      ok: true,
      status: kind === "unknown" ? "ignored" : "processed",
      ignored: true,
      reason,
      offerKey: plan.offerKey
    };
  }

  const identity = dodoSubscriptionIdentityStatus(env, eventType, subscription, changedPlan);
  if (!identity.ok) {
    if (["product_mismatch", "missing_product_cart", "product_quantity_mismatch"].includes(identity.reason)) {
      const ownerEmail =
        identity.ownerEmail || normalizeEmail(subscription.metadataOwnerEmail || subscription.customerEmail || "");
      if (ownerEmail) {
        const now = new Date().toISOString();
        const result = await revokePlanEntitlement(env, subscription, ownerEmail, "inactive", now, plan);
        await logOfferEntitlementEvent(env, {
          offerKey: plan.offerKey,
          ownerEmail,
          entitlementId: result.entitlementId || "",
          event: "subscription_product_identity_rejected",
          fromStatus: result.fromStatus || "",
          toStatus: result.toStatus || identity.reason,
          detail: { eventType, webhookId, reason: identity.reason, subscriptionId: subscription.subscriptionId || "" }
        });
        return {
          ok: true,
          status: "processed",
          ignored: true,
          reason: identity.reason,
          offerKey: plan.offerKey,
          entitlementId: result.entitlementId || "",
          entitlementStatus: result.toStatus || identity.reason
        };
      }
    }
    await logOfferEntitlementEvent(env, {
      ownerEmail: identity.ownerEmail || subscription.metadataOwnerEmail || subscription.customerEmail || "",
      entitlementId: "",
      event: "subscription_identity_rejected",
      fromStatus: "",
      toStatus: "ignored",
      detail: { eventType, webhookId, reason: identity.reason, subscriptionId: subscription.subscriptionId || "" }
    });
    return { ok: false, ignored: true, status: "ignored", reason: identity.reason };
  }

  const now = new Date().toISOString();
  const nextStatus = monitoringSubscriptionNextStatus(eventType, subscription.status);
  if (nextStatus === "unchanged") {
    await logOfferEntitlementEvent(env, {
      offerKey: plan.offerKey,
      ownerEmail: identity.ownerEmail,
      entitlementId: "",
      event: "subscription_unchanged",
      fromStatus: "",
      toStatus: "unchanged",
      detail: {
        eventType,
        webhookId,
        subscriptionId: subscription.subscriptionId || "",
        subscriptionStatus: subscription.status || ""
      }
    });
    return {
      ok: true,
      status: "processed",
      ignored: true,
      reason: subscription.status ? `subscription_${subscription.status}` : "subscription_status_missing",
      offerKey: plan.offerKey
    };
  }
  const result =
    nextStatus === "active"
      ? await upsertPlanEntitlement(env, subscription, identity.ownerEmail, now, plan)
      : await revokePlanEntitlement(env, subscription, identity.ownerEmail, nextStatus, now, plan);

  await logOfferEntitlementEvent(env, {
    offerKey: plan.offerKey,
    ownerEmail: identity.ownerEmail,
    entitlementId: result.entitlementId || "",
    event: result.ignored
      ? "subscription_ignored"
      : nextStatus === "active"
        ? "subscription_active"
        : "subscription_inactive",
    fromStatus: result.fromStatus || "",
    toStatus: result.toStatus || nextStatus,
    detail: {
      eventType,
      webhookId,
      subscriptionId: subscription.subscriptionId || "",
      productId: subscription.productIds?.[0] || plan.productId(env),
      targetHost: subscription.metadataTargetHost || "",
      subscriptionStatus: subscription.status || ""
    }
  });

  if (result.reason === "active_entitlement_exists") {
    return {
      ok: false,
      status: "error",
      ignored: true,
      reason: "duplicate_subscription_needs_cancel",
      errorText: `duplicate_subscription_needs_cancel: ${subscription.subscriptionId} (active ${result.activeSubscriptionId || "?"})`,
      offerKey: plan.offerKey,
      entitlementId: result.entitlementId || "",
      entitlementStatus: result.toStatus || "active",
      adminAlert: {
        reason: "duplicate_subscription_needs_cancel",
        ownerEmail: identity.ownerEmail,
        detail: { subscriptionId: subscription.subscriptionId, activeSubscriptionId: result.activeSubscriptionId || "" }
      }
    };
  }

  if (nextStatus === "active" && !result.ignored) {
    if (plan.offerKey === OFFER_KEYS.MONITORING) {
      await startProTrial(env, {
        ownerEmail: identity.ownerEmail,
        subscription,
        entitlementId: result.entitlementId || "",
        now
      });
    }
    await carryTrialToPlan(env, {
      subscriptionId: subscription.subscriptionId,
      entitlementId: result.entitlementId || "",
      now
    });
    await endOtherPlansOnSubscription(env, subscription.subscriptionId, plan.offerKey, now);
    if (plan.offerKey === OFFER_KEYS.AGENCY_WORKSPACE) {
      await endSupersededProPlans(env, identity.ownerEmail, subscription.subscriptionId, now);
    }
    await startMonitoringAfterPurchase(env, identity.ownerEmail, now);
    await replayPendingPlanReversals(env, subscription.subscriptionId);
  }

  return {
    ok: true,
    status: "processed",
    ignored: Boolean(result.ignored),
    reason: result.reason || "",
    offerKey: plan.offerKey,
    entitlementId: result.entitlementId || "",
    entitlementStatus: result.toStatus || nextStatus
  };
}

/** @param {Env} env @param {string} subscriptionId */
async function replayPendingPlanReversals(env, subscriptionId) {
  if (!subscriptionId) return;
  /** @type {D1Result<{ webhook_id: string, event_type: string, payload_json: string | null }>} */
  const held = await env.WAITLIST_DB.prepare(
    `SELECT webhook_id, event_type, payload_json
     FROM dodo_webhook_events
     WHERE status = 'error'
       AND (event_type LIKE 'refund.%' OR event_type LIKE 'dispute.%')
       AND (error = ? OR json_extract(payload_json, '$.data.subscription_id') = ?)
     ORDER BY first_received_at, webhook_id`
  )
    .bind(heldPlanReversalError(subscriptionId), subscriptionId)
    .all();
  const { results = [] } = held;
  for (const row of results) {
    const event = parseJson(row.payload_json, null);
    if (!event?.data) continue;
    const result = await processDodoPaymentWebhook(env, row.event_type, extractDodoPayment(event.data), row.webhook_id);
    if (result.status === "processed" || result.status === "ignored") {
      await markDodoWebhookProcessed(env, row.webhook_id, result.status, "", result.fixRequestId || "");
    }
  }
}
