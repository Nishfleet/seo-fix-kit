import { FIX_PACK_ENV, FIX_PACK_OFFER, REPAIR_SPRINT_OFFER, isRefundOrDisputeEvent } from "./catalog.js";
import { OFFER_KEYS } from "../../../shared/offers.js";
import { checkoutRepairSprintTargetFromJson, checkoutRepairTargetFromJson } from "./fix-requests.js";
import { cleanQueueStatus } from "../../../shared/repair-queue.js";
import { cleanText, normalizeEmail } from "../../lib/text.js";
import { dodoBrandId, dodoProductMatchesAny, dodoRepairSprintProductId } from "../../../shared/dodo.js";
import { planProductIds } from "../../../shared/regional-pricing.js";

/** @typedef {import("./catalog.js").FixRequestRecord} FixRequestRecord */
/** @typedef {import("./catalog.js").FixRequestPaymentRow} FixRequestPaymentRow */
/** @typedef {ReturnType<typeof import("../../../shared/dodo.js").extractDodoPayment>} DodoPayment */
/** @typedef {{ queueItemId: string, issueId: string, status?: string }} RepairTarget */
/** @typedef {{ proposalIds?: string[], approved?: number }} SprintTarget */
/** @typedef {{ ok: false, reason: string }} IdentityRefused */
/** @typedef {{ ok: true, state: string, status: string, reason?: undefined }} TargetState */
/** @typedef {{ ok: true, paymentRole?: string, offerKey?: string, checkoutSessionState?: string, repairTargetState?: string, repairTargetStatus?: string }} IdentityConfirmed A refund or dispute names the paymentRole; a payment names the rest */

/** @param {Env} env @param {string} fixRequestId @returns {Promise<FixRequestRecord | null>} */
export async function fixRequestById(env, fixRequestId) {
  return env.WAITLIST_DB.prepare("SELECT * FROM fix_requests WHERE id = ? LIMIT 1").bind(fixRequestId).first();
}

/** @param {Env} env @param {string} paymentId @param {string} [fixRequestId] @returns {Promise<FixRequestPaymentRow | null>} */
export async function fixRequestPaymentRecord(env, paymentId, fixRequestId = "") {
  if (!paymentId) return null;
  try {
    return await env.WAITLIST_DB.prepare(
      `SELECT *
       FROM fix_request_payments
       WHERE payment_id = ?
         AND (? = '' OR fix_request_id = ?)
       LIMIT 1`
    )
      .bind(paymentId, fixRequestId, fixRequestId)
      .first();
  } catch {
    return null;
  }
}

/** @param {Env} env @param {{ metadataFixRequestId?: string, checkoutSessionId?: string, paymentId?: string }} payment
 * @returns {Promise<FixRequestRecord | null>} */
export async function findFixRequestForPayment(env, payment) {
  if (payment.metadataFixRequestId) {
    /** @type {FixRequestRecord | null} */
    const row = await env.WAITLIST_DB.prepare("SELECT * FROM fix_requests WHERE id = ? LIMIT 1")
      .bind(payment.metadataFixRequestId)
      .first();
    if (row?.id) return row;
  }
  if (payment.checkoutSessionId) {
    /** @type {FixRequestRecord | null} */
    const row = await env.WAITLIST_DB.prepare("SELECT * FROM fix_requests WHERE checkout_session_id = ? LIMIT 1")
      .bind(payment.checkoutSessionId)
      .first();
    if (row?.id) return row;
  }
  if (payment.paymentId) {
    /** @type {FixRequestRecord | null} */
    const row = await env.WAITLIST_DB.prepare("SELECT * FROM fix_requests WHERE payment_id = ? LIMIT 1")
      .bind(payment.paymentId)
      .first();
    if (row?.id) return row;
    const record = await fixRequestPaymentRecord(env, payment.paymentId);
    if (record?.fix_request_id) return fixRequestById(env, record.fix_request_id);
  }
  return null;
}

/** @param {Env} env @param {string} eventType @param {DodoPayment} payment @param {FixRequestRecord} fixRequest
 * @returns {Promise<IdentityRefused | IdentityConfirmed>} */
