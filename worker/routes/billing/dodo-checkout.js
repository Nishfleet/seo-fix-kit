import {
  FIX_PACK_OFFER,
  MONITORING_OFFER,
  MONITORING_PLAN,
  REPAIR_SPRINT_OFFER,
  fixPackProductFor,
  planProductFor,
  withCheckoutCountry
} from "./catalog.js";
import { OFFER_KEYS } from "../../../shared/offers.js";
import { checkoutDiscountCodes } from "../../lib/referrals.js";
import { cleanText, safeHostname } from "../../lib/text.js";
import { discountCodesOn } from "../../../shared/pricing-flags.js";
import {
  dodoAdaptiveCurrencyFeesInclusive,
  dodoApiKey,
  dodoBaseUrl,
  dodoCountryFromRequest,
  dodoFixPackProductId,
  dodoRepairSprintProductId
} from "../../../shared/dodo.js";
import { dodoProviderError, fetchDodoJson, parseDodoPricingPreview, safeDodoCheckoutUrl } from "./dodo-client.js";
import { nonprofitCheckoutCodes } from "../../lib/discount-requests.js";

/** @typedef {{ id: string, url: string, target_host?: string | null }} CheckoutReport The audit_reports columns a checkout names */
/** @typedef {{ issueId?: string, queueItemId?: string, title?: string, status?: string }} CheckoutRepair The Repair queue item a Fix Pack checkout is for */
/** @typedef {{ productId: string, tier?: string, returnPath: string, returnParams: Record<string, string>, email: string, metadata: Record<string, string>, discountCodes?: string[], subscriptionData?: Record<string, unknown> | null, label?: string }} CheckoutInput label is accepted and ignored */

/** @param {Partial<Env>} env @param {{ productId: string, country?: string, email?: string, fetchImpl?: typeof fetch }} input */
async function dodoCheckoutPreview(env, { productId, country = "", email = "", fetchImpl }) {
  const body = {
    product_cart: [{ product_id: productId, quantity: 1 }],
    adaptive_currency_fees_inclusive: dodoAdaptiveCurrencyFeesInclusive(env),
    customer: email ? { email } : undefined,
    ...(country ? { billing_address: { country } } : {})
  };
  const { response, payload } = await fetchDodoJson(
    `${dodoBaseUrl(env)}/checkouts/preview`,
    {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${dodoApiKey(env)}`
      },
      body: JSON.stringify(body)
    },
    fetchImpl
  );
  if (!response.ok) {
    throw dodoProviderError(
      response,
      payload,
      "Dodo Payments did not return a price. Try again in a minute.",
      "DODO_PRICING_PREVIEW_ERROR"
    );
  }
  return parseDodoPricingPreview(payload);
}

/** @param {Request} request @param {Env} env @param {{ ownerEmail?: string } | null} [access] */
export async function previewDodoFixPackPricing(request, env, access) {
  const product = fixPackProductFor(request, env);
  const country = dodoCountryFromRequest(request);
  const pricing = await dodoCheckoutPreview(env, {
    productId: product.productId,
    country,
    email: access?.ownerEmail || ""
  });
  if (!pricing.displayPrice) {
    throw Object.assign(new Error("Dodo did not return a displayable price."), {
      code: "DODO_PRICING_FORMAT_ERROR"
    });
  }
  return {
    ...pricing,
    status: "available",
    source: "dodo",
    country: country || "",
    priceTier: product.tier,
    feesInclusive: dodoAdaptiveCurrencyFeesInclusive(env)
  };
}

/** @param {Partial<Env>} env @param {{ fetchImpl?: typeof fetch }} [options] */
export async function usFixPackCheckoutTotal(env, { fetchImpl } = {}) {
  const productId = dodoFixPackProductId(env);
  if (!productId || !dodoApiKey(env)) return null;
  const pricing = await dodoCheckoutPreview(env, { productId, country: "US", fetchImpl });
  return pricing.currency && Number.isSafeInteger(pricing.amountMinor) ? pricing : null;
}

/** @param {Request} request @param {Env} env @param {CheckoutInput} input */
export async function createDodoCheckout(
  request,
  env,
  { productId, tier = "", returnPath, returnParams, email, metadata, discountCodes = [], subscriptionData = null }
) {
  const returnUrl = new URL(request.url);
  returnUrl.pathname = returnPath;
  returnUrl.search = "";
  for (const [key, value] of Object.entries(returnParams)) returnUrl.searchParams.set(key, value);

  /** @type {Record<string, unknown>} */
  const body = withCheckoutCountry(
    {
      product_cart: [{ product_id: productId, quantity: 1 }],
      return_url: returnUrl.toString(),
      adaptive_currency_fees_inclusive: dodoAdaptiveCurrencyFeesInclusive(env),
      feature_flags: { allow_discount_code: discountCodesOn(env) },
      customer: { email },
      metadata,
      ...(subscriptionData ? { subscription_data: subscriptionData } : {})
    },
    request,
    { tier }
  );
  /** @param {Record<string, unknown>} checkoutBody */
  const postCheckout = (checkoutBody) =>
    fetchDodoJson(`${dodoBaseUrl(env)}/checkouts`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${dodoApiKey(env)}`
      },
      body: JSON.stringify(checkoutBody)
    });

  let { response, payload } = await postCheckout(
    discountCodes.length ? { ...body, discount_codes: discountCodes } : body
  );
  if (!response.ok && discountCodes.length) ({ response, payload } = await postCheckout(body));
  if (!response.ok) {
    return Promise.reject(
      dodoProviderError(
        response,
        payload,
        payload?.code === "MERCHANT_NOT_LIVE"
          ? "Dodo live payments are not enabled for this merchant yet."
          : "Checkout could not be started. Try again in a minute."
      )
    );
  }

  const rawCheckoutUrl = payload.checkout_url || payload.payment_link || "";
  const checkoutUrl = safeDodoCheckoutUrl(rawCheckoutUrl, env);
  if (!checkoutUrl) {
    throw Object.assign(
      new Error(rawCheckoutUrl ? "Dodo returned an invalid checkout URL." : "Dodo did not return a checkout URL."),
      { code: "DODO_CHECKOUT_URL_INVALID" }
    );
  }
  return {
    checkoutUrl,
    checkoutSessionId: payload.session_id || payload.checkout_session_id || payload.id || "",
    productId
  };
}

