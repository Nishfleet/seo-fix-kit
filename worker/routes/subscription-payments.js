import { betaAccessResponse, betaAccessStatus } from "../lib/auth.js";
import { jsonNoStore } from "../lib/http.js";
import { formatMinorCurrency } from "../lib/plan-pricing.js";
import { intervalForProduct, planName } from "../lib/retention.js";
import { dodoApiKey, dodoBaseUrl } from "../../shared/dodo.js";
import { safeFetch } from "../../shared/url-safety.js";

/** @typedef {{ offer_key: string, product_id: string, subscription_id: string }} SubscriptionPlanRow An offer_entitlements row with a Dodo subscription */
/** @typedef {any} DodoPayment A payment from Dodo's payments API (vendor JSON) */

const DODO_TIMEOUT_MS = 6_000;
const MAX_SUBSCRIPTIONS = 5;
const PAGE_SIZE = 50;
const SHOWN = new Set(["succeeded", "refunded", "partially_refunded"]);
const PAYMENT_ID = /^[\w-]{3,80}$/;

/** @param {Env} env @param {string} ownerEmail */
async function ownerSubscriptions(env, ownerEmail) {
  /** @type {D1Result<SubscriptionPlanRow>} */
  const { results = [] } = await env.WAITLIST_DB.prepare(
    `SELECT offer_key, product_id, subscription_id
     FROM offer_entitlements
     WHERE owner_email = ? AND provider = 'dodo' AND subscription_id IS NOT NULL AND subscription_id != ''
     ORDER BY updated_at DESC
     LIMIT ?`
  )
    .bind(ownerEmail, MAX_SUBSCRIPTIONS)
    .all();
  return results;
}

/** @param {Env} env @param {string} path */
function dodoGet(env, path) {
  return safeFetch(`${dodoBaseUrl(env)}${path}`, {
    headers: { authorization: `Bearer ${dodoApiKey(env)}` },
    signal: AbortSignal.timeout(DODO_TIMEOUT_MS)
  });
}

/** @param {Env} env @param {string} subscriptionId @returns {Promise<DodoPayment[]>} */
async function paymentsFor(env, subscriptionId) {
  const query = new URLSearchParams({ subscription_id: subscriptionId, page_size: String(PAGE_SIZE) });
  const response = await dodoGet(env, `/payments?${query}`);
  if (!response.ok) throw new Error(`Dodo payments list failed (${response.status}).`);
  /** @type {any} Dodo's payments list (vendor JSON) */
  const payload = await response.json();
  return Array.isArray(payload?.items) ? payload.items : [];
}

/** @param {DodoPayment} item */
function refundState(item) {
  const status = String(item.status || "").toLowerCase();
  const refund = String(item.refund_status || "").toLowerCase();
  if (status === "refunded" || refund === "full" || refund === "refunded") return "refunded";
  if (status === "partially_refunded" || refund === "partial") return "partially_refunded";
  return "";
}

/** @param {Env} env @param {SubscriptionPlanRow} plan @param {DodoPayment[]} [items] */
function subscriptionPaymentRows(env, plan, items = []) {
  const interval = intervalForProduct(env, plan.offer_key, plan.product_id);
  const name = `${planName(plan.offer_key)}, ${interval === "year" ? "yearly" : "monthly"}`;
  return items
    .filter((item) => item?.payment_id && SHOWN.has(String(item.status || "").toLowerCase()))
    .map((item) => {
      const currency = String(item.currency || "").toUpperCase();
      const amountMinor = Number(item.total_amount);
      return {
        id: String(item.payment_id),
        kind: "subscription",
        name,
        paidAt: String(item.created_at || ""),
        amount: Number.isFinite(amountMinor) && currency ? formatMinorCurrency(amountMinor, currency) : "",
        refund: refundState(item),
        receiptPath: `/api/billing/receipts/${encodeURIComponent(String(item.payment_id))}`
      };
    });
}

/** @param {Env} env @param {string} ownerEmail */
async function listSubscriptionPayments(env, ownerEmail) {
  const plans = await ownerSubscriptions(env, ownerEmail);
  if (!plans.length) return { payments: [], unavailable: false };
  if (!dodoApiKey(env) || !dodoBaseUrl(env)) return { payments: [], unavailable: true };
  try {
    const lists = await Promise.all(plans.map((plan) => paymentsFor(env, plan.subscription_id)));
    /** @type {Set<string>} */
    const seen = new Set();
    const payments = plans
      .flatMap((plan, index) => subscriptionPaymentRows(env, plan, lists[index]))
      .filter((row) => !seen.has(row.id) && seen.add(row.id))
      .sort((a, b) => b.paidAt.localeCompare(a.paidAt));
    return { payments, unavailable: false };
  } catch (error) {
    console.error(
      "Subscription payments lookup failed",
      /** @type {{ message?: string } | null | undefined} */ (error)?.message
    );
    return { payments: [], unavailable: true };
  }
}

/** @param {Request} request @param {Env} env */
async function subscriptionPayments(request, env) {
  const access = await betaAccessStatus(request, env);
  if (!access.ok) return betaAccessResponse(access);
  return jsonNoStore({ ok: true, ...(await listSubscriptionPayments(env, access.ownerEmail)) });
}

/** @param {Request} request @param {Env} env */
async function subscriptionReceipt(request, env) {
  const access = await betaAccessStatus(request, env);
  if (!access.ok) return betaAccessResponse(access);
  const notFound = () => jsonNoStore({ ok: false, error: "That receipt wasn’t found." }, 404);
  let paymentId;
  try {
    paymentId = decodeURIComponent(new URL(request.url).pathname.split("/").pop() || "");
  } catch {
    return notFound();
  }
  if (!PAYMENT_ID.test(paymentId) || !dodoApiKey(env) || !dodoBaseUrl(env)) return notFound();
  const owned = new Set((await ownerSubscriptions(env, access.ownerEmail)).map((plan) => plan.subscription_id));
  if (!owned.size) return notFound();
  try {
    const payment = await dodoGet(env, `/payments/${encodeURIComponent(paymentId)}`);
    /** @type {any} Dodo's payment detail (vendor JSON) */
    const detail = payment.ok ? await payment.json() : null;
    const ids = [detail?.subscription_id, ...(detail?.subscription_ids || [])].filter(Boolean).map(String);
    if (!ids.some((id) => owned.has(id))) return notFound();
    const invoice = await dodoGet(env, `/invoices/payments/${encodeURIComponent(paymentId)}`);
    if (!invoice.ok) throw new Error(`Dodo invoice failed (${invoice.status}).`);
    return new Response(invoice.body, {
      headers: {
        "cache-control": "private, no-store",
        "content-type": "application/pdf",
        "content-disposition": `attachment; filename="receipt-${paymentId}.pdf"`
      }
    });
  } catch (error) {
    console.error(
      "Subscription receipt failed",
      /** @type {{ message?: string } | null | undefined} */ (error)?.message
    );
    return jsonNoStore({ ok: false, error: "The receipt didn’t load. Try again in a minute." }, 502);
  }
}

export { subscriptionPayments, subscriptionReceipt };