export async function dodoPaymentIdentityStatus(env, eventType, payment, fixRequest) {
  if (isRefundOrDisputeEvent(eventType)) {
    if (payment.paymentId && fixRequest.payment_id && payment.paymentId === fixRequest.payment_id) {
      return { ok: true, paymentRole: "primary" };
    }
    const record = await fixRequestPaymentRecord(env, payment.paymentId, fixRequest.id);
    if (record?.payment_id) return { ok: true, paymentRole: record.role === "primary" ? "primary" : "duplicate" };
    return { ok: false, reason: "payment_id_mismatch" };
  }

  const expectedPaymentProduct = dodoPaymentProductForKey(env, payment.metadataProductKey);
  if (!expectedPaymentProduct.productIds.length) {
    return { ok: false, reason: payment.metadataProductKey ? "product_key_mismatch" : "missing_product_key" };
  }
  if (!dodoProductMatchesAny(payment, expectedPaymentProduct.productIds)) {
    return { ok: false, reason: payment.productIds.length ? "product_mismatch" : "missing_product_cart" };
  }
  if (fixRequest.product_id && !expectedPaymentProduct.productIds.includes(fixRequest.product_id)) {
    return { ok: false, reason: "checkout_product_mismatch" };
  }
  if (payment.productQuantity !== 1) {
    return { ok: false, reason: "product_quantity_mismatch" };
  }
  const expectedBrandId = dodoBrandId(env);
  if (expectedBrandId && payment.brandId !== expectedBrandId) {
    return { ok: false, reason: payment.brandId ? "brand_mismatch" : "missing_brand_id" };
  }
  const expectedBusinessId = String(env.DODO_SEOFIXKIT_BUSINESS_ID || "");
  if (expectedBusinessId && payment.businessId !== expectedBusinessId) {
    return { ok: false, reason: payment.businessId ? "business_mismatch" : "missing_business_id" };
  }
  if (payment.metadataReportId && payment.metadataReportId !== fixRequest.report_id) {
    return { ok: false, reason: "report_id_mismatch" };
  }
  let checkoutSessionState = "current";
  if (
    fixRequest.checkout_session_id &&
    payment.checkoutSessionId &&
    payment.checkoutSessionId !== fixRequest.checkout_session_id
  ) {
    if (payment.metadataFixRequestId !== fixRequest.id || payment.metadataReportId !== fixRequest.report_id) {
      return { ok: false, reason: "checkout_session_mismatch" };
    }
    checkoutSessionState = "superseded";
  }
  /** @type {TargetState | null} */
  let repairTargetState = null;
  const sprintTarget = checkoutRepairSprintTargetFromJson(fixRequest.checkout_repair_json || "");
  const repairTarget = sprintTarget ? null : checkoutRepairTargetFromJson(fixRequest.checkout_repair_json || "");
  if (sprintTarget) {
    if (expectedPaymentProduct.offerKey !== OFFER_KEYS.REPAIR_SPRINT) {
      return { ok: false, reason: "checkout_offer_mismatch" };
    }
    const nextRepairTargetState = await checkoutRepairSprintFulfillmentState(env, fixRequest, sprintTarget);
    if (!nextRepairTargetState.ok) return nextRepairTargetState;
    repairTargetState = nextRepairTargetState;
  } else if (repairTarget) {
    if (expectedPaymentProduct.offerKey !== OFFER_KEYS.FIX_PACK) {
      return { ok: false, reason: "checkout_offer_mismatch" };
    }
    if (cleanText(payment.metadataRepairQueueItemId || "", 160) !== repairTarget.queueItemId) {
      return { ok: false, reason: "repair_target_mismatch" };
    }
    if (cleanText(payment.metadataRepairIssueId || "", 160) !== repairTarget.issueId) {
      return { ok: false, reason: "repair_target_mismatch" };
    }
    const nextRepairTargetState = await checkoutRepairTargetFulfillmentState(env, fixRequest, repairTarget);
    if (!nextRepairTargetState.ok) return nextRepairTargetState;
    repairTargetState = nextRepairTargetState;
  } else if (expectedPaymentProduct.offerKey === OFFER_KEYS.REPAIR_SPRINT) {
    return { ok: false, reason: "repair_sprint_checkout_target_missing" };
  }
  if (payment.customerEmail && normalizeEmail(payment.customerEmail) !== fixRequest.owner_email) {
    return { ok: false, reason: "customer_email_mismatch" };
  }
  if (!payment.amount || !payment.currency) {
    return { ok: false, reason: "missing_payment_amount" };
  }
  return {
    ok: true,
    offerKey: expectedPaymentProduct.offerKey,
    checkoutSessionState,
    repairTargetState: repairTargetState?.state || "",
    repairTargetStatus: repairTargetState?.status || ""
  };
}

