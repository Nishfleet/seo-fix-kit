import { referralCodeFor, referralsOn, REFERRAL_PERCENT } from "../lib/referrals.js";
import { discountCodesOn } from "../../shared/pricing-flags.js";
import { hasFullReportAccess, teaserReportsOn } from "../lib/plan-access.js";
import { changeDodoPlan, matchingProductId, moneyLabel, previewDodoPlanChange } from "../lib/retention.js";
import { proTrialDays, proTrialEligible, proTrialEndsAt, trialDaysLeft } from "../lib/pro-trial.js";
import {
  dodoAdaptiveCurrencyFeesInclusive,
  dodoApiKey,
  dodoBaseUrl,
  dodoCheckoutConfigStatus,
  dodoCountryFromRequest,
  dodoMonitoringCheckoutConfigStatus,
  dodoAgencyCheckoutConfigStatus,
  dodoAgencyAnnualProductId,
  dodoMonitoringAnnualProductId,
  dodoProductId,
  dodoRepairSprintCheckoutConfigStatus,
  dodoRepairSprintProductId,
  hasDodoCheckoutConfig,
  hasDodoMonitoringCheckoutConfig
} from "../../shared/dodo.js";
import { betaAccessResponse, betaAccessStatus } from "../lib/auth.js";
import { json, jsonNoStore, secureHeaders } from "../lib/http.js";
import { monitoringAccessForOwner, offerCatalogForOwner } from "../lib/offers.js";
import { dodoListedProductPrice, loadPublicPlans } from "../lib/plan-pricing.js";
import {
  SHOPIFY_BILLING_PROVIDER,
  createShopifyOneTimeCharge,
  shopifyBilledConnection,
  shopifyBillingAdminUrl
} from "../lib/shopify-billing.js";
import { reportJsonForRow } from "../lib/report-data.js";
import { repairProposalSummariesForFixRequests } from "../lib/repair-proposal-summary.js";
import { checkQuotaSet } from "../lib/security.js";
import { billingFixRequestResponse, fixRequestResponse } from "../lib/serializers.js";
import { OFFER_KEYS, repairSprintEligibilityFromProposals } from "../../shared/offers.js";
import {
  cleanReportDomain,
  hourWindow,
  isSafeReportId,
  isoSecondsFromNow,
  normalizeEmail,
  parseJson,
  safeHostname
} from "../lib/text.js";
import { body, flag, parseJsonBody, text, z } from "../lib/validation.js";
import {
  fetchDodoJson,
  dodoProviderError,
  safeDodoCheckoutUrl,
  parseDodoPricingPreview,
  dodoConfigMissing,
  objectValue,
  textValue,
  numberOrNull,
  normalizeCurrencyCode
} from "./billing/dodo-client.js";
import {
  notifyPaymentSucceeded,
  fixRequestNotificationRecipients,
  notifyFixRequestStatus,
  hasSentFixRequestNotification,
  logFixRequestNotification,
  logFixRequestEvent,
  reportForNotification
} from "./billing/fix-request-notifications.js";
import {
  FIX_PACK_OFFER,
  MONITORING_OFFER,
  AGENCY_OFFER,
  SUBSCRIPTION_PLANS,
  MONITORING_PLAN,
  planProductFor,
  withCheckoutCountry,
  annualUnavailableResponse,
  REPAIR_SPRINT_OFFER,
  FIX_PACK_DUE_DAYS,
  FIX_PACK_NEXT_UPDATE_DAYS,
  PAID_LIKE_FIX_REQUEST_STATUSES,
  REBUY_BLOCKED_FIX_REQUEST_STATUSES,
  REPAIR_SPRINT_BLOCKED_FIX_REQUEST_STATUSES,
  CHECKOUT_URL_TTL_HOURS,
  STILL_UNPAID_SQL
} from "./billing/catalog.js";
import {
  getOrCreateFixRequest,
  latestFixRequestForReport,
  fixPackRepairContext,
  fixPackCheckoutSchemaStatus,
  checkoutRepairTarget,
  checkoutRepairTargetMatches,
  checkoutRepairSprintTarget,
  checkoutRepairSprintTargetMatches,
  repairSprintProposalsForCheckout,
  repairSprintProposalSummary,
  attachRepairSprintProposalsToFixRequest,
  repairSprintCheckoutErrorResponse,
  seedRepairProposalsForFixRequest,
  fixRequestWithProposalSummary,
  jsonForStorage,
  billingPaymentResponse,
  isAllowedAdminStatusTransition,
  validateFinalReportForFixRequest
} from "./billing/fix-requests.js";
import {
  previewDodoFixPackPricing,
  createDodoCheckout,
  createDodoFixPackCheckout,
  createDodoRepairSprintCheckout,
  createDodoMonitoringCheckout
} from "./billing/dodo-checkout.js";
import {
  fixRequestById,
  findFixRequestForPayment,
  dodoPaymentIdentityStatus,
  markDodoWebhookProcessed
} from "./billing/payment-identity.js";
import {
  lastUpgradeFailedAt,
  monitoringEntitlementSchemaStatus,
  dodoSubscriptionIdentityStatus,
  monitoringSubscriptionNextStatus,
  findPlanEntitlement,
  logOfferEntitlementEvent
} from "./billing/plan-entitlements.js";
import { isPartialRefund } from "./billing/payment-records.js";
import {
  shopifyPlanPrice,
  shopifyReturnUrl,
  shopifyNonprofitDiscount,
  createShopifyPlanCharge,
  shopifyOneTimePurchaseUpdated,
  finishShopifyCharge,
  endShopifyPlansForShop,
  shopifySubscriptionUpdated,
  createShopifyRepairSprintCharge,
  settleUnpaidShopifyCharges
} from "./billing/shopify-charges.js";
import {
  handleDodoWebhook,
  applyDodoEvent,
  reserveDodoWebhookEvent,
  processDodoPaymentWebhook,
  processDodoSubscriptionWebhook
} from "./billing/dodo-webhooks.js";

const ReportCheckoutBody = body({
  reportId: text(140),
  note: text(1000),
  testMode: flag(),
  isTest: flag(),
  issueId: text(160),
  issue_id: text(160),
  queueItemId: text(160),
  queue_item_id: text(160),
  selectedRepair: z.object({ issueId: text(160), queueItemId: text(160) }).nullish(),
  selected_repair: z.object({ issue_id: text(160), queue_item_id: text(160) }).nullish()
});

const MonitoringCheckoutBody = body({
  targetHost: text(500),
  host: text(500),
  targetUrl: z.string().nullish(),
  url: z.string().nullish(),
  interval: z.enum(["month", "year"]).nullish()
});

const PlanCheckoutBody = body({
  interval: z.enum(["month", "year"]).nullish(),
  confirm: z.boolean().nullish()
});

const CHECKOUT_LOCK_SECONDS = 30;

const CHECKOUT_HOURLY_LIMIT = 10;

async function checkoutQuotaResponse(env, access, kind) {
  const hour = hourWindow(new Date());
  const quota = await checkQuotaSet(env, [
    {
      bucket: `checkout:${kind}:${hour.key}:${normalizeEmail(access.ownerEmail)}`,
      limit: CHECKOUT_HOURLY_LIMIT,
      windowStart: hour.key,
      resetAt: hour.resetAt,
      error: "Too many checkout attempts. Try again in an hour, or email support@seofixkit.com."
    }
  ]);
  if (quota.ok) return null;
  return jsonNoStore({ error: quota.error, code: "CHECKOUT_RATE_LIMITED", resetAt: quota.resetAt }, 429);
}

async function claimFixRequestCheckoutLock(env, fixRequestId) {
  const result = await env.WAITLIST_DB.prepare(
    `UPDATE fix_requests
     SET checkout_lock_until = ?
     WHERE id = ?
       AND (checkout_lock_until IS NULL OR checkout_lock_until <= ?)`
  )
    .bind(isoSecondsFromNow(CHECKOUT_LOCK_SECONDS), fixRequestId, new Date().toISOString())
    .run();
  return Number(result?.meta?.changes || 0) === 1;
}

async function paidDuringCheckoutResponse(env, fixRequestId, offer, now) {
  await releaseFixRequestCheckoutLock(env, fixRequestId);
  const current = await fixRequestById(env, fixRequestId);
  return jsonNoStore({
    ok: true,
    mode: current?.status || "paid",
    checkoutAvailable: false,
    request: fixRequestResponse(current || { id: fixRequestId }, now),
    offer,
    selectedRepair: null
  });
}

