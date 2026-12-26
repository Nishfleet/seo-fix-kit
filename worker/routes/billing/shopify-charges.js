import {
  AGENCY_OFFER,
  FIX_PACK_DUE_DAYS,
  FIX_PACK_NEXT_UPDATE_DAYS,
  MONITORING_PLAN,
  PAID_LIKE_FIX_REQUEST_STATUSES,
  REBUY_BLOCKED_FIX_REQUEST_STATUSES,
  SUBSCRIPTION_PLANS
} from "./catalog.js";
import { OFFER_KEYS } from "../../../shared/offers.js";
import { PLAN_STATUSES } from "../../../shared/billing-states.js";
import {
  SHOPIFY_BILLING_PROVIDER,
  createShopifyOneTimeCharge,
  createShopifySubscription,
  shopifyBilledConnection,
  shopifyCharge
} from "../../lib/shopify-billing.js";
import { checkoutRepairSprintFulfillmentState, fixRequestById } from "./payment-identity.js";
import { checkoutRepairSprintTargetFromJson, seedRepairProposalsForPaidFixRequest } from "./fix-requests.js";
import { cleanText, isoDaysFromNow } from "../../lib/text.js";
import { configuredAddons } from "../../../shared/pricing-flags.js";
import { dodoApiKey, dodoBaseUrl, dodoRepairSprintProductId } from "../../../shared/dodo.js";
import { dodoListedProductPrice, listedPlanPrice } from "../../lib/plan-pricing.js";
import { fetchDodoJson } from "./dodo-client.js";
import { grantAddonPurchase, shopifyAddonChargeName } from "../../lib/addons.js";
import { logFixRequestEvent, notifyAdminBillingAlert, notifyPaymentSucceeded } from "./fix-request-notifications.js";
import {
  logOfferEntitlementEvent,
  revokePlanEntitlement,
  startMonitoringAfterPurchase,
  upsertPlanEntitlement
} from "./plan-entitlements.js";
import { moveTrialToSubscription, startProTrial } from "../../lib/pro-trial.js";
import { nonprofitCheckoutCodes } from "../../lib/discount-requests.js";
import { normalizeShopDomain } from "../../../shared/fix-apply/shopify.js";
import { preserveFixRequestReports } from "../../lib/report-data.js";
import { recordFixRequestPayment } from "./payment-records.js";
import { secureHeaders } from "../../lib/http.js";
import { signState, verifyState } from "../../lib/secret-box.js";

/** @typedef {import("./catalog.js").FixRequestRecord} FixRequestRecord */
/** @typedef {import("../../lib/shopify-billing.js").ShopifyConnection} ShopifyConnection */
/** @typedef {NonNullable<Awaited<ReturnType<typeof shopifyCharge>>>} ShopifyChargeFacts A charge as shopifyCharge reads it */
/** @typedef {typeof MONITORING_PLAN} SubscriptionPlan */
/** @typedef {{ id: string, owner_email: string, offer_key: string, status: string, revoked_at: string | null }} ShopifyPlanRow The offer_entitlements columns a Shopify plan change reads */
/** @typedef {{ o: string, k: string, fr?: string, a?: string, m?: number }} ShopifyReturnState What the signed return link carries: owner, offer key, fix request, add-on and its minor amount */

const SHOPIFY_RETURN_TTL_SECONDS = 7 * 24 * 60 * 60;

/** @param {Env} env @param {string} key */
export async function shopifyPlanPrice(env, key) {
  const price = await listedPlanPrice(env, key);
  if (!price?.amountMinor || price.currency !== "USD") {
    throw Object.assign(new Error("This plan's price could not be loaded. Try again in a minute."), {
      code: "SHOPIFY_PRICE_UNAVAILABLE"
    });
  }
  return price;
}

/** @param {Request} request @param {Env} env @param {ShopifyReturnState} payload */
export async function shopifyReturnUrl(request, env, payload) {
  const url = new URL("/api/shopify/billing/return", request.url);
  url.searchParams.set("state", await signState(env, { p: "shopify-charge", ...payload }, SHOPIFY_RETURN_TTL_SECONDS));
  return url.toString();
}

