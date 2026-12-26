import { FIX_PACK_OFFER, MONITORING_OFFER, MONITORING_PLAN, planProductFor } from "./catalog.js";
import { OFFER_KEYS } from "../../../shared/offers.js";
import { REFERRAL_PERCENT, referralCodeFor, referralsOn } from "../../lib/referrals.js";
import {
  SHOPIFY_BILLING_PROVIDER,
  shopifyBilledConnection,
  shopifyBillingAdminUrl
} from "../../lib/shopify-billing.js";
import { betaAccessResponse, betaAccessStatus } from "../../lib/auth.js";
import { billingFixRequestResponse } from "../../lib/serializers.js";
import { billingPaymentResponse } from "./fix-requests.js";
import { cleanReportDomain, safeHostname } from "../../lib/text.js";
import {
  dodoAgencyAnnualProductId,
  dodoApiKey,
  dodoBaseUrl,
  dodoCheckoutConfigStatus,
  dodoCountryFromRequest,
  dodoMonitoringAnnualProductId,
  dodoMonitoringCheckoutConfigStatus,
  dodoRepairSprintCheckoutConfigStatus
} from "../../../shared/dodo.js";
import { dodoConfigMissing, fetchDodoJson, safeDodoCheckoutUrl } from "./dodo-client.js";
import { dodoListedProductPrice, loadPublicPlans } from "../../lib/plan-pricing.js";
import { jsonNoStore, secureHeaders } from "../../lib/http.js";
import { lastUpgradeFailedAt, monitoringEntitlementSchemaStatus } from "./plan-entitlements.js";
import { monitoringAccessForOwner, offerCatalogForOwner } from "../../lib/offers.js";
import { previewDodoFixPackPricing } from "./dodo-checkout.js";
import { proTrialDays, proTrialEligible, proTrialEndsAt } from "../../lib/pro-trial.js";
import { repairProposalSummariesForFixRequests } from "../../lib/repair-proposal-summary.js";
import { teaserReportsOn } from "../../lib/plan-access.js";

/** @typedef {import("./catalog.js").FixRequestRecord} FixRequestRecord */
/** @typedef {import("../../../shared/dodo.js").DodoCheckoutConfigStatus} DodoCheckoutConfigStatus */
/** @typedef {{ host: string, siteClaimId: string, auditScheduleId: string }} EligibleSite */
/** @typedef {{ targetHost?: string, host?: string, targetUrl?: string | null, url?: string | null }} MonitoringTargetInput */

/** @param {Request} request @param {Env} env */
export async function getPublicPlanPricing(request, env) {
  const { teaser, plans, region } = await loadPublicPlans(env, { country: dodoCountryFromRequest(request) });
  return new Response(JSON.stringify({ ok: true, teaser, plans, region }), {
    headers: secureHeaders({
      "content-type": "application/json; charset=utf-8",
      "cache-control": "private, max-age=300",
      vary: "cf-ipcountry"
    })
  });
}

/** @param {Request} request @param {Env} env */
export async function getFixPackPricingPreview(request, env) {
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
        code: /** @type {{ code?: string } | undefined} */ (error)?.code || "PRICING_UNAVAILABLE",
        message:
          /** @type {Error | undefined} */ (error)?.message ||
          "Dodo Payments did not return a price. Try again in a minute.",
        pricing: {
          status: "unavailable",
          source: "dodo"
        }
      },
      503
    );
  }
}

/** @param {Request} request @param {Env} env */
export async function getBillingSummary(request, env) {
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
  /** @type {D1Result<FixRequestRecord>} */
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

/** @param {Env} env @param {string} ownerEmail */
async function billingPortalReference(env, ownerEmail) {
  /** @type {{ subscription_id: string } | null} */
  const subscription = await env.WAITLIST_DB.prepare(
    `SELECT subscription_id FROM offer_entitlements
     WHERE owner_email = ? AND source = 'dodo_subscription' AND subscription_id IS NOT NULL AND subscription_id != ''
     ORDER BY updated_at DESC LIMIT 1`
  )
    .bind(ownerEmail)
    .first();
  if (subscription?.subscription_id) return { kind: "subscriptions", id: String(subscription.subscription_id) };
  /** @type {{ payment_id: string } | null} */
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

/** @param {Request} request @param {Env} env */
export async function openBillingPortal(request, env) {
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
    console.error("billing portal failed", /** @type {Error | undefined} */ (error)?.message);
    return jsonNoStore(
      { error: "Dodo Payments didn't open the billing page. Try again in a minute, or email support@seofixkit.com." },
      502
    );
  }
}

/** @param {Request} request @param {Env} env @param {{ ownerEmail?: string }} access @param {DodoCheckoutConfigStatus} config */
export async function billingPricingState(request, env, access, config) {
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
      message:
        /** @type {Error | undefined} */ (error)?.message ||
        "Dodo Payments did not return a price. Try again in a minute."
    };
  }
}

/** @param {Env} env @param {string} ownerEmail */
async function activeAuditScheduleCount(env, ownerEmail) {
  if (!ownerEmail) return 0;
  try {
    /** @type {{ count: number } | null} */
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

/** @param {Env} env @param {string} ownerEmail */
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

/** @param {{ status?: string }} [monitoring] @param {{ checkoutReady?: boolean }} [config] */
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

/** @param {Env} env @param {{ ownerEmail: string }} access @param {MonitoringTargetInput} [body] */
export async function monitoringCheckoutContext(env, access, body = {}) {
  const requestedHost =
    cleanReportDomain(body.targetHost || body.host || "") || safeHostname(body.targetUrl || body.url || "");
  const [siteRows, scheduleRows] = await Promise.all([
    /** @type {Promise<D1Result<{ id: string, host: string | null, status: string, updated_at: string }>>} */ (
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
        .all()
    ),
    /** @type {Promise<D1Result<{ id: string, target_url: string | null, target_host: string | null, interval_days: number, max_pages: number, updated_at: string }>>} */ (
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
    )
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

  /** @type {Map<string, EligibleSite>} */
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

/** @param {{ targetHost?: string, siteClaimId?: string, auditScheduleId?: string }} [context] */
export function monitoringCheckoutTargetResponse(context = {}) {
  return {
    targetHost: context.targetHost || "",
    siteClaimId: context.siteClaimId || "",
    auditScheduleId: context.auditScheduleId || ""
  };
}

/** @param {{ status?: number, code?: string, error?: string, message?: string, monitoring?: unknown, target?: unknown, missing?: unknown, eligibleSites?: unknown }} [input] */
export function monitoringCheckoutErrorResponse({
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