async function releaseFixRequestCheckoutLock(env, fixRequestId) {
  await env.WAITLIST_DB.prepare("UPDATE fix_requests SET checkout_lock_until = NULL WHERE id = ?")
    .bind(fixRequestId)
    .run();
}

function isFreshCheckout(fixRequest = {}) {
  return Boolean(
    fixRequest.status === "checkout_created" &&
    fixRequest.checkout_url &&
    fixRequest.checkout_session_id &&
    fixRequest.checkout_created_at &&
    fixRequest.checkout_created_at > isoSecondsFromNow(-CHECKOUT_URL_TTL_HOURS * 60 * 60)
  );
}

function checkoutInProgressResponse(extra = {}) {
  return jsonNoStore(
    {
      ok: false,
      code: "CHECKOUT_IN_PROGRESS",
      error: "Checkout is already being opened for this report. Wait a few seconds and try again.",
      checkoutAvailable: false,
      ...extra
    },
    409
  );
}

async function expectedFixPackPrice(request, env, access) {
  try {
    const pricing = await previewDodoFixPackPricing(request, env, access);
    return {
      amount: Number.isFinite(pricing.amountMinor) && pricing.amountMinor > 0 ? pricing.amountMinor : null,
      currency: pricing.currency || null
    };
  } catch {
    return { amount: null, currency: null };
  }
}

async function requestFixPack(request, env) {
  const access = await betaAccessStatus(request, env);
  if (!access.ok) return betaAccessResponse(access);
  const fixPackLimited = await checkoutQuotaResponse(env, access, "fix-pack");
  if (fixPackLimited) return fixPackLimited;

  const parsed = await parseJsonBody(request, ReportCheckoutBody);
  if (parsed.error) return json(parsed.error, 400);
  const body = parsed.data;
  const reportId = body.reportId;
  if (!isSafeReportId(reportId)) return json({ error: "Report not found." }, 404);

  const row = await env.WAITLIST_DB.prepare(
    `SELECT id, url, target_host, owner_email, owner_invite_id, score, summary_json, report_json, expires_at
     FROM audit_reports
     WHERE id = ?
     LIMIT 1`
  )
    .bind(reportId)
    .first();
  if (!row?.id || row.owner_email !== access.ownerEmail) return json({ error: "Report not found." }, 404);
  if (
    row.owner_invite_id &&
    !access.memberEmail &&
    access.accessMode !== "founder-override" &&
    row.owner_invite_id !== access.inviteId
  ) {
    return json({ error: "Report not found." }, 404);
  }
  if (row.expires_at && row.expires_at <= new Date().toISOString())
    return json({ error: "This report expired. Run a new audit to get a fresh report." }, 404);

  const summary = parseJson(row.summary_json, {});
  const report = parseJson(await reportJsonForRow(env, row), {});
  const now = new Date().toISOString();
  const note = body.note;
  const isTest = (body.testMode || body.isTest) && access.accessMode === "founder-override";
  const existingFixRequest = await latestFixRequestForReport(env, row.id, access.ownerEmail);
  const skippedProposalSeed = { status: "skipped", total: 0, created: 0, executable: 0 };

  if (existingFixRequest?.status === "delivered") {
    return jsonNoStore({
      ok: true,
      mode: existingFixRequest.status,
      request: fixRequestWithProposalSummary(existingFixRequest, skippedProposalSeed, now),
      offer: FIX_PACK_OFFER,
      selectedRepair: null
    });
  }

  if (REBUY_BLOCKED_FIX_REQUEST_STATUSES.has(existingFixRequest?.status)) {
    return jsonNoStore({
      ok: true,
      mode: existingFixRequest.status,
      checkoutAvailable: false,
      message:
        "This Fix Pack was refunded or disputed, so checkout is closed for this report. Email support@seofixkit.com to start a new repair.",
      request: fixRequestWithProposalSummary(existingFixRequest, skippedProposalSeed, now),
      offer: FIX_PACK_OFFER,
      selectedRepair: null
    });
  }

  if (PAID_LIKE_FIX_REQUEST_STATUSES.has(existingFixRequest?.status)) {
    const proposalSeed = await seedRepairProposalsForFixRequest(env, report, existingFixRequest, row, access, now);
    return jsonNoStore({
      ok: true,
      mode: existingFixRequest.status,
      request: fixRequestWithProposalSummary(existingFixRequest, proposalSeed, now),
      offer: FIX_PACK_OFFER,
      selectedRepair: null
    });
  }

  const repairContext = await fixPackRepairContext(env, access, row.id, report, body);

  if (repairContext.selectionConflict) {
    return jsonNoStore(
      {
        error: "That repair is no longer open for checkout. Refresh the report and pick an open repair.",
        code: "FIX_PACK_REPAIR_SELECTION_UNAVAILABLE",
        checkoutAvailable: false,
        offer: FIX_PACK_OFFER,
        selectedRepair: null
      },
      409
    );
  }

  const shownRepair = (await hasFullReportAccess(env, access, row.id))
    ? repairContext.selectedRepair
    : lockedRepairSummary(repairContext.selectedRepair);

  if (!repairContext.selectedRepair) {
    return jsonNoStore(
      {
        error: "This report has no open repairs to buy.",
        checkoutAvailable: false,
        offer: FIX_PACK_OFFER,
        selectedRepair: null
      },
      409
    );
  }

  const fixRequest =
    existingFixRequest ||
    (await getOrCreateFixRequest(env, row, access, summary, note, now, {
      isTest,
      selectedRepair: repairContext.selectedRepair
    }));

  const cachedFixPackCheckout = (current) =>
    isFreshCheckout(current) && checkoutRepairTargetMatches(current, repairContext.selectedRepair)
      ? jsonNoStore({
          ok: true,
          mode: "checkout",
          checkoutUrl: current.checkout_url,
          request: fixRequestWithProposalSummary(current, skippedProposalSeed, now),
          offer: FIX_PACK_OFFER,
          selectedRepair: shownRepair
        })
      : null;
  const cachedResponse = cachedFixPackCheckout(fixRequest);
  if (cachedResponse) return cachedResponse;

  const shopifyConnection = await shopifyBilledConnection(env, access.ownerEmail).catch(() => null);
  if (!shopifyConnection && !hasDodoCheckoutConfig(env)) {
    return jsonNoStore({
      ok: true,
      mode: "request",
      checkoutAvailable: false,
      message: "Fix request saved. Checkout is not open yet, so you have not been charged.",
      request: fixRequestWithProposalSummary(fixRequest, skippedProposalSeed, now),
      offer: FIX_PACK_OFFER,
      selectedRepair: shownRepair
    });
  }

  const checkoutSchema = await fixPackCheckoutSchemaStatus(env);
  if (!checkoutSchema.ok) {
    return jsonNoStore(
      {
        error: "Fix Pack checkout storage is being updated. Try again in a few minutes.",
        code: "FIX_PACK_CHECKOUT_SCHEMA_MISSING",
        checkoutAvailable: false,
        request: fixRequestResponse(fixRequest, now),
        offer: FIX_PACK_OFFER,
        selectedRepair: shownRepair
      },
      503
    );
  }

  if (!(await claimFixRequestCheckoutLock(env, fixRequest.id))) {
    const current = await fixRequestById(env, fixRequest.id);
    return (
      cachedFixPackCheckout(current || {}) ||
      checkoutInProgressResponse({ offer: FIX_PACK_OFFER, selectedRepair: shownRepair })
    );
  }
  const claimed = (await fixRequestById(env, fixRequest.id)) || fixRequest;
  const claimedCached = cachedFixPackCheckout(claimed);
  if (
    claimedCached ||
    PAID_LIKE_FIX_REQUEST_STATUSES.has(claimed.status) ||
    REBUY_BLOCKED_FIX_REQUEST_STATUSES.has(claimed.status)
  ) {
    await releaseFixRequestCheckoutLock(env, fixRequest.id);
    return claimedCached || checkoutInProgressResponse({ offer: FIX_PACK_OFFER, selectedRepair: null });
  }

  let expectedPrice;
  let checkout;
  try {
    if (shopifyConnection) {
      const price = await shopifyPlanPrice(env, OFFER_KEYS.FIX_PACK);
      expectedPrice = { amount: price.amountMinor, currency: price.currency };
      checkout = await createShopifyOneTimeCharge(shopifyConnection, {
        name: `SEO Fix Kit Fix Pack for ${row.target_host || "your store"}`.slice(0, 255),
        price,
        returnUrl: await shopifyReturnUrl(request, env, {
          o: access.ownerEmail,
          k: OFFER_KEYS.FIX_PACK,
          fr: fixRequest.id
        })
      });
    } else {
      expectedPrice = await expectedFixPackPrice(request, env, access);
      checkout = await createDodoFixPackCheckout(request, env, row, fixRequest, access, repairContext.selectedRepair);
    }
  } catch (error) {
    await releaseFixRequestCheckoutLock(env, fixRequest.id);
    return jsonNoStore(
      {
        error: error?.message || "Dodo checkout could not be created.",
        code: error?.code || "DODO_CHECKOUT_ERROR",
        request: fixRequestWithProposalSummary(fixRequest, skippedProposalSeed, now),
        offer: FIX_PACK_OFFER,
        selectedRepair: shownRepair
      },
      503
    );
  }
  const checkoutCreatedAt = new Date().toISOString();
  const saved = await env.WAITLIST_DB.prepare(
    `UPDATE fix_requests
     SET status = 'checkout_created',
         checkout_session_id = ?,
         checkout_url = ?,
         checkout_created_at = ?,
         product_id = ?,
         checkout_repair_json = ?,
         expected_amount = ?,
         expected_currency = ?,
         checkout_lock_until = NULL,
         updated_at = ?
     WHERE id = ? AND ${STILL_UNPAID_SQL}`
  )
    .bind(
      checkout.checkoutSessionId,
      checkout.checkoutUrl,
      checkoutCreatedAt,
      shopifyConnection ? SHOPIFY_BILLING_PROVIDER : checkout.productId || dodoProductId(env),
      JSON.stringify(checkoutRepairTarget(repairContext.selectedRepair)),
      expectedPrice.amount,
      expectedPrice.currency,
      checkoutCreatedAt,
      fixRequest.id
    )
    .run();
  if (!saved?.meta?.changes) return paidDuringCheckoutResponse(env, fixRequest.id, FIX_PACK_OFFER, now);

  return jsonNoStore({
    ok: true,
    mode: "checkout",
    checkoutUrl: checkout.checkoutUrl,
    request: {
      ...fixRequestWithProposalSummary(fixRequest, skippedProposalSeed, checkoutCreatedAt),
      status: "checkout_created",
      checkoutSessionId: checkout.checkoutSessionId,
      offer: FIX_PACK_OFFER,
      checkoutCreatedAt
    },
    offer: FIX_PACK_OFFER,
    selectedRepair: shownRepair
  });
}

