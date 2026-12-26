import {
  DODO_DISPUTE_EVENTS,
  DODO_DISPUTE_RESOLVED_EVENTS,
  DODO_REFUND_FAILURE_EVENTS,
  DODO_REFUND_SUCCESS_EVENTS,
  dodoAgencyAnnualProductId,
  dodoAgencyProductId,
  dodoCountryFromRequest,
  dodoMonitoringAnnualProductId,
  dodoMonitoringProductId,
  dodoProductMatchesAny
} from "../../../shared/dodo.js";
import { FIX_REQUEST_MONEY_RETURNED, FIX_REQUEST_PAID_LIKE, sqlList } from "../../../shared/billing-states.js";
import { FIX_PACK_RERUN_SENTENCE, OFFER_KEYS, PAID_AGENCY_LIMITS, PAID_MONITOR_LIMIT } from "../../../shared/offers.js";
import { jsonNoStore } from "../../lib/http.js";
import { planProductIds, regionalProduct } from "../../../shared/regional-pricing.js";

/** @typedef {{ id: string, report_id: string, owner_email: string, target_url: string, target_host: string, status: string, created_at: string, updated_at: string, is_test: number, score: number | null, issue_count: number | null, payment_amount: number | null, refund_amount: number | null, expected_amount: number | null, checkout_session_id: string | null, checkout_url: string | null, checkout_created_at: string | null, product_id: string | null, payment_id: string | null, paid_at: string | null, assigned_to: string | null, admin_note: string | null, customer_note: string | null, delivery_url: string | null, final_report_id: string | null, in_progress_at: string | null, delivered_at: string | null, last_notification_at: string | null, notification_error: string | null, due_at: string | null, next_update_at: string | null, status_reason: string | null, payment_currency: string | null, payment_customer_email: string | null, dodo_business_id: string | null, dodo_brand_id: string | null, refund_id: string | null, refund_currency: string | null, refunded_at: string | null, dispute_event: string | null, disputed_at: string | null, delivery_notified_at: string | null, delivery_notification_error: string | null, before_after_summary_json: string | null, checkout_repair_json: string | null, checkout_lock_until: string | null, expected_currency: string | null, refund_reason: string | null, pre_dispute_status: string | null, note: string | null }} FixRequestRecord A fix_requests row, as SELECT * reads it */
/** @typedef {{ payment_id: string, fix_request_id: string, role: string, status: string, checkout_session_id: string | null, amount: number | null, currency: string | null, refund_id: string | null, refund_amount: number | null, refund_currency: string | null, refunded_at: string | null, dispute_event: string | null, webhook_id: string | null, created_at: string, updated_at: string }} FixRequestPaymentRow A fix_request_payments row */
/** @typedef {{ id: string, owner_email: string, offer_key: string, status: string, source: string, provider: string | null, product_id: string | null, subscription_id: string | null, limits_json: string | null, current_period_start: string | null, current_period_end: string | null, created_at: string, updated_at: string, revoked_at: string | null, trial_ends_at?: string | null }} OfferEntitlementRecord An offer_entitlements row, as SELECT * reads it */

export const FIX_PACK_OFFER = {
  name: "SEO Fix Pack",
  productKey: "seofixkit_fix_pack",
  description: `One proof-backed repair pass for this report. ${FIX_PACK_RERUN_SENTENCE}`
};

export const MONITORING_OFFER = {
  name: "Pro",
  productKey: "seofixkit_proof_monitoring",
  offerKey: OFFER_KEYS.MONITORING,
  description: "Weekly proof monitoring, report deltas, and change alerts for verified sites."
};

export const AGENCY_OFFER = {
  name: "Agency Workspace",
  productKey: "seofixkit_agency_workspace",
  offerKey: OFFER_KEYS.AGENCY_WORKSPACE,
  description: "Branded client reports, the audit widget, team seats and fix files for every report."
};

export const SUBSCRIPTION_PLANS = {
  [MONITORING_OFFER.productKey]: {
    ...MONITORING_OFFER,
    productId: dodoMonitoringProductId,
    annualProductId: dodoMonitoringAnnualProductId,
    envName: "DODO_SEOFIXKIT_PRODUCT_MONITORING_ID",
    annualEnvName: "DODO_SEOFIXKIT_PRODUCT_MONITORING_ANNUAL_ID",
    limits: () => ({ monitoredSites: PAID_MONITOR_LIMIT, cadenceDays: 7 }),
    notConfiguredReason: "monitoring_product_not_configured"
  },
  [AGENCY_OFFER.productKey]: {
    ...AGENCY_OFFER,
    productId: dodoAgencyProductId,
    annualProductId: dodoAgencyAnnualProductId,
    envName: "DODO_SEOFIXKIT_PRODUCT_AGENCY_ID",
    annualEnvName: "DODO_SEOFIXKIT_PRODUCT_AGENCY_ANNUAL_ID",
    limits: () => ({ ...PAID_AGENCY_LIMITS }),
    notConfiguredReason: "agency_product_not_configured"
  }
};

export const MONITORING_PLAN = SUBSCRIPTION_PLANS[MONITORING_OFFER.productKey];

export const FIX_PACK_ENV = "DODO_SEOFIXKIT_PRODUCT_FIX_PACK_ID";