/** @param {Env} env @param {string} [productKey] */
function dodoPaymentProductForKey(env, productKey = "") {
  if (productKey === FIX_PACK_OFFER.productKey) {
    return {
      offerKey: OFFER_KEYS.FIX_PACK,
      productIds: planProductIds(/** @type {Partial<Env>} */ (env), FIX_PACK_ENV)
    };
  }
  if (productKey === REPAIR_SPRINT_OFFER.productKey) {
    return {
      offerKey: OFFER_KEYS.REPAIR_SPRINT,
      productIds: [dodoRepairSprintProductId(env)].filter(Boolean)
    };
  }
  return { offerKey: "", productIds: [] };
}

/** @param {Env} env @param {{ report_id?: string, owner_email?: string }} fixRequest @param {Partial<RepairTarget>} repairTarget
 * @returns {Promise<IdentityRefused | TargetState>} */
async function checkoutRepairTargetFulfillmentState(env, fixRequest = {}, repairTarget = {}) {
  if (!repairTarget.queueItemId || !repairTarget.issueId) return { ok: false, reason: "repair_target_mismatch" };
  /** @type {{ id: string, issue_id: string, status: string } | null} */
  const row = await env.WAITLIST_DB.prepare(
    `SELECT id, issue_id, status
     FROM repair_queue_items
     WHERE id = ?
       AND report_id = ?
       AND owner_email = ?
     LIMIT 1`
  )
    .bind(repairTarget.queueItemId, fixRequest.report_id, fixRequest.owner_email)
    .first();
  if (!row?.id) return { ok: true, state: "missing", status: "" };
  if (row.issue_id !== repairTarget.issueId) return { ok: false, reason: "repair_target_mismatch" };
  const status = cleanQueueStatus(row.status);
  if (["fixed", "ignored"].includes(status)) return { ok: true, state: "closed", status };
  return { ok: true, state: "active", status };
}

/** @param {Env} env @param {{ id?: string, report_id?: string, owner_email?: string }} fixRequest @param {SprintTarget} sprintTarget
 * @returns {Promise<IdentityRefused | TargetState>} */
export async function checkoutRepairSprintFulfillmentState(env, fixRequest = {}, sprintTarget = {}) {
  /** @type {D1Result<{ id: string, issue_id: string, approval_status: string, execution_mode: string }>} */
  const rows = await env.WAITLIST_DB.prepare(
    `SELECT id, issue_id, approval_status, execution_mode
     FROM repair_proposals
     WHERE fix_request_id = ?
       AND report_id = ?
       AND owner_email = ?
     ORDER BY priority ASC, updated_at DESC
     LIMIT 50`
  )
    .bind(fixRequest.id, fixRequest.report_id, fixRequest.owner_email)
    .all();
  const approved = rows.results.filter(
    (proposal) => proposal.approval_status === "approved" && proposal.execution_mode !== "unsupported"
  );
  const proposalIds = approved
    .map((proposal) => cleanText(proposal.id || "", 160))
    .filter(Boolean)
    .sort();
  if (!approved.length || approved.length < Number(sprintTarget.approved || 0)) {
    return { ok: false, reason: "repair_sprint_approval_missing" };
  }
  if ((sprintTarget.proposalIds || []).some((id) => !proposalIds.includes(id))) {
    return { ok: false, reason: "repair_sprint_approval_mismatch" };
  }
  return { ok: true, state: "active", status: "approved" };
}

/** @param {Env} env @param {string} webhookId @param {string} status @param {unknown} [error] @param {string} [fixRequestId] */
export async function markDodoWebhookProcessed(env, webhookId, status, error = "", fixRequestId = "") {
  const now = new Date().toISOString();
  await env.WAITLIST_DB.prepare(
    `UPDATE dodo_webhook_events
     SET status = ?, error = ?, fix_request_id = COALESCE(NULLIF(fix_request_id, ''), ?), processed_at = ?, updated_at = ?
     WHERE webhook_id = ?`
  )
    .bind(status, String(error || "").slice(0, 1000), fixRequestId, status === "processed" ? now : "", now, webhookId)
    .run();
}
