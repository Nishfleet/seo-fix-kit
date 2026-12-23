import { Webhook } from "standardwebhooks";
import { numberOrZero } from "./text.js";

/** @typedef {Partial<Env>} DodoEnv
 */

/** @typedef {{
 *   apiKey: boolean,
 *   productId: boolean,
 *   brandId: boolean,
 *   environment: string,
 *   webhookSecret: boolean,
 *   checkoutReady: boolean
 * }} DodoCheckoutConfigStatus
 */

const DODO_LIVE_URL = "https://live.dodopayments.com";
const DODO_TEST_URL = "https://test.dodopayments.com";

export const DODO_PAYMENT_SUCCESS_EVENTS = new Set(["payment.succeeded", "payment.completed", "payment.paid"]);

export const DODO_PAYMENT_FAILURE_EVENTS = new Set(["payment.failed", "payment.cancelled", "payment.canceled"]);

export const DODO_PAYMENT_PROCESSING_EVENTS = new Set(["payment.processing"]);

export const DODO_REFUND_SUCCESS_EVENTS = new Set(["refund.succeeded"]);

export const DODO_REFUND_FAILURE_EVENTS = new Set(["refund.failed"]);

export const DODO_DISPUTE_EVENTS = new Set([
  "dispute.opened",
  "dispute.accepted",
  "dispute.challenged",
  "dispute.lost"
]);

export const DODO_DISPUTE_RESOLVED_EVENTS = new Set(["dispute.won", "dispute.cancelled", "dispute.expired"]);

export const DODO_SUBSCRIPTION_ACTIVE_EVENTS = new Set([
  "subscription.active",
  "subscription.plan_changed",
  "subscription.updated",
  "subscription.renewed",
  "subscription.unpaused"
]);

export const DODO_SUBSCRIPTION_INACTIVE_EVENTS = new Set([
  "subscription.cancelled",
  "subscription.canceled",
  "subscription.failed",
  "subscription.expired",
  "subscription.on_hold",
  "subscription.paused"
]);

export const DODO_SUBSCRIPTION_GRACE_EVENTS = new Set(["subscription.past_due"]);

export const DODO_SUBSCRIPTION_NEUTRAL_EVENTS = new Set(["subscription.update_payment_method"]);

export const DODO_SUBSCRIPTION_EVENTS = new Set([
  ...DODO_SUBSCRIPTION_ACTIVE_EVENTS,
  ...DODO_SUBSCRIPTION_INACTIVE_EVENTS,
  ...DODO_SUBSCRIPTION_GRACE_EVENTS,
  ...DODO_SUBSCRIPTION_NEUTRAL_EVENTS
]);

/** @param {unknown} eventType */
export function isDodoSubscriptionEvent(eventType) {
  return typeof eventType === "string" && eventType.startsWith("subscription.");
}

/** @param {unknown} eventType
 * @returns {"active" | "inactive" | "grace" | "neutral" | "unknown" | ""} "" when it is not a subscription event
 */
export function dodoSubscriptionEventKind(eventType) {
  if (!isDodoSubscriptionEvent(eventType)) return "";
  const type = /** @type {string} */ (eventType);
  if (DODO_SUBSCRIPTION_ACTIVE_EVENTS.has(type)) return "active";
  if (DODO_SUBSCRIPTION_INACTIVE_EVENTS.has(type)) return "inactive";
  if (DODO_SUBSCRIPTION_GRACE_EVENTS.has(type)) return "grace";
  if (DODO_SUBSCRIPTION_NEUTRAL_EVENTS.has(type)) return "neutral";
  return "unknown";
}

export const PAID_STATUSES = new Set(["succeeded", "paid", "completed"]);

/** @param {DodoEnv} [env]
 * @returns {string}
 */
export function dodoApiKey(env = {}) {
  return env.DODO_SEOFIXKIT_API_KEY || "";
}

/** @param {DodoEnv} [env]
 * @returns {string}
 */