async function requestRepairSprintCheckout(request, env) {
  const access = await betaAccessStatus(request, env);
  if (!access.ok) return betaAccessResponse(access);
  const sprintLimited = await checkoutQuotaResponse(env, access, "repair-sprint");
  if (sprintLimited) return sprintLimited;
  const shopifyConnection = await shopifyBilledConnection(env, access.ownerEmail).catch(() => null);

  const parsed = await parseJsonBody(request, ReportCheckoutBody);
  if (parsed.error) return json(parsed.error, 400);
  const body = parsed.data;
  const reportId = body.reportId;
  if (!isSafeReportId(reportId)) return json({ error: "Report not found." }, 404);

  const row = await env.WAITLIST_DB.prepare(
    `SELECT id, url, target_host, owner_email, owner_invite_id, score, summary_json, report_json, expires_at
     FROM audit_reports
     WHERE id = ?
     LIMIT 1`
  )
    .bind(reportId)
    .first();
  if (!row?.id || row.owner_email !== access.ownerEmail) return json({ error: "Report not found." }, 404);
  if (
    row.owner_invite_id &&
    !access.memberEmail &&
    access.accessMode !== "founder-override" &&
    row.owner_invite_id !== access.inviteId
  ) {
    return json({ error: "Report not found." }, 404);
  }
  if (row.expires_at && row.expires_at <= new Date().toISOString())
    return json({ error: "This report expired. Run a new audit to get a fresh report." }, 404);

  const now = new Date().toISOString();
  const existingFixRequest = await latestFixRequestForReport(env, row.id, access.ownerEmail);
  if (REPAIR_SPRINT_BLOCKED_FIX_REQUEST_STATUSES.has(existingFixRequest?.status)) {
    const blockedEligibility = repairSprintEligibilityFromProposals([], existingFixRequest, {
      checkoutReady: false
    });
    return repairSprintCheckoutErrorResponse({
      status: 409,
      code: "REPAIR_SPRINT_REBUY_BLOCKED",
      error:
        "A payment for this report was refunded or disputed. Email support@seofixkit.com to start a new Repair Sprint.",
      repairSprint: {
        ...blockedEligibility,
        status: "blocked",
        message:
          "A payment for this report was refunded or disputed. Email support@seofixkit.com to start a new Repair Sprint."
      },
      proposalSummary: repairSprintProposalSummary([]),
      request: fixRequestWithProposalSummary(existingFixRequest, repairSprintProposalSummary([]), now)
    });
  }
  let proposals;
  try {
    proposals = await repairSprintProposalsForCheckout(env, row.id, access.ownerEmail);
  } catch {
    return repairSprintCheckoutErrorResponse({
      status: 503,
      code: "REPAIR_SPRINT_PROPOSAL_STORAGE_UNAVAILABLE",
      error: "Repair Sprint proposal storage is being updated. Try again in a few minutes.",
      repairSprint: repairSprintEligibilityFromProposals([], existingFixRequest, { checkoutReady: false }),
      proposalSummary: {
        status: "unavailable",
        total: 0,
        executable: 0,
        approved: 0,
        approvedExecutable: 0,
        delivered: 0
      },
      request: existingFixRequest ? fixRequestWithProposalSummary(existingFixRequest, null, now) : null
    });
  }
  const proposalSummary = repairSprintProposalSummary(proposals);
  const config = shopifyConnection
    ? {
        ...dodoRepairSprintCheckoutConfigStatus(env),
        checkoutReady: Boolean(dodoRepairSprintProductId(env) && dodoApiKey(env) && dodoBaseUrl(env))
      }
    : dodoRepairSprintCheckoutConfigStatus(env);
  const eligibility = repairSprintEligibilityFromProposals(proposals, existingFixRequest, {
    checkoutReady: config.checkoutReady
  });

  if (eligibility.status !== "approval_ready") {
    return repairSprintCheckoutErrorResponse({
      status: eligibility.status === "active" ? 409 : 422,
      code: eligibility.status === "active" ? "REPAIR_SPRINT_ALREADY_PAID" : "REPAIR_SPRINT_NOT_READY",
      error: eligibility.message,
      repairSprint: eligibility,
      proposalSummary,
      request: existingFixRequest ? fixRequestWithProposalSummary(existingFixRequest, proposalSummary, now) : null
    });
  }

  if (!config.checkoutReady) {
    return repairSprintCheckoutErrorResponse({
      status: 503,
      code: "REPAIR_SPRINT_CHECKOUT_NOT_CONFIGURED",
      error: "Repair Sprint checkout is not open yet. You have not been charged.",
      missing: dodoConfigMissing(config),
      repairSprint: eligibility,
      proposalSummary,
      request: existingFixRequest ? fixRequestWithProposalSummary(existingFixRequest, proposalSummary, now) : null
    });
  }

  const schema = await fixPackCheckoutSchemaStatus(env);
  if (!schema.ok) {
    return repairSprintCheckoutErrorResponse({
      status: 503,
      code: "REPAIR_SPRINT_CHECKOUT_SCHEMA_MISSING",
      error: "Repair Sprint checkout storage is being updated. Try again in a few minutes.",
      repairSprint: eligibility,
      proposalSummary,
      request: existingFixRequest ? fixRequestWithProposalSummary(existingFixRequest, proposalSummary, now) : null
    });
  }

  const report = parseJson(await reportJsonForRow(env, row), {});
  const summary = parseJson(row.summary_json, report.summary || {});
  const note = body.note;
  const isTest = (body.testMode || body.isTest) && access.accessMode === "founder-override";
  const fixRequest =
    existingFixRequest ||
    (await getOrCreateFixRequest(env, row, access, summary, note, now, {
      isTest
    }));

  const checkoutTarget = checkoutRepairSprintTarget(proposals);
  const cachedCheckoutFresh =
    fixRequest.status === "checkout_created" &&
    fixRequest.product_id === dodoRepairSprintProductId(env) &&
    fixRequest.checkout_url &&
    fixRequest.checkout_session_id &&
    fixRequest.checkout_created_at &&
    fixRequest.checkout_created_at > isoSecondsFromNow(-CHECKOUT_URL_TTL_HOURS * 60 * 60) &&
    checkoutRepairSprintTargetMatches(fixRequest, checkoutTarget);
  if (cachedCheckoutFresh) {
    return jsonNoStore({
      ok: true,
      mode: "checkout",
      checkoutUrl: fixRequest.checkout_url,
      request: fixRequestWithProposalSummary(fixRequest, proposalSummary, now),
      offer: REPAIR_SPRINT_OFFER,
      repairSprint: {
        ...eligibility,
        checkoutLive: true
      },
      proposalSummary
    });
  }
  if (!(await claimFixRequestCheckoutLock(env, fixRequest.id))) {
    return checkoutInProgressResponse({ offer: REPAIR_SPRINT_OFFER, proposalSummary });
  }
  let checkout;
  try {
    checkout = shopifyConnection
      ? await createShopifyRepairSprintCharge(request, env, shopifyConnection, row, fixRequest, access)
      : await createDodoRepairSprintCheckout(request, env, row, fixRequest, access, checkoutTarget);
  } catch (error) {
    await releaseFixRequestCheckoutLock(env, fixRequest.id);
    return repairSprintCheckoutErrorResponse({
      status: 503,
      code: error?.code || "DODO_REPAIR_SPRINT_CHECKOUT_ERROR",
      error: error?.message || "Dodo Repair Sprint checkout could not be created.",
      repairSprint: eligibility,
      proposalSummary,
      request: fixRequestWithProposalSummary(fixRequest, proposalSummary, now)
    });
  }
  const checkoutCreatedAt = new Date().toISOString();
  const saved = await env.WAITLIST_DB.prepare(
    `UPDATE fix_requests
     SET status = 'checkout_created',
         checkout_session_id = ?,
         checkout_url = ?,
         checkout_created_at = ?,
         product_id = ?,
         checkout_repair_json = ?,
         expected_amount = NULL,
         expected_currency = NULL,
         checkout_lock_until = NULL,
         updated_at = ?
     WHERE id = ? AND ${STILL_UNPAID_SQL}`
  )
    .bind(
      checkout.checkoutSessionId,
      checkout.checkoutUrl,
      checkoutCreatedAt,
      dodoRepairSprintProductId(env),
      JSON.stringify(checkoutTarget),
      checkoutCreatedAt,
      fixRequest.id
    )
    .run();
  if (!saved?.meta?.changes) return paidDuringCheckoutResponse(env, fixRequest.id, REPAIR_SPRINT_OFFER, now);
  await attachRepairSprintProposalsToFixRequest(env, fixRequest, proposals, now);

  return jsonNoStore({
    ok: true,
    mode: "checkout",
    checkoutUrl: checkout.checkoutUrl,
    request: {
      ...fixRequestWithProposalSummary(fixRequest, proposalSummary, checkoutCreatedAt),
      status: "checkout_created",
      checkoutSessionId: checkout.checkoutSessionId,
      offer: REPAIR_SPRINT_OFFER,
      checkoutCreatedAt
    },
    offer: REPAIR_SPRINT_OFFER,
    repairSprint: {
      ...eligibility,
      checkoutLive: true
    },
    proposalSummary
  });
}

