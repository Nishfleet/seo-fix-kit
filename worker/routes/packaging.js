import {
  configuredAddons,
  invoiceBillingEmail,
  nonprofitDiscountCode,
  nonprofitEmailDomain,
  proSeats,
  vatInvoicesOn
} from "../../shared/pricing-flags.js";
import { dodoApiKey, dodoBaseUrl } from "../../shared/dodo.js";
import { adminNotificationEmail, buildOpsAlertEmail } from "../../shared/fulfillment.js";
import { OFFER_KEYS } from "../../shared/offers.js";
import { addonPurchasesForOwner } from "../lib/addons.js";
import {
  adminAccessStatus,
  adminDeniedJson,
  betaAccessResponse,
  betaAccessStatus,
  logAdminAction
} from "../lib/auth.js";
import { nonprofitRequestFor } from "../lib/discount-requests.js";
import { buildDiscountDecision } from "../lib/lifecycle-emails.js";
import { dictionaryFor, localizeEmail, recipientLanguage } from "../lib/email-language.js";
import { SUPPORT_EMAIL, emailSender, sendWorkerEmail } from "../lib/email.js";
import { jsonNoStore } from "../lib/http.js";
import { offerEntitlementsForOwner } from "../lib/offers.js";
import { dataAllowanceForOwner, paidPlanKey } from "../lib/spend-budget.js";
import { body, parseJsonBody, text } from "../lib/validation.js";
import { checkoutQuotaResponse } from "./billing.js";
import { createDodoCheckout } from "./billing/dodo-checkout.js";
import { shopifyReturnUrl } from "./billing/shopify-charges.js";
import { dodoListedProductPrice } from "../lib/plan-pricing.js";
import { createShopifyOneTimeCharge, shopifyBilledConnection } from "../lib/shopify-billing.js";
import { shopifyAddonChargeName } from "../lib/addons.js";
import { rankTrackingOn } from "../lib/rank-tracking.js";

const AddonCheckoutBody = body({ addon: text(40) });
const NonprofitBody = body({ organisation: text(160), note: text(1000) });
const NOTE_MIN_LENGTH = 20;

async function getDataAllowance(request, env) {
  const access = await betaAccessStatus(request, env);
  if (!access.ok) return betaAccessResponse(access);
  return jsonNoStore({ ok: true, allowance: await dataAllowanceForOwner(env, access.ownerEmail, access.accessMode) });
}

async function addonsForOwner(env, ownerEmail) {
  const addons = configuredAddons(env);
  if (!addons.length || !dodoApiKey(env) || !dodoBaseUrl(env)) return [];
  const [plan, entitlements] = await Promise.all([
    paidPlanKey(env, ownerEmail, ""),
    offerEntitlementsForOwner(env, ownerEmail)
  ]);
  const agency = entitlements.some((row) => row.offer_key === OFFER_KEYS.AGENCY_WORKSPACE && row.status === "active");
  return addons.filter((addon) => {
    if (addon.kind === "data_credits") return Boolean(plan);
    if (addon.kind === "rank_daily")
      return rankTrackingOn(env) && (plan === "proof_monitoring" || plan === "agency_workspace");
    return agency;
  });
}

async function getBillingExtras(request, env) {
  const access = await betaAccessStatus(request, env);
  if (!access.ok) return betaAccessResponse(access);
  const [allowance, addons, purchases, nonprofit, shopify] = await Promise.all([
    dataAllowanceForOwner(env, access.ownerEmail, access.accessMode),
    addonsForOwner(env, access.ownerEmail),
    addonPurchasesForOwner(env, access.ownerEmail),
    nonprofitDiscountCode(env) ? nonprofitRequestFor(env, access.ownerEmail) : null,
    shopifyBilledConnection(env, access.ownerEmail).catch(() => null)
  ]);
  return jsonNoStore({
    ok: true,
    allowance,
    addons: addons.map(({ key, kind, name, detail }) => ({ key, kind, name, detail })),
    purchases: purchases.map((row) => ({
      addonKey: row.addon_key,
      kind: row.kind,
      creditUsd: Number(row.credit_usd) || 0,
      limitKey: row.limit_key || "",
      limitAmount: Number(row.limit_amount) || 0,
      month: row.month,
      createdAt: row.created_at,
      refunded: Boolean(row.refunded_at)
    })),
    shopifyBilled: Boolean(shopify),
    nonprofit: nonprofitDiscountCode(env)
      ? { available: true, status: nonprofit?.used_at ? "used" : nonprofit?.status || "" }
      : { available: false, status: "" },
    invoiceEmail: invoiceBillingEmail(env),
    vatInvoices: vatInvoicesOn(env),
    proSeats: proSeats(env)
  });
}