export function dodoWebhookSecret(env = {}) {
  return env.DODO_SEOFIXKIT_WEBHOOK_SECRET || env.DODO_SEOFIXKIT_WEBHOOK_KEY || "";
}

/** @param {DodoEnv} [env]
 * @returns {string}
 */
export function dodoProductId(env = {}) {
  return env.DODO_SEOFIXKIT_PRODUCT_FIX_PACK_ID || "";
}

/** @param {DodoEnv} [env]
 * @returns {string}
 */
export function dodoFixPackProductId(env = {}) {
  return dodoProductId(env);
}

/** @param {DodoEnv} [env]
 * @returns {string}
 */
export function dodoMonitoringProductId(env = {}) {
  return env.DODO_SEOFIXKIT_PRODUCT_MONITORING_ID || "";
}

/** @param {DodoEnv} [env]
 * @returns {string}
 */
export function dodoMonitoringAnnualProductId(env = {}) {
  return env.DODO_SEOFIXKIT_PRODUCT_MONITORING_ANNUAL_ID || "";
}

/** @param {DodoEnv} [env]
 * @returns {string}
 */
export function dodoAgencyAnnualProductId(env = {}) {
  return env.DODO_SEOFIXKIT_PRODUCT_AGENCY_ANNUAL_ID || "";
}

/** @param {DodoEnv} [env]
 * @returns {string}
 */
export function dodoRepairSprintProductId(env = {}) {
  return env.DODO_SEOFIXKIT_PRODUCT_REPAIR_SPRINT_ID || "";
}

/** @param {DodoEnv} [env]
 * @returns {string}
 */
export function dodoAgencyProductId(env = {}) {
  return env.DODO_SEOFIXKIT_PRODUCT_AGENCY_ID || "";
}

/** @param {DodoEnv} [env]
 * @returns {string}
 */
export function dodoBrandId(env = {}) {
  return env.DODO_SEOFIXKIT_BRAND_ID || "";
}

/** @param {DodoEnv} [env]
 * @returns {string}
 */
export function dodoEnvironment(env = {}) {
  const mode = String(env.DODO_SEOFIXKIT_ENVIRONMENT || "")
    .trim()
    .toLowerCase();
  if (["live", "live_mode", "production", "prod"].includes(mode)) return "live";
  if (["test", "test_mode", "sandbox", "development", "dev"].includes(mode)) return "test";
  return "";
}

/** @param {DodoEnv} [env]
 * @returns {string}
 */
export function dodoBaseUrl(env = {}) {
  const mode = dodoEnvironment(env);
  if (mode === "test") return DODO_TEST_URL;
  if (mode === "live") return DODO_LIVE_URL;
  return "";
}

/** @param {DodoEnv} [env]
 * @returns {boolean}
 */
export function dodoAdaptiveCurrencyFeesInclusive(env = {}) {
  return String(env.DODO_SEOFIXKIT_ADAPTIVE_CURRENCY_FEES_INCLUSIVE || "true").toLowerCase() !== "false";
}

/** @param {Request} request
 * @returns {string}
 */
export function dodoCountryFromRequest(request) {
  const country = String(request?.cf?.country || request?.headers?.get?.("cf-ipcountry") || "").toUpperCase();
  return /^[A-Z]{2}$/.test(country) && country !== "XX" ? country : "";
}

/** @param {DodoEnv} [env]
 * @returns {DodoCheckoutConfigStatus}
 */
export function dodoCheckoutConfigStatus(env = {}) {
  return dodoProductCheckoutConfigStatus(env, dodoProductId(env));
}

/** @param {DodoEnv} [env]
 * @returns {DodoCheckoutConfigStatus}
 */
export function dodoMonitoringCheckoutConfigStatus(env = {}) {
  return dodoProductCheckoutConfigStatus(env, dodoMonitoringProductId(env));
}

/** @param {DodoEnv} [env]
 * @returns {DodoCheckoutConfigStatus}
 */
export function dodoRepairSprintCheckoutConfigStatus(env = {}) {
  return dodoProductCheckoutConfigStatus(env, dodoRepairSprintProductId(env));
}