async function requestMonitoringCheckout(request, env) {
  const access = await betaAccessStatus(request, env);
  if (!access.ok) return betaAccessResponse(access);

  const parsed = await parseJsonBody(request, MonitoringCheckoutBody);
  if (parsed.error) return json(parsed.error, 400);
  const body = parsed.data;
  const config = dodoMonitoringCheckoutConfigStatus(env);
  const shopifyConnection = await shopifyBilledConnection(env, access.ownerEmail).catch(() => null);
  if (!shopifyConnection && !hasDodoMonitoringCheckoutConfig(env)) {
    const monitoring = await monitoringAccessForOwner(env, access.ownerEmail, 0);
    return monitoringCheckoutErrorResponse({
      status: 503,
      code: "MONITORING_CHECKOUT_NOT_CONFIGURED",
      error: "Monitoring checkout is not open yet. You have not been charged.",
      missing: dodoConfigMissing(config),
      monitoring,
      target: monitoringCheckoutTargetResponse()
    });
  }
  const interval = body.interval === "year" ? "year" : "month";
  if (interval === "year" && (shopifyConnection || !dodoMonitoringAnnualProductId(env))) {
    return annualUnavailableResponse(MONITORING_OFFER, shopifyConnection ? "shopify" : "");
  }
  const monitoringLimited = await checkoutQuotaResponse(env, access, "monitoring");
  if (monitoringLimited) return monitoringLimited;

  const schema = await monitoringEntitlementSchemaStatus(env);
  if (!schema.ok) {
    const monitoring = await monitoringAccessForOwner(env, access.ownerEmail, 0);
    return monitoringCheckoutErrorResponse({
      status: 503,
      code: "MONITORING_ENTITLEMENT_SCHEMA_MISSING",
      error: "Monitoring entitlement storage is being updated. Try again in a few minutes.",
      monitoring,
      target: monitoringCheckoutTargetResponse()
    });
  }

  let context;
  try {
    context = await monitoringCheckoutContext(env, access, body);
  } catch {
    const monitoring = await monitoringAccessForOwner(env, access.ownerEmail, 0);
    return monitoringCheckoutErrorResponse({
      status: 503,
      code: "MONITORING_ELIGIBILITY_UNAVAILABLE",
      error: "Monitoring eligibility could not be checked. Retry after site and schedule storage is ready.",
      monitoring,
      target: monitoringCheckoutTargetResponse()
    });
  }
  const monitoring = await monitoringAccessForOwner(env, access.ownerEmail, context.activeScheduleCount);

  if (monitoring.status === "active") {
    return jsonNoStore({
      ok: true,
      mode: "active",
      checkoutAvailable: false,
      message: "Monitoring is already on for this workspace.",
      monitoring,
      offer: MONITORING_OFFER
    });
  }

  if (!context.targetHost) {
    return monitoringCheckoutErrorResponse({
      status: 409,
      code: "MONITORING_SITE_REQUIRED",
      error: "Verify a site or add a monitor first, then start monitoring checkout.",
      monitoring,
      eligibleSites: context.eligibleSites,
      target: monitoringCheckoutTargetResponse(context)
    });
  }

  const trialDays = (await proTrialEligible(env, access.ownerEmail)) ? proTrialDays(env) : 0;
  const checkoutResponse = (checkoutUrl) =>
    jsonNoStore({
      ok: true,
      mode: "checkout",
      checkoutUrl,
      checkoutAvailable: true,
      message: shopifyConnection
        ? trialDays
          ? `Approve the charge in Shopify to start your ${trialDays}-day free trial. Shopify bills nothing unless you keep Pro past day ${trialDays}.`
          : "Approve the charge in Shopify. Pro starts as soon as you do."
        : trialDays
          ? `Checkout opens on Dodo Payments. Add a card to start your ${trialDays}-day free trial. You pay nothing unless you keep Pro past day ${trialDays}.`
          : "Checkout opens on Dodo Payments. Pro starts once Dodo confirms your payment.",
      trialDays,
      monitoring,
      offer: MONITORING_OFFER,
      target: monitoringCheckoutTargetResponse(context)
    });

  let lock;
  try {
    lock = await claimMonitoringCheckout(env, access.ownerEmail, context.targetHost, interval);
  } catch {
    return monitoringCheckoutErrorResponse({
      status: 503,
      code: "MONITORING_CHECKOUT_SCHEMA_MISSING",
      error: "Monitoring checkout storage is being updated. Try again in a few minutes.",
      monitoring,
      target: monitoringCheckoutTargetResponse(context)
    });
  }
  if (lock.cachedUrl) return checkoutResponse(lock.cachedUrl);
  if (!lock.claimed) {
    return monitoringCheckoutErrorResponse({
      status: 409,
      code: "CHECKOUT_IN_PROGRESS",
      error: "Monitoring checkout is already being opened. Wait a few seconds and try again.",
      monitoring,
      target: monitoringCheckoutTargetResponse(context)
    });
  }

  let checkout;
  try {
    checkout = shopifyConnection
      ? await createShopifyPlanCharge(request, env, shopifyConnection, access, MONITORING_PLAN, trialDays, {
          discount: await shopifyNonprofitDiscount(env, access.ownerEmail)
        })
      : await createDodoMonitoringCheckout(request, env, access, context, interval, trialDays);
  } catch (error) {
    await releaseMonitoringCheckoutLock(env, access.ownerEmail);
    return monitoringCheckoutErrorResponse({
      status: 503,
      code: error?.code || "DODO_MONITORING_CHECKOUT_ERROR",
      error: error?.message || "Dodo monitoring checkout could not be created.",
      monitoring,
      target: monitoringCheckoutTargetResponse(context)
    });
  }
  const createdAt = new Date().toISOString();
  await env.WAITLIST_DB.prepare(
    `UPDATE monitoring_checkout_sessions
     SET target_host = ?, checkout_session_id = ?, checkout_url = ?, checkout_created_at = ?,
         billing_interval = ?, lock_until = NULL, updated_at = ?
     WHERE owner_email = ?`
  )
    .bind(
      context.targetHost,
      checkout.checkoutSessionId,
      checkout.checkoutUrl,
      createdAt,
      interval,
      createdAt,
      access.ownerEmail
    )
    .run();

  return checkoutResponse(checkout.checkoutUrl);
}