async function requestAddonCheckout(request, env) {
  const access = await betaAccessStatus(request, env);
  if (!access.ok) return betaAccessResponse(access);
  const parsed = await parseJsonBody(request, AddonCheckoutBody);
  if (parsed.error) return jsonNoStore(parsed.error, 400);
  const addon = (await addonsForOwner(env, access.ownerEmail)).find((item) => item.key === parsed.data.addon);
  if (!addon)
    return jsonNoStore({ error: "That add-on isn’t available on your plan.", code: "ADDON_UNAVAILABLE" }, 404);
  const limited = await checkoutQuotaResponse(env, access, "addon");
  if (limited) return limited;
  const shopify = await shopifyBilledConnection(env, access.ownerEmail).catch(() => null);
  if (shopify) return shopifyAddonCheckout(request, env, shopify, access, addon);
  try {
    const checkout = await createDodoCheckout(request, env, {
      productId: addon.productId,
      returnPath: "/beta/billing",
      returnParams: { checkout: "addon-return" },
      email: access.ownerEmail,
      label: "add-on ",
      metadata: { product_key: addon.key, addon_key: addon.key, owner_email: access.ownerEmail }
    });
    return jsonNoStore({ ok: true, mode: "checkout", checkoutUrl: checkout.checkoutUrl });
  } catch (error) {
    return jsonNoStore(
      {
        error: "Checkout didn’t open. You haven’t been charged. Try again.",
        code: error?.code || "ADDON_CHECKOUT_FAILED"
      },
      502
    );
  }
}

async function shopifyAddonCheckout(request, env, connection, access, addon) {
  try {
    const price = await dodoListedProductPrice(env, addon.productId);
    if (!price || price.currency !== "USD") {
      throw Object.assign(new Error("Add-on price unavailable."), { code: "SHOPIFY_PRICE_UNAVAILABLE" });
    }
    const checkout = await createShopifyOneTimeCharge(connection, {
      name: shopifyAddonChargeName(addon),
      price,
      returnUrl: await shopifyReturnUrl(request, env, {
        o: access.ownerEmail,
        k: "addon",
        a: addon.key,
        m: price.amountMinor
      })
    });
    return jsonNoStore({ ok: true, mode: "checkout", checkoutUrl: checkout.checkoutUrl, provider: "shopify" });
  } catch (error) {
    return jsonNoStore(
      {
        error: "Shopify didn’t open the charge. You haven’t been charged. Try again.",
        code: error?.code || "ADDON_CHECKOUT_FAILED"
      },
      502
    );
  }
}

async function createNonprofitRequest(request, env) {
  const access = await betaAccessStatus(request, env);
  if (!access.ok) return betaAccessResponse(access);
  if (!nonprofitDiscountCode(env)) return jsonNoStore({ error: "This discount isn’t offered right now." }, 404);
  const parsed = await parseJsonBody(request, NonprofitBody);
  if (parsed.error) return jsonNoStore(parsed.error, 400);
  const { organisation, note } = parsed.data;
  const eligibleDomain = nonprofitEmailDomain(access.ownerEmail);
  if (!eligibleDomain && note.length < NOTE_MIN_LENGTH) {
    return jsonNoStore(
      {
        error: "Tell us a little about your organisation, or sign in with your school or nonprofit email.",
        code: "NONPROFIT_NOTE_REQUIRED"
      },
      400
    );
  }
  const existing = await nonprofitRequestFor(env, access.ownerEmail);
  if (existing && existing.status !== "pending") {
    return jsonNoStore({ ok: true, status: existing.used_at ? "used" : existing.status });
  }
  const now = new Date().toISOString();
  if (existing) {
    await env.WAITLIST_DB.prepare("UPDATE discount_requests SET organisation = ?, note = ? WHERE id = ?")
      .bind(organisation, note, existing.id)
      .run();
  } else {
    const id = crypto.randomUUID();
    await env.WAITLIST_DB.prepare(
      `INSERT OR IGNORE INTO discount_requests (id, owner_email, kind, organisation, note, status, created_at)
       VALUES (?, ?, 'nonprofit', ?, ?, 'pending', ?)`
    )
      .bind(id, access.ownerEmail, organisation, note, now)
      .run();
    await alertNonprofitRequest(env, {
      id,
      appOrigin: new URL(request.url).origin,
      ownerEmail: access.ownerEmail,
      organisation,
      note,
      eligibleDomain
    });
  }
  return jsonNoStore({ ok: true, status: "pending" });
}