/** @param {DodoEnv} [env]
 * @returns {DodoCheckoutConfigStatus}
 */
export function dodoAgencyCheckoutConfigStatus(env = {}) {
  return dodoProductCheckoutConfigStatus(env, dodoAgencyProductId(env));
}

/** @param {DodoEnv} [env]
 * @param {string} [productId]
 * @returns {DodoCheckoutConfigStatus}
 */
export function dodoProductCheckoutConfigStatus(env = {}, productId = "") {
  const checks = {
    apiKey: Boolean(dodoApiKey(env)),
    productId: Boolean(productId),
    brandId: Boolean(dodoBrandId(env)),
    environment: Boolean(dodoEnvironment(env)),
    webhookSecret: Boolean(dodoWebhookSecret(env))
  };
  return { ...checks, environment: dodoEnvironment(env), checkoutReady: Object.values(checks).every(Boolean) };
}

/** @param {DodoEnv} [env]
 * @returns {boolean}
 */
export function hasDodoCheckoutConfig(env = {}) {
  return dodoCheckoutConfigStatus(env).checkoutReady;
}

/** @param {DodoEnv} [env]
 * @returns {boolean}
 */
export function hasDodoMonitoringCheckoutConfig(env = {}) {
  return dodoMonitoringCheckoutConfigStatus(env).checkoutReady;
}

// upstream: https://www.standardwebhooks.com — the Standard Webhooks spec signs id.timestamp.body and allows a 5-minute replay tolerance.
/** @param {{ payload: string, webhookId: string, webhookTimestamp: string, webhookSignature: string, secret: string }} parts
 * @returns {Promise<boolean>}
 */
export async function verifyDodoWebhookSignature({ payload, webhookId, webhookTimestamp, webhookSignature, secret }) {
  if (!payload || !webhookId || !webhookTimestamp || !webhookSignature || !secret) return false;
  try {
    new Webhook(decodeWebhookSecret(secret), { format: "raw" }).verify(payload, {
      "webhook-id": webhookId,
      "webhook-timestamp": webhookTimestamp,
      "webhook-signature": webhookSignature
    });
    return true;
  } catch {
    return false;
  }
}

/** @param {string} secret
 * @returns {Promise<boolean>}
 */
export async function dodoWebhookSelfTest(secret) {
  if (!secret) return false;
  try {
    const now = new Date();
    const payload = JSON.stringify({ type: "self_test", at: now.toISOString() });
    const webhookId = "msg_self_test";
    const webhookSignature = new Webhook(decodeWebhookSecret(secret), { format: "raw" }).sign(webhookId, now, payload);
    const webhookTimestamp = String(Math.floor(now.getTime() / 1000));
    const valid = await verifyDodoWebhookSignature({ payload, webhookId, webhookTimestamp, webhookSignature, secret });
    const tampered = await verifyDodoWebhookSignature({
      payload: `${payload} `,
      webhookId,
      webhookTimestamp,
      webhookSignature,
      secret
    });
    return valid && !tampered;
  } catch {
    return false;
  }
}

/** @typedef {{ [key: string]: unknown }} DodoWebhookObject
 */

/** @param {DodoWebhookObject} [payment]
 * @returns {{ paymentId: string, subscriptionId: string, refundId: string, checkoutSessionId: string, metadataFixRequestId: string, metadataReportId: string, metadataProductKey: string, metadataOwnerEmail: string, metadataRepairIssueId: string, metadataRepairQueueItemId: string, metadataRepairTitle: string, metadataWebhookDrill: boolean, businessId: string, brandId: string, customerEmail: string, productIds: string[], productItems: { productId: string, quantity: number }[], productQuantity: number, amount: number, currency: string, refundReason: string, refundStatus: string, isPartialRefund: boolean, status: string }}
 */
