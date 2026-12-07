import { revokeAddonPurchase } from "../lib/addons.js";
import { adminAccessStatus, adminDeniedJson, logAdminAction } from "../lib/auth.js";
import { jsonNoStore } from "../lib/http.js";
import { parseJsonBody, text, z } from "../lib/validation.js";
import { logFixRequestEvent } from "./billing.js";

const SHOPIFY_CHARGE = /^gid:\/\/shopify\/AppPurchaseOneTime\/\d+$/;

const RefundBody = z.object({
  chargeId: text(120),
  amount: z.coerce.number().int().positive().max(10_000_000).nullish(),
  reason: text(300).nullish()
});

export function shopifyChargeId(value) {
  const raw = String(value || "").trim();
  if (/^\d+$/.test(raw)) return `gid://shopify/AppPurchaseOneTime/${raw}`;
  return SHOPIFY_CHARGE.test(raw) ? raw : "";
}

async function listShopifyPurchases(request, env) {
  const admin = await adminAccessStatus(request, env, "list-shopify-purchases");
  if (!admin.ok) return adminDeniedJson(admin);
  const [fixRequests, addons] = await Promise.all([
    env.WAITLIST_DB.prepare(
      `SELECT id, payment_customer_email AS buyer, target_host, payment_id, payment_amount, payment_currency, refund_amount, status, paid_at
         FROM fix_requests WHERE payment_id LIKE 'gid://shopify/%' ORDER BY paid_at DESC LIMIT 50`
    ).all(),
    env.WAITLIST_DB.prepare(
      `SELECT payment_id, owner_email, addon_key, amount, currency, created_at, refunded_at
         FROM addon_purchases WHERE payment_id LIKE 'gid://shopify/%' ORDER BY created_at DESC LIMIT 50`
    ).all()
  ]);
  const purchases = [
    ...(fixRequests.results || []).map((row) => ({
      chargeId: row.payment_id,
      kind: `Fix request${row.target_host ? ` for ${row.target_host}` : ""}`,
      ownerEmail: row.buyer,
      amount: Number(row.payment_amount) || 0,
      refunded: Number(row.refund_amount) || 0,
      currency: row.payment_currency || "USD",
      status: row.status,
      paidAt: row.paid_at
    })),
    ...(addons.results || []).map((row) => ({
      chargeId: row.payment_id,
      kind: `Add-on: ${row.addon_key}`,
      ownerEmail: row.owner_email,
      amount: Number(row.amount) || 0,
      refunded: row.refunded_at ? Number(row.amount) || 0 : 0,
      currency: row.currency || "USD",
      status: row.refunded_at ? "refunded" : "paid",
      paidAt: row.created_at
    }))
  ].sort((a, b) => String(b.paidAt).localeCompare(String(a.paidAt)));
  return jsonNoStore({ ok: true, purchases });
}

async function refundFixRequest(env, row, amount, reason, chargeId, now) {
  const paid = Number(row.payment_amount) || 0;
  const already = Number(row.refund_amount) || 0;
  const refundAmount = amount ? Math.min(amount, Math.max(paid - already, 0)) : Math.max(paid - already, 0);
  const total = already + refundAmount;
  const full = total >= paid;
  await env.WAITLIST_DB.prepare(
    `UPDATE fix_requests
        SET status = CASE WHEN ? THEN 'refunded' ELSE status END,
            refund_id = ?, refund_amount = ?, refund_currency = ?, refund_reason = ?,
            refunded_at = CASE WHEN ? THEN COALESCE(refunded_at, ?) ELSE refunded_at END,
            updated_at = ?
      WHERE id = ?`
  )
    .bind(full ? 1 : 0, chargeId, total, row.payment_currency || "USD", reason, full ? 1 : 0, now, now, row.id)
    .run();
  await env.WAITLIST_DB.prepare(
    `UPDATE fix_request_payments
        SET status = ?, refund_id = ?, refund_amount = ?, refund_currency = ?,
            refunded_at = CASE WHEN ? THEN COALESCE(refunded_at, ?) ELSE refunded_at END, updated_at = ?
      WHERE payment_id = ?`
  )
    .bind(
      full ? "refunded" : "partially_refunded",
      chargeId,
      total,
      row.payment_currency || "USD",
      full ? 1 : 0,
      now,
      now,
      chargeId
    )
    .run();
  await logFixRequestEvent(env, {
    fixRequestId: row.id,
    event: full ? "refund_succeeded" : "partial_refund_succeeded",
    actorType: "shopify",
    fromStatus: row.status || "new",
    toStatus: full ? "refunded" : row.status || "new",
    reason: reason || chargeId,
    detail: { paymentId: chargeId, amount: refundAmount, currency: row.payment_currency || "USD" }
  });
  return { id: row.id, status: full ? "refunded" : row.status, refunded: total, full };
}

async function recordShopifyRefund(request, env) {
  const admin = await adminAccessStatus(request, env, "record-shopify-refund");
  if (!admin.ok) return adminDeniedJson(admin);
  const parsed = await parseJsonBody(request, RefundBody);
  if (parsed.error) return jsonNoStore(parsed.error, 400);
  const chargeId = shopifyChargeId(parsed.data.chargeId);
  if (!chargeId) {
    return jsonNoStore({ error: "Enter the Shopify one-time charge id from the Partner Dashboard." }, 400);
  }
  const amount = parsed.data.amount || 0;
  const reason = parsed.data.reason || "";
  const now = new Date().toISOString();
  const [fixRequest, addon] = await Promise.all([
    env.WAITLIST_DB.prepare("SELECT * FROM fix_requests WHERE payment_id = ? LIMIT 1").bind(chargeId).first(),
    env.WAITLIST_DB.prepare("SELECT * FROM addon_purchases WHERE payment_id = ? LIMIT 1").bind(chargeId).first()
  ]);
  if (!fixRequest && !addon) {
    await logAdminAction(request, env, "record-shopify-refund", false, admin.actorEmail, chargeId);
    return jsonNoStore({ error: "No Shopify purchase uses that charge id." }, 404);
  }
  const result = { ok: true, chargeId };
  if (fixRequest) result.fixRequest = await refundFixRequest(env, fixRequest, amount, reason, chargeId, now);
  if (addon) {
    const full = !amount || amount >= (Number(addon.amount) || 0);
    result.addon = {
      key: addon.addon_key,
      revoked: full ? await revokeAddonPurchase(env, chargeId, new Date(now), "shopify.refund") : false,
      full
    };
  }
  await logAdminAction(request, env, "record-shopify-refund", true, admin.actorEmail, chargeId);
  return jsonNoStore(result);
}

export { listShopifyPurchases, recordShopifyRefund };