/** @param {Env} env @param {string} ownerEmail */
export async function shopifyNonprofitDiscount(env, ownerEmail) {
  const [code] = await nonprofitCheckoutCodes(env, ownerEmail);
  if (!code) return null;
  try {
    const { response, payload } = await fetchDodoJson(
      `${dodoBaseUrl(env)}/discounts/code/${encodeURIComponent(code)}`,
      { headers: { authorization: `Bearer ${dodoApiKey(env)}` } }
    );
    const percent = Number(payload?.amount) / 10_000;
    if (!response.ok || payload?.type !== "percentage" || !(percent > 0 && percent <= 1)) return null;
    const cycles = Number(payload.subscription_cycles);
    return { percentage: percent, intervals: Number.isInteger(cycles) && cycles > 0 ? cycles : 0 };
  } catch (error) {
    console.error("Nonprofit discount lookup failed", /** @type {Error | undefined} */ (error)?.message);
    return null;
  }
}

/** @param {Request} request @param {Env} env @param {ShopifyConnection} connection @param {{ ownerEmail: string }} access @param {SubscriptionPlan} plan @param {number} [trialDays]
 * @param {{ discount?: import("../../lib/shopify-billing.js").ShopifyDiscount | null }} [options] */
export async function createShopifyPlanCharge(
  request,
  env,
  connection,
  access,
  plan,
  trialDays = 0,
  { discount = null } = {}
) {
  return createShopifySubscription(connection, {
    discount,
    name: `SEO Fix Kit ${plan.offerKey === OFFER_KEYS.AGENCY_WORKSPACE ? "Agency Workspace" : "Pro"}`,
    trialDays,
    price: await shopifyPlanPrice(env, plan.offerKey),
    returnUrl: await shopifyReturnUrl(request, env, { o: access.ownerEmail, k: plan.offerKey })
  });
}

/** @type {Record<string, SubscriptionPlan | undefined>} */
const SHOPIFY_PLANS = {
  [OFFER_KEYS.MONITORING]: MONITORING_PLAN,
  [OFFER_KEYS.AGENCY_WORKSPACE]: SUBSCRIPTION_PLANS[AGENCY_OFFER.productKey]
};

const SHOPIFY_TEST_PLAN_DAYS = 7;

/** @param {string} chargeId @param {boolean} [test] */
const shopifyBilling = (chargeId, test = false) => ({
  source: test ? "shopify_billing_test" : "shopify_billing",
  provider: SHOPIFY_BILLING_PROVIDER,
  productId: chargeId
});

/** @param {string} location */
function redirectPage(location) {
  const headers = secureHeaders({ "content-type": "text/html; charset=utf-8", "cache-control": "no-store" });
  headers.set("referrer-policy", "no-referrer");
  const safe = location.replace(/[^A-Za-z0-9/?=&%._-]/g, "");
  return new Response(
    `<!doctype html><meta charset="utf-8"><meta http-equiv="refresh" content="0; url=${safe}"><title>Back to SEO Fix Kit</title><p><a href="${safe}">Back to SEO Fix Kit</a></p>`,
    { headers }
  );
}

/** @param {Env} env @param {FixRequestRecord} fixRequest @param {ShopifyChargeFacts} charge @param {string} ownerEmail @param {string} now @param {string} [offerKey] */
async function fulfillShopifyFixPack(env, fixRequest, charge, ownerEmail, now, offerKey = OFFER_KEYS.FIX_PACK) {
  if (fixRequest.paid_at) return false;
  const payment = {
    paymentId: charge.id,
    checkoutSessionId: charge.id,
    amount: charge.amountMinor,
    currency: charge.currency,
    customerEmail: ownerEmail
  };
  const saved = await env.WAITLIST_DB.prepare(
    `UPDATE fix_requests
     SET status = CASE WHEN status IN (${SHOPIFY_KEEP_STATUS_SQL}) THEN status ELSE 'paid' END,
         payment_id = ?, payment_amount = ?, payment_currency = ?, payment_customer_email = ?,
         is_test = CASE WHEN ? = 1 THEN 1 ELSE is_test END,
         paid_at = COALESCE(paid_at, ?), due_at = COALESCE(due_at, ?), next_update_at = COALESCE(next_update_at, ?),
         updated_at = ?
     WHERE id = ? AND paid_at IS NULL`
  )
    .bind(
      charge.id,
      charge.amountMinor,
      charge.currency,
      ownerEmail,
      charge.test ? 1 : 0,
      now,
      isoDaysFromNow(FIX_PACK_DUE_DAYS),
      isoDaysFromNow(FIX_PACK_NEXT_UPDATE_DAYS),
      now,
      fixRequest.id
    )
    .run();
  if (!Number(saved?.meta?.changes || 0)) return false;
  await recordFixRequestPayment(env, { fixRequestId: fixRequest.id, payment, role: "primary", webhookId: "", now });
  await logFixRequestEvent(env, {
    fixRequestId: fixRequest.id,
    event: "payment_succeeded",
    actorType: "shopify",
    fromStatus: fixRequest.status || "new",
    toStatus: "paid",
    reason: charge.id,
    detail: { amount: charge.amountMinor, currency: charge.currency, test: charge.test }
  });
  const updated = (await fixRequestById(env, fixRequest.id)) || { ...fixRequest, status: "paid" };
  await seedRepairProposalsForPaidFixRequest(env, updated, now);
  await preserveFixRequestReports(env, updated);
  await notifyPaymentSucceeded(env, updated, payment, { offerKey });
  return true;
}

