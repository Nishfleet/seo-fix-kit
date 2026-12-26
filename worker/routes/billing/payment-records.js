import {
  DODO_DISPUTE_EVENTS,
  DODO_DISPUTE_RESOLVED_EVENTS,
  DODO_PAYMENT_SUCCESS_EVENTS,
  DODO_REFUND_FAILURE_EVENTS,
  DODO_REFUND_SUCCESS_EVENTS,
  PAID_STATUSES,
  dodoApiKey,
  dodoBaseUrl
} from "../../../shared/dodo.js";
import { MIN_EXPECTED_AMOUNT_RATIO, isRefundOrDisputeEvent } from "./catalog.js";
import {
  PLAN_RESTORE_EVENTS,
  PLAN_REVOKE_EVENTS,
  REVERSIBLE_PLAN_STATUSES,
  logOfferEntitlementEvent
} from "./plan-entitlements.js";
import { addonForProductIds, configuredAddons } from "../../../shared/pricing-flags.js";
import {
  addonPurchaseByPayment,
  addonRestoreEvent,
  addonRevokeEvent,
  processAddonPayment,
  restoreAddonPurchase,
  revokeAddonPurchase
} from "../../lib/addons.js";
import { cancelDodoNow, fetchDodoSubscription } from "../../lib/retention.js";
import { fetchDodoJson, normalizeCurrencyCode } from "./dodo-client.js";
import { logFixRequestEvent } from "./fix-request-notifications.js";

/** @typedef {ReturnType<typeof import("../../../shared/dodo.js").extractDodoPayment>} DodoPayment */
/** @typedef {import("./catalog.js").FixRequestRecord} FixRequestRecord */
/** @typedef {{ paymentId?: string, refundId?: string, checkoutSessionId?: string, amount?: number | null, currency?: string, isPartialRefund?: boolean }} PaymentFacts The payment fields the ledger keeps; Shopify charges send only some of them */
/** @typedef {{ expected_amount?: number | null, expected_currency?: string | null, refund_id?: string | null, refund_amount?: number | null, payment_amount?: number | null, payment_currency?: string | null }} FixRequestMoney The fix_requests money columns */

/** @param {Env} env @param {DodoPayment} payment @returns {Promise<DodoPayment>} */
async function addonRenewalPayment(env, payment) {
  if (addonForProductIds(env, payment.productIds) || !payment.subscriptionId) return payment;
  if (!configuredAddons(env).some((addon) => addon.kind === "rank_daily")) return payment;
  if (!dodoApiKey(env) || !dodoBaseUrl(env)) return payment;
  const subscription = await fetchDodoSubscription(env, payment.subscriptionId).catch(() => null);
  if (!subscription?.productId || !addonForProductIds(env, [subscription.productId])) return payment;
  return { ...payment, productIds: [subscription.productId], productQuantity: 1 };
}

/** @param {Env} env @param {string} eventType @param {DodoPayment} payment @param {string} webhookId */
export async function processAddonWebhook(env, eventType, payment, webhookId) {
  if (isRefundOrDisputeEvent(eventType)) {
    const purchase = await addonPurchaseByPayment(env, payment.paymentId);
    if (!purchase) return null;
    const revoked = addonRevokeEvent(eventType)
      ? await revokeAddonPurchase(env, payment.paymentId, new Date(), eventType)
      : false;
    const restored = addonRestoreEvent(eventType) ? await restoreAddonPurchase(env, payment.paymentId) : false;
    return {
      ok: true,
      status: "processed",
      addonKey: purchase.addon_key,
      reason: revoked ? "addon_revoked" : restored ? "addon_restored" : `addon_${eventType}`
    };
  }
  const renewal = await addonRenewalPayment(env, payment);
  const addon = addonForProductIds(env, renewal.productIds);
  if (!addon) return null;
  return processAddonPayment(env, {
    eventType,
    payment: renewal,
    addon,
    webhookId,
    successEvent: DODO_PAYMENT_SUCCESS_EVENTS.has(eventType),
    paidStatus: !payment.status || PAID_STATUSES.has(payment.status)
  });
}

/** @param {Env} env @param {{ subscriptionId?: string, paymentId?: string }} payment @returns {Promise<string>} */
async function subscriptionIdForPayment(env, payment) {
  if (payment.subscriptionId) return payment.subscriptionId;
  if (!payment.paymentId || !dodoApiKey(env) || !dodoBaseUrl(env)) return "";
  try {
    const { response, payload } = await fetchDodoJson(
      `${dodoBaseUrl(env)}/payments/${encodeURIComponent(payment.paymentId)}`,
      { headers: { authorization: `Bearer ${dodoApiKey(env)}` } }
    );
    return response.ok ? String(payload?.subscription_id || "") : "";
  } catch (error) {
    console.error("Dodo payment lookup failed", /** @type {Error | undefined} */ (error)?.message);
    return "";
  }
}

