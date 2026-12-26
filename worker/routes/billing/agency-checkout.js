import { discountCodesOn } from "../../../shared/pricing-flags.js";
import { changeDodoPlan, matchingProductId, moneyLabel, previewDodoPlanChange } from "../../lib/retention.js";
import { proTrialEndsAt, trialDaysLeft } from "../../lib/pro-trial.js";
import {
  dodoAdaptiveCurrencyFeesInclusive,
  dodoApiKey,
  dodoBaseUrl,
  dodoAgencyCheckoutConfigStatus
} from "../../../shared/dodo.js";
import { betaAccessResponse, betaAccessStatus } from "../../lib/auth.js";
import { json, jsonNoStore } from "../../lib/http.js";
import { SHOPIFY_BILLING_PROVIDER, shopifyBilledConnection } from "../../lib/shopify-billing.js";
import { OFFER_KEYS } from "../../../shared/offers.js";
import { isoSecondsFromNow } from "../../lib/text.js";
import { body, parseJsonBody, z } from "../../lib/validation.js";
import { fetchDodoJson, dodoProviderError, safeDodoCheckoutUrl, dodoConfigMissing } from "./dodo-client.js";
import {
  AGENCY_OFFER,
  SUBSCRIPTION_PLANS,
  planProductFor,
  withCheckoutCountry,
  annualUnavailableResponse,
  CHECKOUT_URL_TTL_HOURS
} from "./catalog.js";
import {
  monitoringEntitlementSchemaStatus,
  findPlanEntitlement,
  logOfferEntitlementEvent
} from "./plan-entitlements.js";
import { createShopifyPlanCharge } from "./shopify-charges.js";
import { CHECKOUT_LOCK_SECONDS, checkoutQuotaResponse } from "./checkout-common.js";

/** @typedef {{ checkout_url: string | null, checkout_created_at: string | null, billing_interval: string | null, target_host?: string | null }} CheckoutSessionRow A plan_checkout_sessions or monitoring_checkout_sessions row */

const PlanCheckoutBody = body({
  interval: z.enum(["month", "year"]).nullish(),
  confirm: z.boolean().nullish()
});

/** @param {Request} request @param {Env} env */
export async function requestAgencyCheckout(request, env) {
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
  /** @param {string} checkoutUrl */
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
        error: /** @type {Error | undefined} */ (error)?.message || "Dodo checkout could not be created.",
        code: /** @type {{ code?: string } | undefined} */ (error)?.code || "DODO_PLAN_CHECKOUT_ERROR",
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

/** @param {Env} env @param {string} ownerEmail @param {"month" | "year"} interval @param {boolean} confirm */
async function upgradeProToAgency(env, ownerEmail, interval, confirm) {
  /** @type {{ id: string, subscription_id: string, product_id: string | null, trial_ends_at: string | null } | null} */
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
    console.error("Dodo Pro to Agency plan change failed", /** @type {Error | undefined} */ (error)?.message);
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

/** @param {Env} env @param {string} subscriptionId @param {Parameters<typeof previewDodoPlanChange>[2]} change @param {string} trialEndsAt */
async function previewAgencyUpgrade(env, subscriptionId, change, trialEndsAt) {
  let preview;
  try {
    preview = await previewDodoPlanChange(env, subscriptionId, change);
  } catch (error) {
    console.error("Dodo Pro to Agency preview failed", /** @type {Error | undefined} */ (error)?.message);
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

/** @param {Env} env @param {string} ownerEmail @param {string} offerKey @param {string} [interval] */
async function claimPlanCheckout(env, ownerEmail, offerKey, interval = "month") {
  /** @type {CheckoutSessionRow | null} */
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

/** @param {Request} request @param {Env} env @param {{ ownerEmail: string }} access @param {typeof import("./catalog.js").MONITORING_PLAN} plan @param {string} [interval] */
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
