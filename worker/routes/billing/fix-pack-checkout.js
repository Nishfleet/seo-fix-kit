import { hasFullReportAccess } from "../../lib/plan-access.js";
import { dodoProductId, hasDodoCheckoutConfig } from "../../../shared/dodo.js";
import { betaAccessResponse, betaAccessStatus } from "../../lib/auth.js";
import { json, jsonNoStore } from "../../lib/http.js";
import {
  SHOPIFY_BILLING_PROVIDER,
  createShopifyOneTimeCharge,
  shopifyBilledConnection
} from "../../lib/shopify-billing.js";
import { reportJsonForRow } from "../../lib/report-data.js";
import { fixRequestResponse } from "../../lib/serializers.js";
import { OFFER_KEYS } from "../../../shared/offers.js";
import { isSafeReportId, isoSecondsFromNow, parseJson } from "../../lib/text.js";
import { parseJsonBody } from "../../lib/validation.js";
import {
  FIX_PACK_OFFER,
  PAID_LIKE_FIX_REQUEST_STATUSES,
  REBUY_BLOCKED_FIX_REQUEST_STATUSES,
  CHECKOUT_URL_TTL_HOURS,
  STILL_UNPAID_SQL
} from "./catalog.js";
import {
  getOrCreateFixRequest,
  latestFixRequestForReport,
  fixPackRepairContext,
  fixPackCheckoutSchemaStatus,
  checkoutRepairTarget,
  checkoutRepairTargetMatches,
  seedRepairProposalsForFixRequest,
  fixRequestWithProposalSummary
} from "./fix-requests.js";
import { previewDodoFixPackPricing, createDodoFixPackCheckout } from "./dodo-checkout.js";
import { fixRequestById } from "./payment-identity.js";
import { shopifyPlanPrice, shopifyReturnUrl } from "./shopify-charges.js";
import {
  ReportCheckoutBody,
  checkoutQuotaResponse,
  claimFixRequestCheckoutLock,
  paidDuringCheckoutResponse,
  releaseFixRequestCheckoutLock,
  checkoutInProgressResponse
} from "./checkout-common.js";

/** @typedef {import("./catalog.js").FixRequestRecord} FixRequestRecord */
/** @typedef {{ id: string, url: string, target_host: string | null, owner_email: string, owner_invite_id: string | null, score: number | null, summary_json: string | null, report_json: string | null, expires_at: string | null }} CheckoutReportRow The audit_reports columns a checkout reads */
/** @typedef {{ status?: string | null, checkout_url?: string | null, checkout_session_id?: string | null, checkout_created_at?: string | null, checkout_repair_json?: string | null }} CheckoutColumns */

/** @param {CheckoutColumns} [fixRequest] */
function isFreshCheckout(fixRequest = {}) {
  return Boolean(
    fixRequest.status === "checkout_created" &&
    fixRequest.checkout_url &&
    fixRequest.checkout_session_id &&
    fixRequest.checkout_created_at &&
    fixRequest.checkout_created_at > isoSecondsFromNow(-CHECKOUT_URL_TTL_HOURS * 60 * 60)
  );
}

/** @param {Request} request @param {Env} env @param {{ ownerEmail?: string }} access */
async function expectedFixPackPrice(request, env, access) {
  try {
    const pricing = await previewDodoFixPackPricing(request, env, access);
    return {
      amount:
        Number.isFinite(pricing.amountMinor) && /** @type {number} finite, so not null */ (pricing.amountMinor) > 0
          ? pricing.amountMinor
          : null,
      currency: pricing.currency || null
    };
  } catch {
    return { amount: null, currency: null };
  }
}

/** @param {Request} request @param {Env} env */
export async function requestFixPack(request, env) {
  const access = await betaAccessStatus(request, env);
  if (!access.ok) return betaAccessResponse(access);
  const fixPackLimited = await checkoutQuotaResponse(env, access, "fix-pack");
  if (fixPackLimited) return fixPackLimited;

  const parsed = await parseJsonBody(request, ReportCheckoutBody);
  if (parsed.error) return json(parsed.error, 400);
  const body = parsed.data;
  const reportId = body.reportId;
  if (!isSafeReportId(reportId)) return json({ error: "Report not found." }, 404);

  /** @type {CheckoutReportRow | null} */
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

  if (REBUY_BLOCKED_FIX_REQUEST_STATUSES.has(/** @type {string} */ (existingFixRequest?.status))) {
    return jsonNoStore({
      ok: true,
      mode: /** @type {FixRequestRecord} its status is in the set, so the row exists */ (existingFixRequest).status,
      checkoutAvailable: false,
      message:
        "This Fix Pack was refunded or disputed, so checkout is closed for this report. Email support@seofixkit.com to start a new repair.",
      request: fixRequestWithProposalSummary(
        /** @type {FixRequestRecord} */ (existingFixRequest),
        skippedProposalSeed,
        now
      ),
      offer: FIX_PACK_OFFER,
      selectedRepair: null
    });
  }

  if (PAID_LIKE_FIX_REQUEST_STATUSES.has(/** @type {string} */ (existingFixRequest?.status))) {
    const proposalSeed = await seedRepairProposalsForFixRequest(env, report, existingFixRequest, row, access, now);
    return jsonNoStore({
      ok: true,
      mode: /** @type {FixRequestRecord} its status is in the set, so the row exists */ (existingFixRequest).status,
      request: fixRequestWithProposalSummary(/** @type {FixRequestRecord} */ (existingFixRequest), proposalSeed, now),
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

  /** @param {Parameters<typeof fixRequestWithProposalSummary>[0] & CheckoutColumns} current */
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
  /** @type {{ checkoutSessionId: string, checkoutUrl: string, productId?: string }} Shopify charges carry no product id */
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
        error: /** @type {Error | undefined} */ (error)?.message || "Dodo checkout could not be created.",
        code: /** @type {{ code?: string } | undefined} */ (error)?.code || "DODO_CHECKOUT_ERROR",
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

/** @param {{ queueItemId?: string, issueId?: string, severity?: string, priority?: unknown } | null} [selectedRepair] */
function lockedRepairSummary(selectedRepair = null) {
  if (!selectedRepair) return null;
  return {
    queueItemId: selectedRepair.queueItemId || "",
    issueId: selectedRepair.issueId || "",
    severity: selectedRepair.severity || "notice",
    priority: Number(selectedRepair.priority || 0)
  };
}