const SHOPIFY_KEEP_STATUS_SQL = [...PAID_LIKE_FIX_REQUEST_STATUSES, ...REBUY_BLOCKED_FIX_REQUEST_STATUSES]
  .filter((status) => status !== "paid")
  .map((status) => `'${status}'`)
  .join(", ");

const SHOPIFY_ONE_TIME_PREFIX = "gid://shopify/AppPurchaseOneTime/";

const SHOPIFY_UNPAID_CHARGE_DAYS = 3;

const SHOPIFY_UNPAID_CHARGE_BATCH = 25;

/** @param {Env} env
 * @param {ShopifyConnection} connection
 * @param {FixRequestRecord} fixRequest
 * @param {{ now: string, source: string }} options
 * @returns {Promise<"not_active" | "held" | "paid" | "already_paid">}
 */
async function settleShopifyOrderCharge(env, connection, fixRequest, { now, source }) {
  const sprint = fixRequest.product_id !== SHOPIFY_BILLING_PROVIDER;
  const charge = await shopifyCharge(connection, /** @type {string} */ (fixRequest.checkout_session_id)).catch(
    () => null
  );
  if (charge?.status !== "ACTIVE") return "not_active";
  if (sprint) {
    const target = checkoutRepairSprintTargetFromJson(fixRequest.checkout_repair_json || "");
    const approved = target ? await checkoutRepairSprintFulfillmentState(env, fixRequest, target) : null;
    if (fixRequest.product_id !== dodoRepairSprintProductId(env) || !approved?.ok) {
      const reason = approved?.reason || "repair_sprint_checkout_target_missing";
      if (!(await billingAlertAlreadySent(env, fixRequest.id, reason))) {
        await notifyAdminBillingAlert(env, {
          reason,
          fixRequest,
          ownerEmail: fixRequest.owner_email,
          detail: { provider: SHOPIFY_BILLING_PROVIDER, chargeId: charge.id, source },
          eventType: "shopify.repair_sprint",
          webhookId: ""
        });
      }
      return "held";
    }
  }
  const paid = await fulfillShopifyFixPack(
    env,
    fixRequest,
    charge,
    fixRequest.owner_email,
    now,
    sprint ? OFFER_KEYS.REPAIR_SPRINT : OFFER_KEYS.FIX_PACK
  );
  return paid ? "paid" : "already_paid";
}

/** @param {Env} env
 * @param {string} fixRequestId
 * @param {string} reason
 */
async function billingAlertAlreadySent(env, fixRequestId, reason) {
  /** @type {Record<string, unknown> | null} */
  const row = await env.WAITLIST_DB.prepare(
    `SELECT 1 FROM fix_request_notifications WHERE fix_request_id = ? AND event = ? AND recipient_type = 'admin' LIMIT 1`
  )
    .bind(fixRequestId, `billing_alert_${cleanText(reason, 60)}`)
    .first();
  return Boolean(row);
}

/** @param {Env} env
 * @param {string} shop
 * @param {string} ownerEmail
 */
async function shopifyConnectionForShop(env, shop, ownerEmail) {
  const connection = await shopifyBilledConnection(env, ownerEmail).catch(() => null);
  return connection && normalizeShopDomain(String(connection.meta?.shop || "")) === shop ? connection : null;
}

