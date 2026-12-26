import { revokeAddonPurchase } from "../lib/addons.js";
import { adminAccessStatus, adminDeniedJson, logAdminAction } from "../lib/auth.js";
import { jsonNoStore } from "../lib/http.js";
import { parseJsonBody, text, z } from "../lib/validation.js";
import { cancelShopifySubscription, shopifyBilledConnection, shopifyCharge } from "../lib/shopify-billing.js";
import { logFixRequestEvent } from "./billing/fix-request-notifications.js";
import { logOfferEntitlementEvent } from "./billing/plan-entitlements.js";

const SHOPIFY_CHARGE = /^gid:\/\/shopify\/(?:AppPurchaseOneTime|AppSubscription)\/\d+$/;
const SHOPIFY_ENDED = new Set(["CANCELLED", "DECLINED", "EXPIRED"]);
/** @typedef {{ id: string, status: string | null, payment_id: string, payment_amount: number | null, payment_currency: string | null, refund_amount: number | null, refunded_at?: string | null }} FixRequestRow The fix_requests columns a refund reads */
/** @typedef {{ payment_id: string, addon_key: string, amount: number | null, refunded_at: string | null }} AddonRow The addon_purchases columns a refund reads */
/** @typedef {{ id: string, owner_email: string, offer_key: string, status: string, subscription_id: string }} PlanRow The offer_entitlements columns a refund reads */
/** @typedef {{ id: string, status: string | null, refunded: number, full: boolean }} FixRequestRefund */
/** @typedef {{ ok: boolean, chargeId: string, fixRequest?: FixRequestRefund, addon?: { key: string, revoked: boolean, full: boolean } }} RefundResult */

/** @type {Record<string, string>} */
const PLAN_NAMES = { proof_monitoring: "Pro plan", agency_workspace: "Agency Workspace plan" };

const RefundBody = z.object({
  chargeId: text(120),
  amount: z.coerce.number().int().positive().max(10_000_000).nullish(),
  reason: text(300).nullish()
});

/** @param {unknown} value */
export function shopifyChargeIds(value) {
  const raw = String(value || "").trim();
  if (/^\d+$/.test(raw)) return [`gid://shopify/AppPurchaseOneTime/${raw}`, `gid://shopify/AppSubscription/${raw}`];
  return SHOPIFY_CHARGE.test(raw) ? [raw] : [];
}

/** @param {Request} request @param {Env} env */
async function listShopifyPurchases(request, env) {
  const admin = await adminAccessStatus(request, env, "list-shopify-purchases");
  if (!admin.ok) return adminDeniedJson(admin);
  const [fixRequests, addons, plans] =
    /** @type {[D1Result<{ id: string, buyer: string, target_host: string | null, payment_id: string, payment_amount: number | null, payment_currency: string | null, refund_amount: number | null, status: string, paid_at: string }>, D1Result<{ payment_id: string, owner_email: string, addon_key: string, amount: number | null, currency: string | null, created_at: string, refunded_at: string | null }>, D1Result<{ subscription_id: string, owner_email: string, offer_key: string, status: string, created_at: string, revoked_at: string | null, prorated: number }>]} rows of the SELECTs below */ (
      await Promise.all([
        env.WAITLIST_DB.prepare(
          `SELECT id, payment_customer_email AS buyer, target_host, payment_id, payment_amount, payment_currency, refund_amount, status, paid_at
         FROM fix_requests WHERE payment_id LIKE 'gid://shopify/%' ORDER BY paid_at DESC LIMIT 50`
        ).all(),
        env.WAITLIST_DB.prepare(
          `SELECT payment_id, owner_email, addon_key, amount, currency, created_at, refunded_at
         FROM addon_purchases WHERE payment_id LIKE 'gid://shopify/%' ORDER BY created_at DESC LIMIT 50`
        ).all(),
        env.WAITLIST_DB.prepare(
          `SELECT subscription_id, owner_email, offer_key, status, created_at, revoked_at,
              EXISTS (SELECT 1 FROM offer_entitlement_events e WHERE e.entitlement_id = offer_entitlements.id
                AND e.event = 'subscription_inactive' AND e.detail_json LIKE '%cancelled_in_app%') AS prorated
         FROM offer_entitlements WHERE provider = 'shopify' AND subscription_id LIKE 'gid://shopify/AppSubscription/%'
        ORDER BY created_at DESC LIMIT 50`
        ).all()
      ])
    );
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
    })),
    ...(plans.results || []).map((row) => ({
      chargeId: row.subscription_id,
      kind: PLAN_NAMES[row.offer_key] || "Plan",
      plan: true,
      ownerEmail: row.owner_email,
      amount: 0,
      refunded: 0,
      currency: "USD",
      status: row.status,
      proratedCredit: Boolean(row.prorated),
      paidAt: row.created_at
    }))
  ].sort((a, b) => String(b.paidAt).localeCompare(String(a.paidAt)));
  return jsonNoStore({ ok: true, purchases });
}

/** @param {Env} env @param {FixRequestRow} row @param {number} amount @param {string} reason @param {string} chargeId @param {string} now
 * @returns {Promise<FixRequestRefund>} */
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

/** @param {Env} env @param {PlanRow[]} plans */
async function proratedOnCancel(env, plans) {
  const holders = plans.map(() => "?").join(", ");
  /** @type {{ yes: number } | null} */
  const row = await env.WAITLIST_DB.prepare(
    `SELECT 1 AS yes FROM offer_entitlement_events WHERE entitlement_id IN (${holders})
      AND event = 'subscription_inactive' AND detail_json LIKE '%cancelled_in_app%' LIMIT 1`
  )
    .bind(...plans.map((plan) => plan.id))
    .first();
  return Boolean(row?.yes);
}

