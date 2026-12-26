import {
  dodoApiKey,
  dodoBaseUrl,
  dodoRepairSprintCheckoutConfigStatus,
  dodoRepairSprintProductId
} from "../../../shared/dodo.js";
import { betaAccessResponse, betaAccessStatus } from "../../lib/auth.js";
import { json, jsonNoStore } from "../../lib/http.js";
import { shopifyBilledConnection } from "../../lib/shopify-billing.js";
import { reportJsonForRow } from "../../lib/report-data.js";
import { repairSprintEligibilityFromProposals } from "../../../shared/offers.js";
import { isSafeReportId, isoSecondsFromNow, parseJson } from "../../lib/text.js";
import { parseJsonBody } from "../../lib/validation.js";
import { dodoConfigMissing } from "./dodo-client.js";
import {
  REPAIR_SPRINT_OFFER,
  REPAIR_SPRINT_BLOCKED_FIX_REQUEST_STATUSES,
  CHECKOUT_URL_TTL_HOURS,
  STILL_UNPAID_SQL
} from "./catalog.js";
import {
  getOrCreateFixRequest,
  latestFixRequestForReport,
  fixPackCheckoutSchemaStatus,
  checkoutRepairSprintTarget,
  checkoutRepairSprintTargetMatches,
  repairSprintProposalsForCheckout,
  repairSprintProposalSummary,
  attachRepairSprintProposalsToFixRequest,
  repairSprintCheckoutErrorResponse,
  fixRequestWithProposalSummary
} from "./fix-requests.js";
import { createDodoRepairSprintCheckout } from "./dodo-checkout.js";
import { createShopifyRepairSprintCharge } from "./shopify-charges.js";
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

/** @param {Request} request @param {Env} env */
export async function requestRepairSprintCheckout(request, env) {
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

  const now = new Date().toISOString();
  const existingFixRequest = await latestFixRequestForReport(env, row.id, access.ownerEmail);
  if (REPAIR_SPRINT_BLOCKED_FIX_REQUEST_STATUSES.has(/** @type {string} */ (existingFixRequest?.status))) {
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
      request: fixRequestWithProposalSummary(
        /** @type {FixRequestRecord} its status is in the set, so the row exists */ (existingFixRequest),
        repairSprintProposalSummary([]),
        now
      )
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
      code: /** @type {{ code?: string } | undefined} */ (error)?.code || "DODO_REPAIR_SPRINT_CHECKOUT_ERROR",
      error: /** @type {Error | undefined} */ (error)?.message || "Dodo Repair Sprint checkout could not be created.",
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