/** @param {Env} env
 * @param {string} shop
 * @param {Record<string, any>} payload the Shopify webhook body (vendor JSON)
 */
export async function shopifyOneTimePurchaseUpdated(env, shop, payload = {}) {
  const purchase = payload.app_purchase_one_time || {};
  const gid = shopifyOneTimeChargeGid(String(purchase.admin_graphql_api_id || ""));
  if (!gid || String(purchase.status || "").toUpperCase() !== "ACTIVE") return { ignored: true };
  const now = new Date().toISOString();
  /** @type {FixRequestRecord | null} */
  const fixRequest = await env.WAITLIST_DB.prepare(`SELECT * FROM fix_requests WHERE checkout_session_id = ? LIMIT 1`)
    .bind(gid)
    .first();
  if (fixRequest) {
    const connection = await shopifyConnectionForShop(env, shop, String(fixRequest.owner_email || ""));
    if (!connection) return { ignored: true };
    return { outcome: await settleShopifyOrderCharge(env, connection, fixRequest, { now, source: "webhook" }) };
  }
  /** @type {D1Result<{ owner_email: string | null }>} */
  const owners = await env.WAITLIST_DB.prepare(
    `SELECT DISTINCT owner_email FROM fix_connections WHERE provider = 'shopify' AND json_extract(meta_json, '$.shop') = ?`
  )
    .bind(shop)
    .all();
  /** @type {{ ownerEmail: string, connection: ShopifyConnection }[]} */
  const billed = [];
  for (const row of owners.results || []) {
    const connection = await shopifyConnectionForShop(env, shop, String(row.owner_email || ""));
    if (connection) billed.push({ ownerEmail: String(row.owner_email), connection });
  }
  const charge = billed.length ? await shopifyCharge(billed[0].connection, gid).catch(() => null) : null;
  if (charge?.status !== "ACTIVE") return { ignored: true };
  const addon = configuredAddons(env).find((item) => shopifyAddonChargeName(item) === charge.name);
  if (addon && billed.length === 1 && charge.currency === "USD" && Number(charge.amountMinor) > 0) {
    const result = await grantAddonPurchase(env, {
      ownerEmail: billed[0].ownerEmail,
      addon,
      payment: { paymentId: charge.id, amount: Number(charge.amountMinor), currency: charge.currency },
      now: new Date(now)
    });
    return { outcome: result.granted ? "paid" : "already_paid" };
  }
  await notifyAdminBillingAlert(env, {
    reason: "shopify_charge_unmatched",
    ownerEmail: billed.length === 1 ? billed[0].ownerEmail : "",
    detail: { provider: SHOPIFY_BILLING_PROVIDER, chargeId: charge.id, shop, owners: billed.length },
    eventType: "shopify.app_purchases_one_time",
    webhookId: ""
  });
  return { outcome: "held" };
}

/** @param {Env} env
 * @param {Date} [at]
 */
export async function settleUnpaidShopifyCharges(env, at = new Date()) {
  const since = new Date(at.getTime() - SHOPIFY_UNPAID_CHARGE_DAYS * 86_400_000).toISOString();
  /** @type {D1Result<FixRequestRecord>} */
  const rows = await env.WAITLIST_DB.prepare(
    `SELECT * FROM fix_requests WHERE status = 'checkout_created' AND paid_at IS NULL AND checkout_session_id LIKE ?
      AND checkout_created_at > ? ORDER BY checkout_created_at LIMIT ?`
  )
    .bind(`${SHOPIFY_ONE_TIME_PREFIX}%`, since, SHOPIFY_UNPAID_CHARGE_BATCH)
    .all();
  const counts = { checked: 0, paid: 0, held: 0 };
  for (const fixRequest of rows.results || []) {
    const connection = await shopifyBilledConnection(env, String(fixRequest.owner_email || "")).catch(() => null);
    if (!connection) continue;
    counts.checked += 1;
    const outcome = await settleShopifyOrderCharge(env, connection, fixRequest, {
      now: at.toISOString(),
      source: "reconcile"
    });
    if (outcome === "paid") counts.paid += 1;
    if (outcome === "held") counts.held += 1;
  }
  return counts;
}