async function alertNonprofitRequest(env, { id, appOrigin, ownerEmail, organisation, note, eligibleDomain }) {
  if (!env?.EMAIL || !emailSender(env)) return;
  const line = `Nonprofit discount request from ${ownerEmail}${organisation ? ` (${organisation})` : ""}`;
  const email = buildOpsAlertEmail({ appOrigin, line });
  const details = [
    `Request: ${id}`,
    eligibleDomain ? "Email domain: school or nonprofit." : "Email domain: not a school or nonprofit domain.",
    note ? `Note: ${note}` : "",
    `Approve or decline: ${appOrigin}/beta/admin?discount=${encodeURIComponent(id)}#discount-requests`
  ].filter(Boolean);
  await sendWorkerEmail(env, {
    to: adminNotificationEmail(env) || SUPPORT_EMAIL,
    ...email,
    text: `${email.text}\n\n${details.join("\n")}`,
    tag: "ops-alert"
  }).catch(() => {});
}

function discountRequestResponse(row) {
  return {
    id: row.id,
    ownerEmail: row.owner_email,
    kind: row.kind,
    organisation: row.organisation,
    note: row.note,
    status: row.used_at ? "used" : row.status,
    createdAt: row.created_at,
    decidedAt: row.decided_at || "",
    decidedBy: row.decided_by || ""
  };
}

async function listDiscountRequests(request, env) {
  const admin = await adminAccessStatus(request, env, "list-discount-requests");
  if (!admin.ok) return adminDeniedJson(admin);
  const rows = await env.WAITLIST_DB.prepare(
    "SELECT * FROM discount_requests ORDER BY CASE status WHEN 'pending' THEN 0 ELSE 1 END, created_at DESC LIMIT 100"
  ).all();
  return jsonNoStore({ ok: true, requests: (rows.results || []).map(discountRequestResponse) });
}

function decideDiscountRequest(status) {
  const action = status === "approved" ? "approve-discount-request" : "decline-discount-request";
  return async (request, env, params) => {
    const admin = await adminAccessStatus(request, env, action);
    if (!admin.ok) return adminDeniedJson(admin);
    const id = String(params?.id || "");
    const result = await env.WAITLIST_DB.prepare(
      `UPDATE discount_requests SET status = ?, decided_at = ?, decided_by = ? WHERE id = ? AND used_at IS NULL`
    )
      .bind(status, new Date().toISOString(), admin.actorEmail, id)
      .run();
    await logAdminAction(request, env, action, Boolean(result.meta.changes), admin.actorEmail, id);
    if (!result.meta.changes)
      return jsonNoStore({ error: "Request not found, or its discount was already used." }, 404);
    const row = await env.WAITLIST_DB.prepare("SELECT * FROM discount_requests WHERE id = ?").bind(id).first();
    await emailDiscountDecision(env, row, new URL(request.url).origin);
    return jsonNoStore({ ok: true, request: discountRequestResponse(row) });
  };
}

async function emailDiscountDecision(env, row, appOrigin) {
  if (!row?.owner_email || !env?.EMAIL || !emailSender(env)) return;
  const language = await recipientLanguage(env, row.owner_email).catch(() => "en");
  const email = await localizeEmail(
    (t) =>
      buildDiscountDecision({
        appOrigin,
        approved: row.status === "approved",
        organisation: row.organisation || "",
        t
      }),
    await dictionaryFor(env, language).catch(() => null),
    language
  );
  await sendWorkerEmail(env, { to: row.owner_email, ...email }).catch((error) =>
    console.error("Discount decision email failed", error?.message)
  );
}

const approveDiscountRequest = decideDiscountRequest("approved");
const declineDiscountRequest = decideDiscountRequest("declined");

export {
  approveDiscountRequest,
  createNonprofitRequest,
  declineDiscountRequest,
  getBillingExtras,
  getDataAllowance,
  listDiscountRequests,
  requestAddonCheckout
};
