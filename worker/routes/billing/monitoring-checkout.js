import { proTrialDays, proTrialEligible } from "../../lib/pro-trial.js";
import {
  dodoMonitoringCheckoutConfigStatus,
  dodoMonitoringAnnualProductId,
  hasDodoMonitoringCheckoutConfig
} from "../../../shared/dodo.js";
import { betaAccessResponse, betaAccessStatus } from "../../lib/auth.js";
import { json, jsonNoStore } from "../../lib/http.js";
import { monitoringAccessForOwner } from "../../lib/offers.js";
import { shopifyBilledConnection } from "../../lib/shopify-billing.js";
import { isoSecondsFromNow } from "../../lib/text.js";
import { body, parseJsonBody, text, z } from "../../lib/validation.js";
import { dodoConfigMissing } from "./dodo-client.js";
import { MONITORING_OFFER, MONITORING_PLAN, annualUnavailableResponse, CHECKOUT_URL_TTL_HOURS } from "./catalog.js";
import { createDodoMonitoringCheckout } from "./dodo-checkout.js";
import { monitoringEntitlementSchemaStatus } from "./plan-entitlements.js";
import { shopifyNonprofitDiscount, createShopifyPlanCharge } from "./shopify-charges.js";
import {
  monitoringCheckoutContext,
  monitoringCheckoutTargetResponse,
  monitoringCheckoutErrorResponse
} from "./account-billing.js";
import { CHECKOUT_LOCK_SECONDS, checkoutQuotaResponse } from "./checkout-common.js";

/** @typedef {{ checkout_url: string | null, checkout_created_at: string | null, billing_interval: string | null, target_host?: string | null }} CheckoutSessionRow A plan_checkout_sessions or monitoring_checkout_sessions row */

const MonitoringCheckoutBody = body({
  targetHost: text(500),
  host: text(500),
  targetUrl: z.string().nullish(),
  url: z.string().nullish(),
  interval: z.enum(["month", "year"]).nullish()
});

/** @param {Request} request @param {Env} env */
export async function requestMonitoringCheckout(request, env) {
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
  /** @param {string} checkoutUrl */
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
      code: /** @type {{ code?: string } | undefined} */ (error)?.code || "DODO_MONITORING_CHECKOUT_ERROR",
      error: /** @type {Error | undefined} */ (error)?.message || "Dodo monitoring checkout could not be created.",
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

/** @param {CheckoutSessionRow | null} row @param {string} targetHost @param {string} [interval] */
function freshMonitoringCheckoutUrl(row, targetHost, interval = "month") {
  if (!row?.checkout_url || row.target_host !== targetHost || !row.checkout_created_at) return "";
  if ((row.billing_interval || "month") !== interval) return "";
  return row.checkout_created_at > isoSecondsFromNow(-CHECKOUT_URL_TTL_HOURS * 60 * 60) ? row.checkout_url : "";
}

/** @param {Env} env @param {string} ownerEmail @returns {Promise<CheckoutSessionRow | null>} */
async function monitoringCheckoutRow(env, ownerEmail) {
  return env.WAITLIST_DB.prepare("SELECT * FROM monitoring_checkout_sessions WHERE owner_email = ? LIMIT 1")
    .bind(ownerEmail)
    .first();
}

/** @param {Env} env @param {string} ownerEmail */
async function releaseMonitoringCheckoutLock(env, ownerEmail) {
  await env.WAITLIST_DB.prepare("UPDATE monitoring_checkout_sessions SET lock_until = NULL WHERE owner_email = ?")
    .bind(ownerEmail)
    .run();
}

/** @param {Env} env @param {string} ownerEmail @param {string} targetHost @param {string} [interval] */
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