/** @param {Env} env @param {string} eventType @param {DodoPayment} payment */
export async function processSubscriptionPaymentReversal(env, eventType, payment) {
  const revoke = PLAN_REVOKE_EVENTS.has(eventType) && !(eventType === "refund.succeeded" && payment.isPartialRefund);
  const restore = PLAN_RESTORE_EVENTS.has(eventType);
  const subscriptionId = await subscriptionIdForPayment(env, payment);
  if (!subscriptionId) return null;
  /** @type {D1Result<{ id: string, owner_email: string, offer_key: string, status: string, revoked_at: string | null }>} */
  const planRows = await env.WAITLIST_DB.prepare(
    `SELECT id, owner_email, offer_key, status, revoked_at FROM offer_entitlements WHERE subscription_id = ?`
  )
    .bind(subscriptionId)
    .all();
  const { results: plans = [] } = planRows;
  if (!plans.length) {
    return {
      ok: false,
      status: "error",
      reason: "plan_not_found",
      errorText: heldPlanReversalError(subscriptionId),
      subscriptionId
    };
  }
  const now = new Date().toISOString();
  const toStatus = eventType.startsWith("dispute.") ? "disputed" : "refunded";
  let changed = 0;
  for (const plan of plans) {
    /** @type {D1Result | null} */
    let result = null;
    if (revoke && (!plan.revoked_at || REVERSIBLE_PLAN_STATUSES.includes(plan.status))) {
      result = await env.WAITLIST_DB.prepare(
        `UPDATE offer_entitlements SET status = ?, revoked_at = COALESCE(revoked_at, ?), updated_at = ?
          WHERE id = ? AND (revoked_at IS NULL OR status IN (${REVERSIBLE_PLAN_STATUSES.map((s) => `'${s}'`).join(", ")}))`
      )
        .bind(toStatus, now, now, plan.id)
        .run();
    } else if (restore && plan.status === "disputed" && plan.revoked_at) {
      result = await env.WAITLIST_DB.prepare(
        `UPDATE offer_entitlements SET status = 'cancelled', revoked_at = ?, updated_at = ?
          WHERE id = ? AND NOT EXISTS (SELECT 1 FROM offer_entitlements other WHERE other.owner_email = ?
            AND other.offer_key = ? AND other.revoked_at IS NULL)`
      )
        .bind(now, now, plan.id, plan.owner_email, plan.offer_key)
        .run();
    }
    if (!result?.meta?.changes) continue;
    changed += 1;
    await logOfferEntitlementEvent(env, {
      entitlementId: plan.id,
      ownerEmail: plan.owner_email,
      offerKey: plan.offer_key,
      event: revoke ? "payment_reversed" : "payment_reversal_undone",
      fromStatus: plan.status,
      toStatus: revoke ? toStatus : "cancelled",
      detail: { eventType, paymentId: payment.paymentId, subscriptionId }
    });
  }
  if (revoke && changed) {
    await cancelDodoNow(env, subscriptionId, {
      comment: `Payment ${payment.paymentId} reversed (${eventType}).`
    }).catch((/** @type {Error | undefined} */ error) =>
      console.error("Dodo cancel after refund failed", error?.message)
    );
  }
  return {
    ok: true,
    status: "processed",
    reason: changed ? (revoke ? "plan_revoked" : "plan_restored") : `plan_${eventType}`,
    subscriptionId
  };
}

/** @param {FixRequestMoney} [fixRequest] @param {PaymentFacts} [payment] */
export function expectedAmountIssue(fixRequest = {}, payment = {}) {
  const expectedAmount = Number(fixRequest.expected_amount || 0);
  const expectedCurrency = normalizeCurrencyCode(fixRequest.expected_currency || "");
  if (!expectedAmount || !expectedCurrency) return "";
  const currency = normalizeCurrencyCode(payment.currency || "");
  if (currency !== expectedCurrency) {
    return `paid ${payment.amount} ${currency || "?"}, checkout expected ${expectedAmount} ${expectedCurrency}`;
  }
  if (Number(payment.amount || 0) < expectedAmount * MIN_EXPECTED_AMOUNT_RATIO) {
    return `paid ${payment.amount} ${currency}, under half of the expected ${expectedAmount} ${expectedCurrency}`;
  }
  return "";
}

/** @param {Env} env @param {{ id: string, refund_id?: string | null }} fixRequest @param {PaymentFacts} payment @param {string} webhookId @param {string} now */
export async function recordFixRequestRefund(env, fixRequest, payment, webhookId, now) {
  const refundKey = payment.refundId ? `refund:${payment.refundId}` : `webhook:${webhookId}`;
  const result = await env.WAITLIST_DB.prepare(
    `INSERT OR IGNORE INTO fix_request_refunds
      (refund_key, fix_request_id, payment_id, amount, currency, webhook_id, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`
  )
    .bind(
      refundKey,
      fixRequest.id,
      payment.paymentId || "",
      Number(payment.amount || 0),
      payment.currency || "",
      webhookId,
      now
    )
    .run();
  const recordedBeforeLedger = Boolean(payment.refundId) && fixRequest.refund_id === payment.refundId;
  return Boolean(result?.meta?.changes) && !recordedBeforeLedger;
}

