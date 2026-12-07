import { configuredAddons } from "../../shared/pricing-flags.js";
import { shopifyCharge } from "./shopify-billing.js";

/** @param {Env} env
 * @param {string} ownerEmail
 * @param {string} month
 */
export async function dataCreditsUsd(env, ownerEmail, month) {
  if (!ownerEmail || !env?.WAITLIST_DB) return 0;
  try {
    const row = await env.WAITLIST_DB.prepare(
      `SELECT COALESCE(SUM(credit_usd), 0) AS usd FROM addon_purchases WHERE owner_email = ? AND month = ?
        AND kind IN ('data_credits', 'rank_daily') AND refunded_at IS NULL`
    )
      .bind(ownerEmail, month)
      .first();
    return Number(row?.usd) || 0;
  } catch {
    return 0;
  }
}

export const RANK_ADDON_DAYS = 31;

/** @param {Env} env
 * @param {string} ownerEmail
 * @param {number} [now]
 */
export async function rankDailyAddonActive(env, ownerEmail, now = Date.now()) {
  if (!ownerEmail || !env?.WAITLIST_DB) return false;
  const row = await env.WAITLIST_DB.prepare(
    `SELECT 1 AS active FROM addon_purchases WHERE owner_email = ? AND kind = 'rank_daily' AND refunded_at IS NULL
      AND created_at >= ? LIMIT 1`
  )
    .bind(ownerEmail, new Date(now - RANK_ADDON_DAYS * 86_400_000).toISOString())
    .first()
    .catch(() => null);
  return Boolean(row);
}

/** @param {Env} env
 * @param {string} ownerEmail
 * @returns {Promise<Record<string, number>>}
 */
export async function agencyAddonLimits(env, ownerEmail) {
  if (!ownerEmail || !env?.WAITLIST_DB) return {};
  const rows = await Promise.resolve()
    .then(() =>
      env.WAITLIST_DB.prepare(
        `SELECT limit_key, COALESCE(SUM(limit_amount), 0) AS amount FROM addon_purchases WHERE owner_email = ?
          AND kind = 'agency_limit' AND refunded_at IS NULL GROUP BY limit_key`
      )
        .bind(ownerEmail)
        .all()
    )
    .catch(() => ({ results: [] }));
  return Object.fromEntries(
    (rows.results || [])
      .filter((row) => row.limit_key && Number(row.amount) > 0)
      .map((row) => [String(row.limit_key), Number(row.amount)])
  );
}

/** @param {Env} env
 * @param {{ ownerEmail: string, addon: import("../../shared/pricing-flags.js").AddonDefinition & { productId: string }, payment: { paymentId: string, amount: number, currency: string }, webhookId?: string, now?: Date }} input
 * @returns {Promise<{ granted: boolean, duplicate: boolean }>}
 */