async function requestAgencyCheckout(request, env) {
  const access = await betaAccessStatus(request, env);
  if (!access.ok) return betaAccessResponse(access);
  const plan = SUBSCRIPTION_PLANS[AGENCY_OFFER.productKey];
  const config = dodoAgencyCheckoutConfigStatus(env);
  const shopifyConnection = await shopifyBilledConnection(env, access.ownerEmail).catch(() => null);
  const parsed = await parseJsonBody(request, PlanCheckoutBody);
  if (parsed.error) return json(parsed.error, 400);
  const interval = parsed.data?.interval === "year" ? "year" : "month";
  if (interval === "year" && (shopifyConnection || !plan.annualProductId(env))) {
    return annualUnavailableResponse(AGENCY_OFFER, shopifyConnection ? "shopify" : "");
  }
  if (!shopifyConnection && !config.checkoutReady) {
    return jsonNoStore(
      {
        error: "Agency Workspace checkout is not open yet. You have not been charged.",
        code: "AGENCY_CHECKOUT_NOT_CONFIGURED",
        missing: dodoConfigMissing(config),
        offer: AGENCY_OFFER
      },
      503
    );
  }
  const limited = await checkoutQuotaResponse(env, access, "agency");
  if (limited) return limited;
  const schema = await monitoringEntitlementSchemaStatus(env);
  if (!schema.ok) {
    return jsonNoStore(
      {
        error: "Billing storage is being updated. Try again in a few minutes.",
        code: "PLAN_ENTITLEMENT_SCHEMA_MISSING"
      },
      503
    );
  }
  const active = await findPlanEntitlement(env, access.ownerEmail, "", { offerKey: plan.offerKey });
  if (active?.status === "active") {
    return jsonNoStore({
      ok: true,
      mode: "active",
      checkoutAvailable: false,
      message: "Agency Workspace is already on for this workspace.",
      offer: AGENCY_OFFER
    });
  }
  if (!shopifyConnection) {
    const upgraded = await upgradeProToAgency(env, access.ownerEmail, interval, parsed.data?.confirm === true);
    if (upgraded) return upgraded;
  }
  const trialEndsAt = shopifyConnection ? await proTrialEndsAt(env, access.ownerEmail) : "";
  const trialDays = trialDaysLeft(trialEndsAt);
  const checkoutResponse = (checkoutUrl) =>
    jsonNoStore({
      ok: true,
      mode: "checkout",
      checkoutUrl,
      checkoutAvailable: true,
      message: !shopifyConnection
        ? "Checkout opens on Dodo Payments. Agency Workspace starts once Dodo confirms your payment."
        : trialDays
          ? `Approve the charge in Shopify. Your free trial carries on with Agency, so you pay nothing today, and Shopify bills Agency from ${new Date(trialEndsAt).toLocaleDateString("en-US", { month: "long", day: "numeric", timeZone: "UTC" })}.`
          : "Approve the charge in Shopify. Agency Workspace starts as soon as you do.",
      ...(trialDays ? { trial: { endsAt: trialEndsAt, provider: SHOPIFY_BILLING_PROVIDER } } : {}),
      offer: AGENCY_OFFER
    });
  const lock = await claimPlanCheckout(env, access.ownerEmail, plan.offerKey, interval);
  if (lock.cachedUrl) return checkoutResponse(lock.cachedUrl);
  if (!lock.claimed) {
    return jsonNoStore(
      { error: "Checkout is already being opened. Wait a few seconds and try again.", code: "CHECKOUT_IN_PROGRESS" },
      409
    );
  }
  let checkout;
  try {
    checkout = shopifyConnection
      ? await createShopifyPlanCharge(request, env, shopifyConnection, access, plan, trialDays)
      : await createDodoPlanCheckout(request, env, access, plan, interval);
  } catch (error) {
    await env.WAITLIST_DB.prepare(
      "UPDATE plan_checkout_sessions SET lock_until = NULL WHERE owner_email = ? AND offer_key = ?"
    )
      .bind(access.ownerEmail, plan.offerKey)
      .run();
    return jsonNoStore(
      {
        error: error?.message || "Dodo checkout could not be created.",
        code: error?.code || "DODO_PLAN_CHECKOUT_ERROR",
        offer: AGENCY_OFFER
      },
      503
    );
  }
  const createdAt = new Date().toISOString();
  await env.WAITLIST_DB.prepare(
    `UPDATE plan_checkout_sessions
     SET checkout_session_id = ?, checkout_url = ?, checkout_created_at = ?, billing_interval = ?, lock_until = NULL,
         updated_at = ?
     WHERE owner_email = ? AND offer_key = ?`
  )
    .bind(
      checkout.checkoutSessionId,
      checkout.checkoutUrl,
      createdAt,
      interval,
      createdAt,
      access.ownerEmail,
      plan.offerKey
    )
    .run();
  return checkoutResponse(checkout.checkoutUrl);
}

async function upgradeProToAgency(env, ownerEmail, interval, confirm) {
  const pro = await env.WAITLIST_DB.prepare(
    `SELECT id, subscription_id, product_id, trial_ends_at FROM offer_entitlements
      WHERE owner_email = ? AND offer_key = ? AND provider = 'dodo' AND status = 'active' AND revoked_at IS NULL
        AND COALESCE(subscription_id, '') != '' LIMIT 1`
  )
    .bind(ownerEmail, OFFER_KEYS.MONITORING)
    .first();
  if (!pro) return null;
  const productId = matchingProductId(env, OFFER_KEYS.AGENCY_WORKSPACE, interval, pro.product_id || "");
  if (!productId) return null;
  const trialEndsAt = pro.trial_ends_at && pro.trial_ends_at > new Date().toISOString() ? pro.trial_ends_at : "";
  const change = {
    productId,
    effectiveAt: "immediately",
    proration: trialEndsAt ? "do_not_bill" : "prorated_immediately",
    onPaymentFailure: "prevent_change"
  };
  if (!confirm) return previewAgencyUpgrade(env, pro.subscription_id, change, trialEndsAt);
  try {
    await changeDodoPlan(env, pro.subscription_id, change);
  } catch (error) {
    console.error("Dodo Pro to Agency plan change failed", error?.message);
    return jsonNoStore(
      {
        error:
          "Dodo Payments didn't make the upgrade. You haven't been charged. Try again, or email support@seofixkit.com.",
        code: "AGENCY_UPGRADE_FAILED",
        offer: AGENCY_OFFER
      },
      502
    );
  }
  await logOfferEntitlementEvent(env, {
    offerKey: OFFER_KEYS.MONITORING,
    ownerEmail,
    entitlementId: pro.id,
    event: "upgrade_requested",
    fromStatus: "active",
    toStatus: "active",
    detail: { subscriptionId: pro.subscription_id, toOfferKey: OFFER_KEYS.AGENCY_WORKSPACE, productId }
  });
  return jsonNoStore({
    ok: true,
    mode: "upgraded",
    checkoutAvailable: false,
    message: trialEndsAt
      ? "Upgraded. Agency Workspace starts as soon as Dodo confirms, usually within a minute. Your free trial carries on."
      : "Upgraded. Agency Workspace starts as soon as Dodo confirms the payment, usually within a minute.",
    offer: AGENCY_OFFER
  });
}