export function extractDodoPayment(payment = {}) {
  const metadata = objectOrEmpty(payment.metadata);
  const productItems = extractProductItems(payment);
  const customer = objectOrEmpty(payment.customer);
  return {
    paymentId: firstText(payment.payment_id, payment.paymentId, payment.id),
    subscriptionId: firstText(payment.subscription_id, payment.subscriptionId),
    refundId: firstText(payment.refund_id, payment.refundId),
    checkoutSessionId: firstText(
      payment.checkout_session_id,
      payment.checkoutSessionId,
      payment.session_id,
      payment.sessionId
    ),
    metadataFixRequestId: firstText(metadata.fix_request_id, metadata.fixRequestId),
    metadataReportId: firstText(metadata.report_id, metadata.reportId),
    metadataProductKey: firstText(metadata.product_key, metadata.productKey),
    metadataOwnerEmail: normalizeEmailText(metadata.owner_email || metadata.ownerEmail),
    metadataRepairIssueId: firstText(
      metadata.repair_issue_id,
      metadata.repairIssueId,
      metadata.issue_id,
      metadata.issueId
    ),
    metadataRepairQueueItemId: firstText(
      metadata.repair_queue_item_id,
      metadata.repairQueueItemId,
      metadata.queue_item_id,
      metadata.queueItemId
    ),
    metadataRepairTitle: firstText(metadata.repair_title, metadata.repairTitle),
    metadataWebhookDrill: truthyText(metadata.seofixkit_webhook_drill, metadata.webhook_drill, metadata.webhookDrill),
    businessId: firstText(payment.business_id, payment.businessId),
    brandId: firstText(payment.brand_id, payment.brandId),
    customerEmail: normalizeEmailText(customer.email || payment.customer_email || payment.customerEmail),
    productIds: productItems.map((item) => item.productId).filter(Boolean),
    productItems,
    productQuantity: productItems.reduce((sum, item) => sum + item.quantity, 0),
    amount: numberOrZero(payment.total_amount ?? payment.amount_total ?? payment.amount),
    currency: String(payment.currency || "")
      .trim()
      .toUpperCase(),
    refundReason: firstText(payment.reason, payment.refund_reason, payment.refundReason).slice(0, 500),
    refundStatus: String(payment.refund_status || payment.refundStatus || "").toLowerCase(),
    isPartialRefund: Boolean(payment.is_partial || payment.isPartial),
    status: String(payment.status || "").toLowerCase()
  };
}

/** @param {DodoWebhookObject} [subscription]
 * @returns {{ subscriptionId: string, customerEmail: string, metadataOfferKey: string, metadataOwnerEmail: string, metadataProductKey: string, metadataTargetHost: string, metadataSiteClaimId: string, metadataAuditScheduleId: string, businessId: string, brandId: string, productIds: string[], productItems: { productId: string, quantity: number }[], productQuantity: number, status: string, trialPeriodDays: number, metadataTrialDays: number, nextBillingDate: string, currentPeriodStart: string, currentPeriodEnd: string }}
 */
export function extractDodoSubscription(subscription = {}) {
  const metadata = objectOrEmpty(subscription.metadata);
  const productItems = extractProductItems(subscription);
  const customer = objectOrEmpty(subscription.customer);
  const period = objectOrEmpty(subscription.current_period || subscription.currentPeriod);
  return {
    subscriptionId: firstText(subscription.subscription_id, subscription.subscriptionId, subscription.id),
    customerEmail: normalizeEmailText(customer.email || subscription.customer_email || subscription.customerEmail),
    metadataOfferKey: firstText(metadata.offer_key, metadata.offerKey),
    metadataOwnerEmail: normalizeEmailText(metadata.owner_email || metadata.ownerEmail),
    metadataProductKey: firstText(metadata.product_key, metadata.productKey),
    metadataTargetHost: firstText(metadata.target_host, metadata.targetHost),
    metadataSiteClaimId: firstText(metadata.site_claim_id, metadata.siteClaimId),
    metadataAuditScheduleId: firstText(metadata.audit_schedule_id, metadata.auditScheduleId),
    businessId: firstText(subscription.business_id, subscription.businessId),
    brandId: firstText(subscription.brand_id, subscription.brandId),
    productIds: productItems.map((item) => item.productId).filter(Boolean),
    productItems,
    productQuantity: productItems.reduce((sum, item) => sum + item.quantity, 0) || (productItems.length ? 1 : 0),
    status: String(subscription.status || "").toLowerCase(),
    trialPeriodDays: Number(subscription.trial_period_days ?? subscription.trialPeriodDays ?? 0) || 0,
    metadataTrialDays: Number(metadata.trial_days ?? metadata.trialDays ?? 0) || 0,
    nextBillingDate: firstText(subscription.next_billing_date, subscription.nextBillingDate),
    currentPeriodStart: firstText(
      subscription.current_period_start,
      subscription.currentPeriodStart,
      period.start,
      subscription.previous_billing_date,
      subscription.previousBillingDate
    ),
    currentPeriodEnd: firstText(
      subscription.current_period_end,
      subscription.currentPeriodEnd,
      period.end,
      subscription.next_billing_date,
      subscription.nextBillingDate
    )
  };
}