/** @param {Request} request @param {Env} env @param {CheckoutReport} reportRow @param {{ id: string, is_test?: number | boolean | null }} fixRequest @param {{ ownerEmail: string }} access @param {CheckoutRepair | null} [selectedRepair] */
export async function createDodoFixPackCheckout(request, env, reportRow, fixRequest, access, selectedRepair = null) {
  const product = fixPackProductFor(request, env);
  return createDodoCheckout(request, env, {
    productId: product.productId,
    tier: product.tier,
    discountCodes: fixRequest.is_test ? [] : await checkoutDiscountCodes(env, access.ownerEmail, product.productId),
    returnPath: `/beta/reports/${reportRow.id}`,
    returnParams: { checkout: "return", fixRequestId: fixRequest.id },
    email: access.ownerEmail,
    metadata: {
      product_key: FIX_PACK_OFFER.productKey,
      fix_request_id: fixRequest.id,
      report_id: reportRow.id,
      target_host: reportRow.target_host || new URL(reportRow.url).hostname.toLowerCase(),
      test_mode: fixRequest.is_test ? "1" : "0",
      repair_issue_id: selectedRepair?.issueId || "",
      repair_queue_item_id: selectedRepair?.queueItemId || "",
      repair_title: cleanText(selectedRepair?.title || "", 120),
      repair_status: selectedRepair?.status || ""
    }
  });
}

/** @param {Request} request @param {Env} env @param {CheckoutReport} reportRow @param {{ id: string }} fixRequest @param {{ ownerEmail: string }} access @param {{ approved?: number, executable?: number }} [sprintTarget] */
export function createDodoRepairSprintCheckout(request, env, reportRow, fixRequest, access, sprintTarget = {}) {
  return createDodoCheckout(request, env, {
    productId: dodoRepairSprintProductId(env),
    returnPath: `/beta/reports/${reportRow.id}`,
    returnParams: { checkout: "repair-sprint-return", fixRequestId: fixRequest.id },
    email: access.ownerEmail,
    metadata: {
      product_key: REPAIR_SPRINT_OFFER.productKey,
      offer_key: OFFER_KEYS.REPAIR_SPRINT,
      fix_request_id: fixRequest.id,
      report_id: reportRow.id,
      owner_email: access.ownerEmail,
      target_host: reportRow.target_host || safeHostname(reportRow.url),
      approved_proposal_count: String(sprintTarget.approved || 0),
      executable_proposal_count: String(sprintTarget.executable || 0)
    }
  });
}

/** @param {Env} env @param {string} ownerEmail @param {string} productId @returns {Promise<string[]>} */
async function monitoringDiscountCodes(env, ownerEmail, productId) {
  const nonprofit = await nonprofitCheckoutCodes(env, ownerEmail);
  return nonprofit.length ? nonprofit : checkoutDiscountCodes(env, ownerEmail, productId);
}

/** @param {Request} request @param {Env} env @param {{ ownerEmail: string }} access @param {{ targetHost?: string, siteClaimId?: string, auditScheduleId?: string }} context @param {string} [interval] @param {number} [trialDays] */
export async function createDodoMonitoringCheckout(request, env, access, context, interval = "month", trialDays = 0) {
  const { productId, tier } = planProductFor(request, env, MONITORING_PLAN, interval);
  return createDodoCheckout(request, env, {
    productId,
    tier,
    subscriptionData: { trial_period_days: trialDays },
    discountCodes: await monitoringDiscountCodes(env, access.ownerEmail, productId),
    returnPath: "/beta/billing",
    returnParams: { checkout: "monitoring-return", host: context.targetHost || "" },
    email: access.ownerEmail,
    metadata: {
      product_key: MONITORING_OFFER.productKey,
      offer_key: OFFER_KEYS.MONITORING,
      owner_email: access.ownerEmail,
      target_host: context.targetHost || "",
      site_claim_id: context.siteClaimId || "",
      audit_schedule_id: context.auditScheduleId || "",
      trial_days: String(trialDays)
    }
  });
}