/** @param {string} chargeId */
function shopifyOneTimeChargeGid(chargeId) {
  const id = String(chargeId || "").trim();
  if (/^gid:\/\/shopify\/AppPurchaseOneTime\/\d+$/.test(id)) return id;
  return /^\d{1,20}$/.test(id) ? `gid://shopify/AppPurchaseOneTime/${id}` : "";
}

/** @param {Env} env
 * @param {ShopifyConnection} connection
 * @param {{ ownerEmail: string, state: Record<string, unknown>, chargeId: string, now?: Date }} input
 */
async function finishShopifyAddon(env, connection, { ownerEmail, state, chargeId, now = new Date() }) {
  const addon = configuredAddons(env).find((item) => item.key === state.a);
  const gid = shopifyOneTimeChargeGid(chargeId);
  if (!addon || !gid) return { granted: false, duplicate: false };
  const charge = await shopifyCharge(connection, gid).catch(() => null);
  if (
    charge?.status !== "ACTIVE" ||
    charge.name !== shopifyAddonChargeName(addon) ||
    charge.amountMinor !== Number(state.m) ||
    charge.currency !== "USD"
  ) {
    return { granted: false, duplicate: false };
  }
  return grantAddonPurchase(env, {
    ownerEmail,
    addon,
    payment: { paymentId: charge.id, amount: charge.amountMinor, currency: charge.currency },
    now
  });
}

/** @param {Request} request @param {Env} env */
export async function finishShopifyCharge(request, env) {
  const state = await verifyState(env, new URL(request.url).searchParams.get("state") || "");
  if (!state || state.p !== "shopify-charge") return redirectPage("/beta/billing?checkout=expired");
  const ownerEmail = String(state.o || "");
  const connection = await shopifyBilledConnection(env, ownerEmail).catch(() => null);
  if (!connection) return redirectPage("/beta/billing?checkout=expired");
  const now = new Date().toISOString();

  if (state.k === "addon") {
    const chargeId = new URL(request.url).searchParams.get("charge_id") || "";
    const result = await finishShopifyAddon(env, connection, { ownerEmail, state, chargeId });
    return redirectPage(`/beta/billing?checkout=${result.granted || result.duplicate ? "addon-return" : "cancelled"}`);
  }

  if (state.k === OFFER_KEYS.FIX_PACK || state.k === OFFER_KEYS.REPAIR_SPRINT) {
    const sprint = state.k === OFFER_KEYS.REPAIR_SPRINT;
    const fixRequest = await fixRequestById(env, String(state.fr || ""));
    if (!fixRequest || fixRequest.owner_email !== ownerEmail || !fixRequest.checkout_session_id) {
      return redirectPage("/beta/billing?checkout=expired");
    }
    const back = `/beta/reports/${encodeURIComponent(fixRequest.report_id)}`;
    const outcome = await settleShopifyOrderCharge(env, connection, fixRequest, { now, source: "return" });
    if (outcome === "not_active") return redirectPage(`${back}?checkout=cancelled`);
    return redirectPage(`${back}?checkout=${sprint ? "repair-sprint-return" : "return"}`);
  }

  const plan = SHOPIFY_PLANS[state.k];
  if (!plan) return redirectPage("/beta/billing?checkout=expired");
  const table = plan === MONITORING_PLAN ? "monitoring_checkout_sessions" : "plan_checkout_sessions";
  /** @type {{ checkout_session_id: string | null } | null} */
  const session = await env.WAITLIST_DB.prepare(
    `SELECT checkout_session_id FROM ${table} WHERE owner_email = ?${table === "plan_checkout_sessions" ? " AND offer_key = ?" : ""} LIMIT 1`
  )
    .bind(...(table === "plan_checkout_sessions" ? [ownerEmail, plan.offerKey] : [ownerEmail]))
    .first();
  const charge = session?.checkout_session_id
    ? await shopifyCharge(connection, session.checkout_session_id).catch(() => null)
    : null;
  if (charge?.status !== "ACTIVE") return redirectPage(`/beta/billing?checkout=cancelled`);
  const result = await upsertPlanEntitlement(
    env,
    {
      subscriptionId: charge.id,
      currentPeriodStart: charge.currentPeriodStart,
      currentPeriodEnd: charge.test ? isoDaysFromNow(SHOPIFY_TEST_PLAN_DAYS) : charge.currentPeriodEnd
    },
    ownerEmail,
    now,
    plan,
    shopifyBilling(charge.id, Boolean(charge.test))
  );
  await logOfferEntitlementEvent(env, {
    offerKey: plan.offerKey,
    ownerEmail,
    entitlementId: result.entitlementId || "",
    event: result.ignored ? "subscription_ignored" : "subscription_active",
    fromStatus: result.fromStatus || "",
    toStatus: result.toStatus || "active",
    detail: { provider: SHOPIFY_BILLING_PROVIDER, subscriptionId: charge.id, test: charge.test }
  });
  if (!result.ignored && charge.trialDays && plan !== MONITORING_PLAN) {
    await moveTrialToSubscription(env, {
      ownerEmail,
      subscriptionId: charge.id,
      entitlementId: result.entitlementId || "",
      now
    });
  }
  if (!result.ignored && charge.trialDays && plan === MONITORING_PLAN) {
    await startProTrial(env, {
      ownerEmail,
      subscription: {
        subscriptionId: charge.id,
        trialPeriodDays: charge.trialDays,
        nextBillingDate: charge.trialEndsAt
      },
      entitlementId: result.entitlementId,
      now
    });
  }
  if (!result.ignored && plan === MONITORING_PLAN) await nonprofitCheckoutCodes(env, ownerEmail, new Date(now));
  if (!result.ignored) await startMonitoringAfterPurchase(env, ownerEmail, now);
  return redirectPage(`/beta/billing?checkout=${plan.offerKey}-return`);
}