async function previewAgencyUpgrade(env, subscriptionId, change, trialEndsAt) {
  let preview;
  try {
    preview = await previewDodoPlanChange(env, subscriptionId, change);
  } catch (error) {
    console.error("Dodo Pro to Agency preview failed", error?.message);
    return jsonNoStore(
      {
        error: "We couldn't price the upgrade with Dodo Payments. Nothing changed. Try again in a minute.",
        code: "AGENCY_UPGRADE_PREVIEW_FAILED",
        offer: AGENCY_OFFER
      },
      502
    );
  }
  const today = moneyLabel(trialEndsAt ? 0 : preview.amountMinor, preview.currency);
  return jsonNoStore({
    ok: true,
    mode: "upgrade_preview",
    checkoutAvailable: false,
    upgrade: {
      trial: Boolean(trialEndsAt),
      dueToday: today,
      nextAmount: moneyLabel(preview.nextAmountMinor, preview.currency),
      nextBillingDate: trialEndsAt || preview.nextBillingDate
    },
    offer: AGENCY_OFFER
  });
}

async function claimPlanCheckout(env, ownerEmail, offerKey, interval = "month") {
  const row = await env.WAITLIST_DB.prepare(
    "SELECT * FROM plan_checkout_sessions WHERE owner_email = ? AND offer_key = ? LIMIT 1"
  )
    .bind(ownerEmail, offerKey)
    .first();
  if (
    row?.checkout_url &&
    (row.billing_interval || "month") === interval &&
    row.checkout_created_at &&
    row.checkout_created_at > isoSecondsFromNow(-CHECKOUT_URL_TTL_HOURS * 60 * 60)
  ) {
    return { claimed: false, cachedUrl: row.checkout_url };
  }
  const now = new Date().toISOString();
  const result = await env.WAITLIST_DB.prepare(
    `INSERT INTO plan_checkout_sessions (owner_email, offer_key, lock_until, updated_at)
     VALUES (?, ?, ?, ?)
     ON CONFLICT(owner_email, offer_key) DO UPDATE SET
       lock_until = excluded.lock_until,
       updated_at = excluded.updated_at
     WHERE plan_checkout_sessions.lock_until IS NULL OR plan_checkout_sessions.lock_until <= ?`
  )
    .bind(ownerEmail, offerKey, isoSecondsFromNow(CHECKOUT_LOCK_SECONDS), now, now)
    .run();
  return { claimed: Number(result?.meta?.changes || 0) === 1, cachedUrl: "" };
}