/** @param {FixRequestMoney} [fixRequest] @param {PaymentFacts} [payment] */
function refundedSoFar(fixRequest = {}, payment = {}) {
  const repeat = payment.refundId && fixRequest.refund_id === payment.refundId;
  return (repeat ? 0 : Number(fixRequest.refund_amount || 0)) + Number(payment.amount || 0);
}

/** @param {FixRequestMoney} [fixRequest] @param {PaymentFacts} [payment] @param {number} [total] */
export function isPartialRefund(fixRequest = {}, payment = {}, total = refundedSoFar(fixRequest, payment)) {
  const paid = Number(fixRequest.payment_amount || 0);
  const paidCurrency = normalizeCurrencyCode(fixRequest.payment_currency || "");
  const refundCurrency = normalizeCurrencyCode(payment.currency || "");
  const sameCurrency = !paidCurrency || !refundCurrency || paidCurrency === refundCurrency;
  if (paid && sameCurrency && total >= paid) return false;
  if (payment.isPartialRefund) return true;
  const refunded = Number(payment.amount || 0);
  if (!paid || !refunded || refunded >= paid) return false;
  return sameCurrency;
}

/** @param {Env} env @param {{ fixRequestId: string, payment: PaymentFacts, role: string, webhookId: string, now: string }} entry */
export async function recordFixRequestPayment(env, { fixRequestId, payment, role, webhookId, now }) {
  if (!payment.paymentId) return;
  await env.WAITLIST_DB.prepare(
    `INSERT OR IGNORE INTO fix_request_payments
      (payment_id, fix_request_id, role, status, checkout_session_id, amount, currency, webhook_id, created_at, updated_at)
     VALUES (?, ?, ?, 'paid', ?, ?, ?, ?, ?, ?)`
  )
    .bind(
      payment.paymentId,
      fixRequestId,
      role,
      payment.checkoutSessionId || "",
      payment.amount || null,
      payment.currency || "",
      webhookId,
      now,
      now
    )
    .run();
}

/** @param {Env} env @param {PaymentFacts} payment @param {string} status @param {string} now @param {string} [disputeEvent] */
export async function updateFixRequestPaymentRecord(env, payment, status, now, disputeEvent = "") {
  if (!payment.paymentId) return;
  const refund = status === "refunded" || status === "partially_refunded";
  await env.WAITLIST_DB.prepare(
    `UPDATE fix_request_payments
     SET status = ?,
         refund_id = CASE WHEN ? THEN ? ELSE refund_id END,
         refund_amount = CASE WHEN ? THEN COALESCE(refund_amount, 0) + ? ELSE refund_amount END,
         refund_currency = CASE WHEN ? THEN ? ELSE refund_currency END,
         refunded_at = CASE WHEN ? = 'refunded' THEN COALESCE(refunded_at, ?) ELSE refunded_at END,
         dispute_event = COALESCE(NULLIF(?, ''), dispute_event),
         updated_at = ?
     WHERE payment_id = ?`
  )
    .bind(
      status,
      refund ? 1 : 0,
      payment.refundId || "",
      refund ? 1 : 0,
      payment.amount || 0,
      refund ? 1 : 0,
      payment.currency || "",
      status,
      now,
      disputeEvent,
      now,
      payment.paymentId
    )
    .run();
}

/** @param {Env} env @param {string} eventType @param {PaymentFacts} payment @param {{ id: string, status?: string | null }} fixRequest @param {string} webhookId @param {string} now */
export async function processDuplicatePaymentMoneyEvent(env, eventType, payment, fixRequest, webhookId, now) {
  let status = "paid";
  if (DODO_REFUND_SUCCESS_EVENTS.has(eventType)) status = payment.isPartialRefund ? "partially_refunded" : "refunded";
  else if (DODO_REFUND_FAILURE_EVENTS.has(eventType)) status = "refund_failed";
  else if (DODO_DISPUTE_EVENTS.has(eventType)) status = "disputed";
  await updateFixRequestPaymentRecord(
    env,
    payment,
    status,
    now,
    DODO_DISPUTE_EVENTS.has(eventType) || DODO_DISPUTE_RESOLVED_EVENTS.has(eventType) ? eventType : ""
  );
  await logFixRequestEvent(env, {
    fixRequestId: fixRequest.id,
    event: `duplicate_payment_${status}`,
    actorType: "dodo",
    fromStatus: fixRequest.status || "new",
    toStatus: fixRequest.status || "new",
    reason: eventType,
    detail: { webhookId, paymentId: payment.paymentId, refundId: payment.refundId, amount: payment.amount }
  });
  return {
    ok: true,
    status: "processed",
    duplicatePayment: true,
    duplicatePaymentStatus: status,
    fixRequestId: fixRequest.id
  };
}

/** @param {string} subscriptionId */
export function heldPlanReversalError(subscriptionId) {
  return `unmatched_refund_or_dispute: plan_not_found ${subscriptionId}`;
}