const SHOPIFY_ENDED = new Set(["CANCELLED", "DECLINED", "EXPIRED", "FROZEN"]);

const SHOPIFY_FROZEN_STATUSES = ["on_hold", "frozen"];

/** @param {Env} env @param {string} shop */
export async function endShopifyPlansForShop(env, shop) {
  /** @type {D1Result<{ subscription_id: string | null }>} */
  const rows = await env.WAITLIST_DB.prepare(
    `SELECT e.subscription_id FROM offer_entitlements e WHERE e.provider = ? AND e.status = 'active' AND e.revoked_at IS
      NULL AND e.owner_email IN (SELECT owner_email FROM fix_connections WHERE provider = 'shopify' AND
      json_extract(meta_json, '$.shop') = ?)`
  )
    .bind(SHOPIFY_BILLING_PROVIDER, shop)
    .all();
  for (const row of rows.results || []) {
    await shopifySubscriptionUpdated(env, shop, {
      app_subscription: { admin_graphql_api_id: row.subscription_id, status: "CANCELLED" }
    });
  }
}

/** @param {Env} env @param {string} shop @param {Record<string, any>} [payload] the Shopify webhook body (vendor JSON) */
export async function shopifySubscriptionUpdated(env, shop, payload = {}) {
  const subscription = payload.app_subscription || {};
  const id = String(subscription.admin_graphql_api_id || "");
  const status = String(subscription.status || "").toUpperCase();
  if (!id || (!SHOPIFY_ENDED.has(status) && status !== "ACTIVE")) return { ignored: true };
  /** @type {ShopifyPlanRow | null} */
  const row = await env.WAITLIST_DB.prepare(
    `SELECT id, owner_email, offer_key, status, revoked_at FROM offer_entitlements WHERE subscription_id = ? AND
      provider = ? ORDER BY updated_at DESC LIMIT 1`
  )
    .bind(id, SHOPIFY_BILLING_PROVIDER)
    .first();
  if (!row) return { ignored: true };
  const owned = await env.WAITLIST_DB.prepare(
    `SELECT 1 FROM fix_connections WHERE owner_email = ? AND provider = 'shopify' AND json_extract(meta_json, '$.shop') =
      ? LIMIT 1`
  )
    .bind(row.owner_email, shop)
    .first();
  if (!owned) return { ignored: true };
  const plan = SHOPIFY_PLANS[row.offer_key];
  if (!plan) return { ignored: true };
  if (status === "ACTIVE") return restoreUnfrozenShopifyPlan(env, row, id);
  const active = await env.WAITLIST_DB.prepare(
    `SELECT 1 FROM offer_entitlements WHERE subscription_id = ? AND provider = ? AND status = 'active' AND revoked_at
      IS NULL LIMIT 1`
  )
    .bind(id, SHOPIFY_BILLING_PROVIDER)
    .first();
  if (!active) return endFrozenShopifyPlan(env, row, id, status);
  const now = new Date().toISOString();
  const result = await revokePlanEntitlement(
    env,
    { subscriptionId: id },
    row.owner_email,
    shopifyPlanStatus(status),
    now,
    plan
  );
  await logOfferEntitlementEvent(env, {
    offerKey: plan.offerKey,
    ownerEmail: row.owner_email,
    entitlementId: result.entitlementId || "",
    event: "subscription_inactive",
    fromStatus: result.fromStatus || "",
    toStatus: result.toStatus || status.toLowerCase(),
    detail: { provider: SHOPIFY_BILLING_PROVIDER, subscriptionId: id, shopifyStatus: status }
  });
  return { revoked: true };
}