async function createDodoPlanCheckout(request, env, access, plan, interval = "month") {
  const returnUrl = new URL(request.url);
  returnUrl.pathname = "/beta/billing";
  returnUrl.search = "";
  returnUrl.searchParams.set("checkout", `${plan.offerKey}-return`);
  const product = planProductFor(request, env, plan, interval);
  const body = withCheckoutCountry(
    {
      product_cart: [{ product_id: product.productId, quantity: 1 }],
      return_url: returnUrl.toString(),
      adaptive_currency_fees_inclusive: dodoAdaptiveCurrencyFeesInclusive(env),
      feature_flags: { allow_discount_code: discountCodesOn(env) },
      customer: { email: access.ownerEmail },
      metadata: { product_key: plan.productKey, offer_key: plan.offerKey, owner_email: access.ownerEmail }
    },
    request,
    product
  );
  const { response, payload } = await fetchDodoJson(`${dodoBaseUrl(env)}/checkouts`, {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${dodoApiKey(env)}` },
    body: JSON.stringify(body)
  });
  if (!response.ok) {
    throw dodoProviderError(response, payload, "Checkout could not be started. Try again in a minute.");
  }
  const rawCheckoutUrl = payload.checkout_url || payload.payment_link || "";
  const checkoutUrl = safeDodoCheckoutUrl(rawCheckoutUrl, env);
  if (!checkoutUrl) {
    throw Object.assign(new Error("Dodo did not return a valid checkout URL."), { code: "DODO_CHECKOUT_URL_INVALID" });
  }
  return { checkoutUrl, checkoutSessionId: payload.session_id || payload.checkout_session_id || payload.id || "" };
}

function freshMonitoringCheckoutUrl(row, targetHost, interval = "month") {
  if (!row?.checkout_url || row.target_host !== targetHost || !row.checkout_created_at) return "";
  if ((row.billing_interval || "month") !== interval) return "";
  return row.checkout_created_at > isoSecondsFromNow(-CHECKOUT_URL_TTL_HOURS * 60 * 60) ? row.checkout_url : "";
}

async function monitoringCheckoutRow(env, ownerEmail) {
  return env.WAITLIST_DB.prepare("SELECT * FROM monitoring_checkout_sessions WHERE owner_email = ? LIMIT 1")
    .bind(ownerEmail)
    .first();
}

async function releaseMonitoringCheckoutLock(env, ownerEmail) {
  await env.WAITLIST_DB.prepare("UPDATE monitoring_checkout_sessions SET lock_until = NULL WHERE owner_email = ?")
    .bind(ownerEmail)
    .run();
}

async function claimMonitoringCheckout(env, ownerEmail, targetHost, interval = "month") {
  const cachedUrl = freshMonitoringCheckoutUrl(await monitoringCheckoutRow(env, ownerEmail), targetHost, interval);
  if (cachedUrl) return { claimed: false, cachedUrl };
  const now = new Date().toISOString();
  const result = await env.WAITLIST_DB.prepare(
    `INSERT INTO monitoring_checkout_sessions (owner_email, lock_until, updated_at)
     VALUES (?, ?, ?)
     ON CONFLICT(owner_email) DO UPDATE SET
       lock_until = excluded.lock_until,
       updated_at = excluded.updated_at
     WHERE monitoring_checkout_sessions.lock_until IS NULL OR monitoring_checkout_sessions.lock_until <= ?`
  )
    .bind(ownerEmail, isoSecondsFromNow(CHECKOUT_LOCK_SECONDS), now, now)
    .run();
  const claimed = Number(result?.meta?.changes || 0) === 1;
  const raced = freshMonitoringCheckoutUrl(await monitoringCheckoutRow(env, ownerEmail), targetHost, interval);
  if (raced) {
    if (claimed) await releaseMonitoringCheckoutLock(env, ownerEmail);
    return { claimed: false, cachedUrl: raced };
  }
  return { claimed, cachedUrl: "" };
}

async function getPublicPlanPricing(request, env) {
  const { teaser, plans, region } = await loadPublicPlans(env, { country: dodoCountryFromRequest(request) });
  return new Response(JSON.stringify({ ok: true, teaser, plans, region }), {
    headers: secureHeaders({
      "content-type": "application/json; charset=utf-8",
      "cache-control": "private, max-age=300",
      vary: "cf-ipcountry"
    })
  });
}

async function getFixPackPricingPreview(request, env) {
  const access = await betaAccessStatus(request, env);
  if (!access.ok) return betaAccessResponse(access);

  const config = dodoCheckoutConfigStatus(env);
  if (!config.checkoutReady) {
    return jsonNoStore(
      {
        ok: false,
        code: "PRICING_UNAVAILABLE",
        message: "Pricing is not available because checkout is not set up yet. Try again later.",
        pricing: {
          status: "unavailable",
          source: "dodo",
          environment: config.environment || "",
          missing: dodoConfigMissing(config)
        }
      },
      503
    );
  }

  try {
    const pricing = await previewDodoFixPackPricing(request, env, access);
    return jsonNoStore({ ok: true, pricing });
  } catch (error) {
    return jsonNoStore(
      {
        ok: false,
        code: error?.code || "PRICING_UNAVAILABLE",
        message: error?.message || "Dodo Payments did not return a price. Try again in a minute.",
        pricing: {
          status: "unavailable",
          source: "dodo"
        }
      },
      503
    );
  }
}

async function getBillingSummary(request, env) {
  const access = await betaAccessStatus(request, env);
  if (!access.ok) return betaAccessResponse(access);

  const now = new Date().toISOString();
  const dodoConfig = dodoCheckoutConfigStatus(env);
  const monitoringConfig = dodoMonitoringCheckoutConfigStatus(env);
  const repairSprintConfig = dodoRepairSprintCheckoutConfigStatus(env);
  const [monitoringEntitlementSchema, activeMonitorCount, monitoringEligibility] = await Promise.all([
    monitoringEntitlementSchemaStatus(env),
    activeAuditScheduleCount(env, access.ownerEmail),
    monitoringCheckoutEligibilitySummary(env, access.ownerEmail)
  ]);
  const monitoringCheckoutReady = monitoringConfig.checkoutReady && monitoringEntitlementSchema.ok;
  const effectiveMonitoringConfig = {
    ...monitoringConfig,
    checkoutReady: monitoringCheckoutReady
  };
  const monitoring = await monitoringAccessForOwner(env, access.ownerEmail, activeMonitorCount);
  const [trialEligible, trialEndsAt, upgradeFailedAt, shopifyBilled] = await Promise.all([
    proTrialEligible(env, access.ownerEmail),
    proTrialEndsAt(env, access.ownerEmail),
    lastUpgradeFailedAt(env, access.ownerEmail),
    shopifyBilledConnection(env, access.ownerEmail)
      .then(Boolean)
      .catch(() => false)
  ]);
  const pricing = await billingPricingState(request, env, access, dodoConfig);
  const trialPrice =
    trialEligible && proTrialDays(env)
      ? await dodoListedProductPrice(env, planProductFor(request, env, MONITORING_PLAN, "month").productId).catch(
          () => null
        )
      : null;
  const offers = await offerCatalogForOwner(env, access.ownerEmail, {
    fixPackCheckoutReady: dodoConfig.checkoutReady,
    monitoringCheckoutReady,
    repairSprintCheckoutReady: repairSprintConfig.checkoutReady
  });
  const rows = await env.WAITLIST_DB.prepare(
    `SELECT *
     FROM fix_requests
     WHERE owner_email = ?
       AND is_test = 0
     ORDER BY updated_at DESC
     LIMIT 50`
  )
    .bind(access.ownerEmail)
    .all();
  const fixRows = rows.results;
  const proposalSummaries = await repairProposalSummariesForFixRequests(
    env,
    fixRows.map((row) => row.id),
    access.ownerEmail
  );
  const requests = fixRows.map((row) => billingFixRequestResponse(row, now, proposalSummaries.get(row.id)));
  const referralCode = referralsOn(env) ? await referralCodeFor(env, access.ownerEmail).catch(() => "") : "";
  const payments = fixRows
    .filter(
      (row) => row.payment_id || row.paid_at || row.refunded_at || row.dispute_event || row.status === "payment_failed"
    )
    .map(billingPaymentResponse);

  return jsonNoStore({
    ok: true,
    teaser: teaserReportsOn(env),
    manageBilling: Boolean(await billingPortalReference(env, access.ownerEmail)),
    owner: {
      email: access.ownerEmail
    },
    provider: {
      name: "Dodo Payments",
      source: "dodo",
      environment: dodoConfig.environment || "",
      checkoutReady: dodoConfig.checkoutReady,
      missing: dodoConfigMissing(dodoConfig),
      monitoringCheckoutReady,
      monitoringMissing: dodoConfigMissing(monitoringConfig),
      repairSprintCheckoutReady: repairSprintConfig.checkoutReady,
      repairSprintMissing: dodoConfigMissing(repairSprintConfig),
      monitoringEntitlementSchemaReady: monitoringEntitlementSchema.ok,
      annualReady: {
        [OFFER_KEYS.MONITORING]: Boolean(dodoMonitoringAnnualProductId(env)),
        [OFFER_KEYS.AGENCY_WORKSPACE]: Boolean(dodoAgencyAnnualProductId(env))
      }
    },
    billingLayer: {
      name: "BillingSDK-compatible customer portal",
      mode: "worker-dodo-source-of-truth"
    },
    product: {
      ...FIX_PACK_OFFER,
      mode: "one_time_fix_pack",
      checkoutStartsFrom: "report",
      checkoutNote: "Start checkout from a report with proven fixes so payment stays tied to a repair brief."
    },
    pricing,
    offers,
    referral: referralCode
      ? { code: referralCode, url: `${new URL(request.url).origin}/?ref=${referralCode}`, percent: REFERRAL_PERCENT }
      : null,
    monitoring: {
      ...monitoring,
      ...monitoringEligibility,
      checkoutReady: monitoringCheckoutReady,
      trial: {
        days: trialEligible ? proTrialDays(env) : 0,
        price: trialPrice?.price || "",
        cadence: trialPrice?.cadence || "",
        endsAt: trialEndsAt,
        provider: shopifyBilled ? SHOPIFY_BILLING_PROVIDER : "dodo"
      },
      upgradeFailedAt,
      checkoutMissing: [
        ...dodoConfigMissing(monitoringConfig),
        ...(monitoringEntitlementSchema.ok ? [] : ["entitlementSchema"])
      ],
      offer: MONITORING_OFFER
    },
    subscriptionState: billingSubscriptionState(monitoring, effectiveMonitoringConfig),
    subscriptions:
      monitoring.status === "active"
        ? [
            {
              offerKey: OFFER_KEYS.MONITORING,
              name: MONITORING_OFFER.name,
              status: "active",
              activeCount: monitoring.activeCount,
              limit: monitoring.limit,
              currentPeriodEnd: monitoring.currentPeriodEnd || ""
            }
          ]
        : [],
    requests,
    payments,
    generatedAt: now
  });
}

async function billingPortalReference(env, ownerEmail) {
  const subscription = await env.WAITLIST_DB.prepare(
    `SELECT subscription_id FROM offer_entitlements
     WHERE owner_email = ? AND source = 'dodo_subscription' AND subscription_id IS NOT NULL AND subscription_id != ''
     ORDER BY updated_at DESC LIMIT 1`
  )
    .bind(ownerEmail)
    .first();
  if (subscription?.subscription_id) return { kind: "subscriptions", id: String(subscription.subscription_id) };
  const payment = await env.WAITLIST_DB.prepare(
    `SELECT payment_id FROM fix_requests
     WHERE owner_email = ? AND is_test = 0 AND payment_id IS NOT NULL AND payment_id != ''
     ORDER BY updated_at DESC LIMIT 1`
  )
    .bind(ownerEmail)
    .first();
  if (payment?.payment_id) return { kind: "payments", id: String(payment.payment_id) };
  return null;
}

async function openBillingPortal(request, env) {
  const access = await betaAccessStatus(request, env);
  if (!access.ok) return betaAccessResponse(access);
  const shopifyConnection = await shopifyBilledConnection(env, access.ownerEmail).catch(() => null);
  if (shopifyConnection) return jsonNoStore({ ok: true, url: shopifyBillingAdminUrl(shopifyConnection.meta.shop) });
  const base = dodoBaseUrl(env);
  const apiKey = dodoApiKey(env);
  if (!base || !apiKey) {
    return jsonNoStore({ error: "Billing management isn't set up yet. Email support@seofixkit.com." }, 503);
  }
  const reference = await billingPortalReference(env, access.ownerEmail);
  if (!reference) {
    return jsonNoStore(
      { error: "You haven't paid for anything yet, so there is nothing to manage.", code: "NO_BILLING_ACCOUNT" },
      404
    );
  }
  const headers = { authorization: `Bearer ${apiKey}` };
  try {
    const found = await fetchDodoJson(`${base}/${reference.kind}/${encodeURIComponent(reference.id)}`, { headers });
    const customerId = String(found.payload?.customer?.customer_id || found.payload?.customer_id || "");
    if (!found.response.ok || !customerId) throw new Error(`Dodo ${reference.kind} lookup ${found.response.status}`);
    const returnUrl = new URL("/beta/billing", request.url).toString();
    const session = await fetchDodoJson(
      `${base}/customers/${encodeURIComponent(customerId)}/customer-portal/session?return_url=${encodeURIComponent(returnUrl)}`,
      { method: "POST", headers }
    );
    const url = safeDodoCheckoutUrl(session.payload?.link, env);
    if (!session.response.ok || !url) throw new Error(`Dodo portal session ${session.response.status}`);
    return jsonNoStore({ ok: true, url });
  } catch (error) {
    console.error("billing portal failed", error?.message);
    return jsonNoStore(
      { error: "Dodo Payments didn't open the billing page. Try again in a minute, or email support@seofixkit.com." },
      502
    );
  }
}

async function billingPricingState(request, env, access, config) {
  if (!config.checkoutReady) {
    return {
      status: "unavailable",
      source: "dodo",
      environment: config.environment || "",
      missing: dodoConfigMissing(config),
      message: "Pricing is not available because checkout is not set up yet. Try again later."
    };
  }

  try {
    return await previewDodoFixPackPricing(request, env, access);
  } catch (error) {
    return {
      status: "unavailable",
      source: "dodo",
      environment: config.environment || "",
      missing: [],
      message: error?.message || "Dodo Payments did not return a price. Try again in a minute."
    };
  }
}

async function activeAuditScheduleCount(env, ownerEmail) {
  if (!ownerEmail) return 0;
  try {
    const row = await env.WAITLIST_DB.prepare(
      `SELECT COUNT(*) AS count
       FROM audit_schedules
       WHERE owner_email = ?
         AND status = 'active'`
    )
      .bind(ownerEmail)
      .first();
    return Number(row?.count || 0);
  } catch {
    return 0;
  }
}

async function monitoringCheckoutEligibilitySummary(env, ownerEmail) {
  try {
    const context = await monitoringCheckoutContext(env, { ownerEmail }, {});
    return {
      hasEligibleSite: Boolean(context.targetHost),
      eligibleSiteCount: context.eligibleSites.length
    };
  } catch {
    return {
      hasEligibleSite: false,
      eligibleSiteCount: 0
    };
  }
}

function billingSubscriptionState(monitoring = {}, config = {}) {
  if (monitoring.status === "active") {
    return {
      status: "active",
      label: "Pro active",
      message: "Weekly monitoring is on for this workspace."
    };
  }
  if (config.checkoutReady) {
    return {
      status: "available",
      label: "Pro available",
      message:
        "Paid monitoring is available for verified sites. It starts once Dodo Payments confirms your subscription."
    };
  }
  return {
    status: "not_live",
    label: "No recurring subscription",
    message: "You have no subscription. Paid monitoring is not on sale. The Fix Pack is a one-time payment."
  };
}

async function monitoringCheckoutContext(env, access, body = {}) {
  const requestedHost =
    cleanReportDomain(body.targetHost || body.host || "") || safeHostname(body.targetUrl || body.url || "");
  const [siteRows, scheduleRows] = await Promise.all([
    env.WAITLIST_DB.prepare(
      `SELECT id, host, status, updated_at
       FROM site_claims
       WHERE owner_email = ?
         AND status = 'verified'
         AND revoked_at IS NULL
       ORDER BY updated_at DESC
       LIMIT 20`
    )
      .bind(access.ownerEmail)
      .all(),
    env.WAITLIST_DB.prepare(
      `SELECT id, target_url, target_host, interval_days, max_pages, updated_at
       FROM audit_schedules
       WHERE owner_email = ?
         AND status = 'active'
       ORDER BY updated_at DESC
       LIMIT 20`
    )
      .bind(access.ownerEmail)
      .all()
  ]);
  const sites = siteRows.results
    .map((row) => ({ ...row, host: cleanReportDomain(row.host || "") }))
    .filter((row) => row.host);
  const schedules = scheduleRows.results
    .map((row) => ({
      ...row,
      target_host: cleanReportDomain(row.target_host || "") || safeHostname(row.target_url || "")
    }))
    .filter((row) => row.target_host);

  const eligible = new Map();
  for (const site of sites) {
    eligible.set(site.host, { host: site.host, siteClaimId: site.id || "", auditScheduleId: "" });
  }
  for (const schedule of schedules) {
    const current = eligible.get(schedule.target_host) || {
      host: schedule.target_host,
      siteClaimId: "",
      auditScheduleId: ""
    };
    eligible.set(schedule.target_host, { ...current, auditScheduleId: schedule.id || "" });
  }

  const fallback = schedules[0]?.target_host || sites[0]?.host || "";
  const targetHost = requestedHost ? (eligible.has(requestedHost) ? requestedHost : "") : fallback;
  const target = targetHost ? eligible.get(targetHost) : null;
  return {
    requestedHost,
    targetHost,
    siteClaimId: target?.siteClaimId || "",
    auditScheduleId: target?.auditScheduleId || "",
    activeScheduleCount: schedules.length,
    eligibleSites: [...eligible.values()].slice(0, 20)
  };
}

function monitoringCheckoutTargetResponse(context = {}) {
  return {
    targetHost: context.targetHost || "",
    siteClaimId: context.siteClaimId || "",
    auditScheduleId: context.auditScheduleId || ""
  };
}

function monitoringCheckoutErrorResponse({
  status = 503,
  code,
  error,
  message = "",
  monitoring = null,
  target = null,
  missing = undefined,
  eligibleSites = undefined
} = {}) {
  return jsonNoStore(
    {
      ok: false,
      code,
      error,
      message: message || error,
      checkoutAvailable: false,
      monitoring,
      offer: MONITORING_OFFER,
      target,
      ...(missing ? { missing } : {}),
      ...(eligibleSites ? { eligibleSites } : {})
    },
    status
  );
}

export {
  settleUnpaidShopifyCharges,
  shopifyReturnUrl,
  applyDodoEvent,
  isPartialRefund,
  AGENCY_OFFER,
  openBillingPortal,
  CHECKOUT_URL_TTL_HOURS,
  FIX_PACK_DUE_DAYS,
  FIX_PACK_NEXT_UPDATE_DAYS,
  FIX_PACK_OFFER,
  MONITORING_OFFER,
  PAID_LIKE_FIX_REQUEST_STATUSES,
  REBUY_BLOCKED_FIX_REQUEST_STATUSES,
  billingPaymentResponse,
  billingPricingState,
  checkoutQuotaResponse,
  createDodoCheckout,
  createDodoFixPackCheckout,
  createDodoMonitoringCheckout,
  dodoConfigMissing,
  dodoPaymentIdentityStatus,
  dodoSubscriptionIdentityStatus,
  endShopifyPlansForShop,
  shopifyOneTimePurchaseUpdated,
  fetchDodoJson,
  finishShopifyCharge,
  findFixRequestForPayment,
  findPlanEntitlement as findMonitoringEntitlement,
  fixRequestNotificationRecipients,
  getBillingSummary,
  getFixPackPricingPreview,
  getOrCreateFixRequest,
  getPublicPlanPricing,
  handleDodoWebhook,
  hasSentFixRequestNotification,
  isAllowedAdminStatusTransition,
  jsonForStorage,
  logFixRequestEvent,
  logOfferEntitlementEvent,
  logFixRequestNotification,
  markDodoWebhookProcessed,
  monitoringCheckoutContext,
  monitoringEntitlementSchemaStatus,
  monitoringSubscriptionNextStatus,
  normalizeCurrencyCode,
  notifyFixRequestStatus,
  notifyPaymentSucceeded,
  numberOrNull,
  objectValue,
  parseDodoPricingPreview,
  previewDodoFixPackPricing,
  processDodoPaymentWebhook,
  processDodoSubscriptionWebhook,
  reportForNotification,
  requestFixPack,
  requestAgencyCheckout,
  requestMonitoringCheckout,
  requestRepairSprintCheckout,
  reserveDodoWebhookEvent,
  safeDodoCheckoutUrl,
  seedRepairProposalsForFixRequest,
  shopifySubscriptionUpdated,
  textValue,
  validateFinalReportForFixRequest
};

function lockedRepairSummary(selectedRepair = null) {
  if (!selectedRepair) return null;
  return {
    queueItemId: selectedRepair.queueItemId || "",
    issueId: selectedRepair.issueId || "",
    severity: selectedRepair.severity || "notice",
    priority: Number(selectedRepair.priority || 0)
  };
}