/** @param {Env} env @param {PlanRow[]} plans @param {{ chargeId: string, amount: number, reason: string, now: string }} refund */
async function refundShopifyPlan(env, plans, { chargeId, amount, reason, now }) {
  const prorated = await proratedOnCancel(env, plans);
  if (prorated && !amount) {
    return {
      ok: false,
      response: jsonNoStore(
        {
          error:
            "This plan was cancelled in the app, and Shopify already credited the unused days. Refund only the part that was used, then record that amount here.",
          code: "PRORATED_CREDIT_GIVEN"
        },
        409
      )
    };
  }
  const full = !amount;
  if (full) {
    const owner = plans[0].owner_email;
    const connection = await shopifyBilledConnection(env, owner).catch(() => null);
    if (connection) {
      try {
        await cancelShopifySubscription(connection, chargeId, { prorate: false });
      } catch (error) {
        console.error(
          "Shopify cancel after refund failed",
          /** @type {{ message?: string } | null | undefined} */ (error)?.message
        );
        const current = await shopifyCharge(connection, chargeId).catch(() => null);
        if (!current || !SHOPIFY_ENDED.has(current.status)) {
          return {
            ok: false,
            response: jsonNoStore(
              {
                error: "Shopify didn't cancel the plan, so nothing was recorded. Try again in a minute.",
                code: "SHOPIFY_CANCEL_FAILED"
              },
              502
            )
          };
        }
      }
    }
  }
  let revoked = 0;
  for (const plan of plans) {
    if (full) {
      const result = await env.WAITLIST_DB.prepare(
        `UPDATE offer_entitlements SET status = 'refunded', revoked_at = COALESCE(revoked_at, ?), updated_at = ?
          WHERE id = ? AND status != 'refunded'`
      )
        .bind(now, now, plan.id)
        .run();
      if (!result?.meta?.changes) continue;
      revoked += 1;
    }
    await logOfferEntitlementEvent(env, {
      entitlementId: plan.id,
      ownerEmail: plan.owner_email,
      offerKey: plan.offer_key,
      event: full ? "payment_reversed" : "partial_refund_recorded",
      fromStatus: plan.status,
      toStatus: full ? "refunded" : plan.status,
      detail: { provider: "shopify", subscriptionId: chargeId, amount: amount || null, reason }
    });
  }
  return {
    ok: true,
    response: jsonNoStore({ ok: true, chargeId, plan: { full, revoked, cancelledAtShopify: full, prorated } })
  };
}

/** @param {Request} request @param {Env} env */
async function recordShopifyRefund(request, env) {
  const admin = await adminAccessStatus(request, env, "record-shopify-refund");
  if (!admin.ok) return adminDeniedJson(admin);
  const parsed = await parseJsonBody(request, RefundBody);
  if (parsed.error) return jsonNoStore(parsed.error, 400);
  const ids = shopifyChargeIds(parsed.data.chargeId);
  if (!ids.length) {
    return jsonNoStore({ error: "Enter the Shopify one-time charge id from the Partner Dashboard." }, 400);
  }
  const amount = parsed.data.amount || 0;
  const reason = parsed.data.reason || "";
  const now = new Date().toISOString();
  const holders = ids.map(() => "?").join(", ");
  const [fixRequest, addon, planRows] =
    /** @type {[FixRequestRow | null, AddonRow | null, D1Result<PlanRow>]} rows of the SELECTs below */ (
      await Promise.all([
        env.WAITLIST_DB.prepare(`SELECT * FROM fix_requests WHERE payment_id IN (${holders}) LIMIT 1`)
          .bind(...ids)
          .first(),
        env.WAITLIST_DB.prepare(`SELECT * FROM addon_purchases WHERE payment_id IN (${holders}) LIMIT 1`)
          .bind(...ids)
          .first(),
        env.WAITLIST_DB.prepare(
          `SELECT * FROM offer_entitlements WHERE provider = 'shopify' AND subscription_id IN (${holders})`
        )
          .bind(...ids)
          .all()
      ])
    );
  const plans = planRows.results || [];
  const chargeId = fixRequest?.payment_id || addon?.payment_id || plans[0]?.subscription_id || ids[0];
  if (!fixRequest && !addon && !plans.length) {
    await logAdminAction(request, env, "record-shopify-refund", false, admin.actorEmail, chargeId);
    return jsonNoStore({ error: "No Shopify purchase uses that charge id." }, 404);
  }
  if (plans.length) {
    const outcome = await refundShopifyPlan(env, plans, { chargeId, amount, reason, now });
    await logAdminAction(request, env, "record-shopify-refund", outcome.ok, admin.actorEmail, chargeId);
    return outcome.response;
  }
  const paid = Number(fixRequest?.payment_amount) || 0;
  const fixRequestDone =
    !fixRequest || (paid > 0 ? (Number(fixRequest.refund_amount) || 0) >= paid : Boolean(fixRequest.refunded_at));
  if (fixRequestDone && (!addon || addon.refunded_at)) {
    await logAdminAction(request, env, "record-shopify-refund", false, admin.actorEmail, chargeId);
    return jsonNoStore({ error: "This charge is already refunded in full.", code: "ALREADY_REFUNDED" }, 409);
  }
  /** @type {RefundResult} */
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