/** @param {string} [status] */
function shopifyPlanStatus(status = "") {
  if (status === "FROZEN") return "on_hold";
  const lower = status.toLowerCase();
  return PLAN_STATUSES.includes(lower) ? lower : "inactive";
}

/** @param {Env} env @param {ShopifyPlanRow} row @param {string} subscriptionId @param {string} status */
async function endFrozenShopifyPlan(env, row, subscriptionId, status) {
  if (status === "FROZEN" || !row.revoked_at || !SHOPIFY_FROZEN_STATUSES.includes(row.status)) {
    return { ignored: true, duplicate: true };
  }
  const now = new Date().toISOString();
  const toStatus = shopifyPlanStatus(status);
  const updated = await env.WAITLIST_DB.prepare(
    `UPDATE offer_entitlements SET status = ?, updated_at = ? WHERE id = ? AND status IN ('on_hold', 'frozen')`
  )
    .bind(toStatus, now, row.id)
    .run();
  if (!Number(updated?.meta?.changes || 0)) return { ignored: true, duplicate: true };
  await logOfferEntitlementEvent(env, {
    offerKey: row.offer_key,
    ownerEmail: row.owner_email,
    entitlementId: row.id,
    event: "subscription_inactive",
    fromStatus: row.status,
    toStatus,
    detail: { provider: SHOPIFY_BILLING_PROVIDER, subscriptionId, shopifyStatus: status }
  });
  return { revoked: true };
}

/** @param {Env} env @param {ShopifyPlanRow} row @param {string} subscriptionId */
async function restoreUnfrozenShopifyPlan(env, row, subscriptionId) {
  if (!row.revoked_at || !SHOPIFY_FROZEN_STATUSES.includes(row.status)) return { ignored: true };
  const now = new Date().toISOString();
  const updated = await env.WAITLIST_DB.prepare(
    `UPDATE offer_entitlements SET status = 'active', revoked_at = NULL, updated_at = ? WHERE id = ? AND status IN
      ('on_hold', 'frozen')`
  )
    .bind(now, row.id)
    .run();
  if (!Number(updated?.meta?.changes || 0)) return { ignored: true };
  await logOfferEntitlementEvent(env, {
    offerKey: row.offer_key,
    ownerEmail: row.owner_email,
    entitlementId: row.id,
    event: "subscription_active",
    fromStatus: row.status === "frozen" ? "on_hold" : row.status,
    toStatus: "active",
    detail: { provider: SHOPIFY_BILLING_PROVIDER, subscriptionId, reason: "unfrozen" }
  });
  return { restored: true };
}

/** @param {Request} request @param {Env} env @param {ShopifyConnection} connection @param {{ target_host?: string | null }} reportRow @param {{ id: string }} fixRequest @param {{ ownerEmail: string }} access */
export async function createShopifyRepairSprintCharge(request, env, connection, reportRow, fixRequest, access) {
  const price = await dodoListedProductPrice(env, dodoRepairSprintProductId(env));
  if (!price || price.currency !== "USD") {
    throw Object.assign(new Error("The Repair Sprint price could not be loaded. Try again in a minute."), {
      code: "SHOPIFY_PRICE_UNAVAILABLE"
    });
  }
  return createShopifyOneTimeCharge(connection, {
    name: `SEO Fix Kit Repair Sprint for ${reportRow.target_host || "your store"}`.slice(0, 255),
    price,
    returnUrl: await shopifyReturnUrl(request, env, {
      o: access.ownerEmail,
      k: OFFER_KEYS.REPAIR_SPRINT,
      fr: fixRequest.id
    })
  });
}