export async function grantAddonPurchase(env, { ownerEmail, addon, payment, webhookId = "", now = new Date() }) {
  const result = await env.WAITLIST_DB.prepare(
    `INSERT OR IGNORE INTO addon_purchases (payment_id, owner_email, addon_key, product_id, kind, credit_usd,
      limit_key, limit_amount, month, amount, currency, webhook_id, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  )
    .bind(
      payment.paymentId,
      ownerEmail,
      addon.key,
      addon.productId,
      addon.kind,
      addon.kind === "data_credits" || addon.kind === "rank_daily" ? Number(addon.usd || 0) : 0,
      addon.kind === "agency_limit" ? String(addon.limit || "") : "",
      addon.kind === "agency_limit" ? Number(addon.amount || 0) : 0,
      now.toISOString().slice(0, 7),
      Math.round(Number(payment.amount) || 0),
      payment.currency || "",
      webhookId,
      now.toISOString()
    )
    .run();
  const granted = Number(result?.meta?.changes || 0) === 1;
  return { granted, duplicate: !granted };
}

/** @param {Env} env
 * @param {string} paymentId
 * @param {Date} [now]
 */
export async function revokeAddonPurchase(env, paymentId, now = new Date(), eventType = "") {
  const result = await env.WAITLIST_DB.prepare(
    `UPDATE addon_purchases SET refunded_at = ?, revoked_by = ? WHERE payment_id = ? AND refunded_at IS NULL`
  )
    .bind(now.toISOString(), eventType, paymentId)
    .run();
  return Number(result?.meta?.changes || 0) === 1;
}

/** @param {Env} env
 * @param {string} paymentId
 */
export async function restoreAddonPurchase(env, paymentId) {
  const result = await env.WAITLIST_DB.prepare(
    `UPDATE addon_purchases SET refunded_at = NULL, revoked_by = NULL WHERE payment_id = ? AND revoked_by =
      'dispute.opened'`
  )
    .bind(paymentId)
    .run();
  return Number(result?.meta?.changes || 0) === 1;
}

/** @param {Env} env
 * @param {string} paymentId
 */
export async function addonPurchaseByPayment(env, paymentId) {
  if (!paymentId) return null;
  return env.WAITLIST_DB.prepare("SELECT * FROM addon_purchases WHERE payment_id = ?")
    .bind(paymentId)
    .first()
    .catch(() => null);
}

/** @param {Env} env
 * @param {string} ownerEmail
 */
export async function addonPurchasesForOwner(env, ownerEmail) {
  if (!ownerEmail) return [];
  const rows = await env.WAITLIST_DB.prepare(
    `SELECT addon_key, kind, credit_usd, limit_key, limit_amount, month, created_at, refunded_at
       FROM addon_purchases WHERE owner_email = ? ORDER BY created_at DESC LIMIT 20`
  )
    .bind(ownerEmail)
    .all()
    .catch(() => ({ results: [] }));
  return rows.results || [];
}

const REVOKE_EVENTS = new Set(["refund.succeeded", "dispute.opened", "dispute.accepted", "dispute.lost"]);

/** @param {string} eventType */
export const addonRevokeEvent = (eventType) => REVOKE_EVENTS.has(eventType);

const RESTORE_EVENTS = new Set(["dispute.won", "dispute.cancelled", "dispute.expired"]);

/** @param {string} eventType */
export const addonRestoreEvent = (eventType) => RESTORE_EVENTS.has(eventType);

/** @param {Env} env
 * @param {{ eventType: string, payment: ReturnType<typeof import("../../shared/dodo.js").extractDodoPayment>, addon: import("../../shared/pricing-flags.js").AddonDefinition & { productId: string }, webhookId?: string, successEvent: boolean, paidStatus: boolean, now?: Date }} input
 */
export async function processAddonPayment(
  env,
  { eventType, payment, addon, webhookId = "", successEvent, paidStatus, now = new Date() }
) {
  if (!successEvent) {
    return { ok: true, ignored: true, status: "ignored", reason: `addon_${eventType}`, addonKey: addon.key };
  }
  if (!paidStatus) return { ok: false, ignored: true, status: "ignored", reason: "not_paid", addonKey: addon.key };
  /** @param {string} reason */
  const reject = (reason) => ({
    ok: false,
    ignored: true,
    status: "error",
    reason,
    errorText: `addon_rejected: ${reason}`,
    addonKey: addon.key,
    adminAlert: { reason, detail: { paymentId: payment.paymentId, addonKey: addon.key } }
  });
  if (!payment.paymentId) return reject("missing_payment_id");
  if (payment.metadataProductKey && payment.metadataProductKey !== addon.key) return reject("product_key_mismatch");
  if (payment.productQuantity !== 1) return reject("product_quantity_mismatch");
  const brandId = String(env.DODO_SEOFIXKIT_BRAND_ID || "");
  if (brandId && payment.brandId !== brandId) return reject(payment.brandId ? "brand_mismatch" : "missing_brand_id");
  const businessId = String(env.DODO_SEOFIXKIT_BUSINESS_ID || "");
  if (businessId && payment.businessId !== businessId) {
    return reject(payment.businessId ? "business_mismatch" : "missing_business_id");
  }
  const ownerEmail = payment.metadataOwnerEmail || payment.customerEmail;
  if (!ownerEmail) return reject("missing_owner_email");
  const result = await grantAddonPurchase(env, { ownerEmail, addon, payment, webhookId, now });
  return {
    ok: true,
    status: "processed",
    addonKey: addon.key,
    granted: result.granted,
    duplicate: result.duplicate,
    reason: result.duplicate ? "addon_already_granted" : "addon_granted"
  };
}

/** @param {string} chargeId */
function shopifyOneTimeChargeGid(chargeId) {
  const id = String(chargeId || "").trim();
  if (/^gid:\/\/shopify\/AppPurchaseOneTime\/\d+$/.test(id)) return id;
  return /^\d{1,20}$/.test(id) ? `gid://shopify/AppPurchaseOneTime/${id}` : "";
}

export const shopifyAddonChargeName = (addon) => `SEO Fix Kit ${addon.name}`;

/** @param {Env} env
 * @param {object} connection
 * @param {{ ownerEmail: string, state: Record<string, unknown>, chargeId: string, now?: Date }} input
 */
export async function finishShopifyAddon(env, connection, { ownerEmail, state, chargeId, now = new Date() }) {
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