/** @param {ReturnType<typeof extractDodoPayment>} payment
 * @param {string} expectedProductId
 * @param {{ allowMissing?: boolean }} [options]
 * @returns {boolean}
 */
export function dodoProductMatches(payment, expectedProductId, options = {}) {
  if (!expectedProductId) return true;
  if (!payment.productIds.length) return Boolean(options.allowMissing);
  return payment.productIds.includes(expectedProductId);
}

/** @param {{ productIds: string[] }} payment
 * @param {string[]} acceptedProductIds
 * @returns {boolean}
 */
export function dodoProductMatchesAny(payment, acceptedProductIds) {
  return payment.productIds.some((id) => acceptedProductIds.includes(id));
}

/** @param {DodoWebhookObject} [payment]
 * @returns {{ productId: string, quantity: number }[]}
 */
function extractProductItems(payment = {}) {
  const carts = [
    payment.product_cart,
    payment.productCart,
    payment.products,
    payment.line_items,
    payment.lineItems,
    payment.items
  ]
    .filter(Array.isArray)
    .flat();
  const directProductId = firstText(
    payment.product_id,
    payment.productId,
    objectOrEmpty(payment.product).id,
    objectOrEmpty(payment.plan).product_id,
    objectOrEmpty(payment.plan).productId
  );
  const lineItems = carts
    .map((item) => ({
      productId: firstText(item?.product_id, item?.productId, item?.id, item?.product?.id),
      quantity: Math.max(0, numberOrZero(item?.quantity || 1))
    }))
    .filter((item) => item.productId);
  if (lineItems.length) return lineItems;
  if (!directProductId) return [];
  return [
    {
      productId: directProductId,
      quantity: Math.max(
        0,
        numberOrZero(
          payment.quantity ??
            payment.product_quantity ??
            payment.productQuantity ??
            objectOrEmpty(payment.plan).quantity ??
            1
        )
      )
    }
  ];
}

/** @param {string} secret
 * @returns {Uint8Array}
 */
function decodeWebhookSecret(secret) {
  const normalized = String(secret || "")
    .trim()
    .replace(/^whsec_/, "");
  try {
    return Uint8Array.from(atob(normalized), (char) => char.charCodeAt(0));
  } catch {
    return new TextEncoder().encode(secret);
  }
}

/** @param {...unknown} values
 * @returns {string}
 */
function firstText(...values) {
  for (const value of values) {
    if (value !== undefined && value !== null && String(value).trim()) return String(value).trim();
  }
  return "";
}

/** @param {...unknown} values
 * @returns {boolean}
 */
const truthyText = (...values) => /^(1|true|yes|drill)$/i.test(firstText(...values));

/** @param {unknown} value
 * @returns {Record<string, unknown>}
 */
const objectOrEmpty = (value) =>
  value && typeof value === "object" && !Array.isArray(value) ? /** @type {Record<string, unknown>} */ (value) : {};

/** @param {unknown} value
 * @returns {string}
 */
function normalizeEmailText(value) {
  const email = String(value || "")
    .trim()
    .toLowerCase();
  if (email.length > 254) return "";
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email : "";
}