/** @param {Request} request @param {Partial<Env>} env @param {{ envName: string, annualEnvName: string }} plan @param {string} [interval] */
export function planProductFor(request, env, plan, interval) {
  return regionalProduct(env, interval === "year" ? plan.annualEnvName : plan.envName, dodoCountryFromRequest(request));
}

/** @param {Request} request @param {Partial<Env>} env */
export function fixPackProductFor(request, env) {
  return regionalProduct(env, FIX_PACK_ENV, dodoCountryFromRequest(request));
}

/** @param {Request} request @param {{ tier?: string } | null | undefined} product
 * @returns {{ billing_address?: { country: string }, feature_flags?: Record<string, boolean> }} */
function dodoCheckoutCountryFields(request, product) {
  const country = dodoCountryFromRequest(request);
  if (!country) return {};
  return {
    billing_address: { country },
    ...(product?.tier ? { feature_flags: { allow_customer_editing_country: false } } : {})
  };
}

/** @param {{ feature_flags?: Record<string, boolean>, [key: string]: unknown }} body @param {Request} request
 * @param {{ tier?: string } | null | undefined} product */
export function withCheckoutCountry(body, request, product) {
  const fields = dodoCheckoutCountryFields(request, product);
  return {
    ...body,
    ...fields,
    feature_flags: { ...(body.feature_flags || {}), ...(fields.feature_flags || {}) }
  };
}

/** @param {{ name: string, productKey: string, description: string, offerKey?: string }} offer the offer the answer echoes @param {string} [reason] */
export function annualUnavailableResponse(offer, reason) {
  return jsonNoStore(
    {
      error:
        reason === "shopify"
          ? "Yearly billing isn't available through Shopify. Choose monthly, or email support@seofixkit.com."
          : "Yearly billing isn't open yet. Choose monthly. You have not been charged.",
      code: "ANNUAL_BILLING_UNAVAILABLE",
      offer
    },
    409
  );
}

/** @param {Partial<Env>} env
 * @param {{ productIds?: string[] }} subscription
 */
export function subscriptionPlanFromProduct(env, subscription = {}) {
  const productIds = subscription.productIds;
  if (!env || !productIds?.length) return null;
  return (
    Object.values(SUBSCRIPTION_PLANS).find((plan) =>
      dodoProductMatchesAny({ productIds }, [
        ...planProductIds(env, plan.envName),
        ...planProductIds(env, plan.annualEnvName)
      ])
    ) || null
  );
}

/** @param {{ metadataProductKey?: string }} [subscription] */
export function subscriptionPlanFor(subscription = {}) {
  return Object.hasOwn(SUBSCRIPTION_PLANS, subscription.metadataProductKey || "")
    ? SUBSCRIPTION_PLANS[subscription.metadataProductKey || ""]
    : null;
}

export const REPAIR_SPRINT_OFFER = {
  name: "Repair Sprint",
  productKey: "seofixkit_repair_sprint",
  offerKey: OFFER_KEYS.REPAIR_SPRINT,
  description: "A scoped repair queue, owner approval, delivery notes, and final rerun proof."
};

export const FIX_PACK_DUE_DAYS = 5;

export const FIX_PACK_NEXT_UPDATE_DAYS = 2;

export const PAID_LIKE_FIX_REQUEST_STATUSES = new Set(FIX_REQUEST_PAID_LIKE);

export const REBUY_BLOCKED_FIX_REQUEST_STATUSES = new Set(FIX_REQUEST_MONEY_RETURNED);

export const KEEP_STATUS_ON_PAYMENT = new Set(["in_progress", "delivered", ...FIX_REQUEST_MONEY_RETURNED]);

export const KEEP_STATUS_ON_PAYMENT_SQL = sqlList([...KEEP_STATUS_ON_PAYMENT]);

export const MONEY_RETURNED_SQL = sqlList(FIX_REQUEST_MONEY_RETURNED);

export const FORFEITED_DISPUTE_EVENTS = ["dispute.lost", "dispute.accepted"];

export const REPAIR_SPRINT_BLOCKED_FIX_REQUEST_STATUSES = new Set(REBUY_BLOCKED_FIX_REQUEST_STATUSES);

export const CHECKOUT_URL_TTL_HOURS = 24;

export const UNATTRIBUTABLE_PAYMENT_IDENTITY_REASONS = new Set([
  "checkout_product_mismatch",
  "repair_sprint_checkout_target_missing",
  "customer_email_mismatch",
  "product_mismatch",
  "missing_product_cart",
  "product_quantity_mismatch"
]);

export const MIN_EXPECTED_AMOUNT_RATIO = 0.5;

/** @param {string} eventType */
export function isRefundOrDisputeEvent(eventType) {
  return (
    DODO_REFUND_SUCCESS_EVENTS.has(eventType) ||
    DODO_REFUND_FAILURE_EVENTS.has(eventType) ||
    DODO_DISPUTE_EVENTS.has(eventType) ||
    DODO_DISPUTE_RESOLVED_EVENTS.has(eventType)
  );
}

export const STILL_UNPAID_SQL = `paid_at IS NULL AND status NOT IN (${[
  ...PAID_LIKE_FIX_REQUEST_STATUSES,
  ...REBUY_BLOCKED_FIX_REQUEST_STATUSES
]
  .map((status) => `'${status}'`)
  .join(", ")})`;
