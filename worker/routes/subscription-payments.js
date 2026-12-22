import { betaAccessResponse, betaAccessStatus } from "../lib/auth.js";
import { jsonNoStore } from "../lib/http.js";
import { formatMinorCurrency } from "../lib/plan-pricing.js";
import { intervalForProduct, planName } from "../lib/retention.js";
import { dodoApiKey, dodoBaseUrl } from "../../shared/dodo.js";
import { safeFetch } from "../../shared/url-safety.js";

const DODO_TIMEOUT_MS = 6_000;
const MAX_SUBSCRIPTIONS = 5;
const PAGE_SIZE = 50;
const SHOWN = new Set(["succeeded", "refunded", "partially_refunded"]);
const PAYMENT_ID = /^[\w-]{3,80}$/;

async function ownerSubscriptions(env, ownerEmail) {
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

function dodoGet(env, path, { fetchImpl = safeFetch } = {}) {
  return fetchImpl(`${dodoBaseUrl(env)}${path}`, {
    headers: { authorization: `Bearer ${dodoApiKey(env)}` },
    signal: AbortSignal.timeout(DODO_TIMEOUT_MS)
  });
}

async function paymentsFor(env, subscriptionId, options) {
  const query = new URLSearchParams({ subscription_id: subscriptionId, page_size: String(PAGE_SIZE) });
  const response = await dodoGet(env, `/payments?${query}`, options);
  if (!response.ok) throw new Error(`Dodo payments list failed (${response.status}).`);
  const payload = await response.json();
  return Array.isArray(payload?.items) ? payload.items : [];
}

function refundState(item) {
  const status = String(item.status || "").toLowerCase();
  const refund = String(item.refund_status || "").toLowerCase();
  if (status === "refunded" || refund === "full" || refund === "refunded") return "refunded";
  if (status === "partially_refunded" || refund === "partial") return "partially_refunded";
  return "";
}

export function subscriptionPaymentRows(env, plan, items = []) {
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

export async function listSubscriptionPayments(env, ownerEmail, options = {}) {
  const plans = await ownerSubscriptions(env, ownerEmail);
  if (!plans.length) return { payments: [], unavailable: false };
  if (!dodoApiKey(env) || !dodoBaseUrl(env)) return { payments: [], unavailable: true };
  try {
    const lists = await Promise.all(plans.map((plan) => paymentsFor(env, plan.subscription_id, options)));
    const seen = new Set();
    const payments = plans
      .flatMap((plan, index) => subscriptionPaymentRows(env, plan, lists[index]))
      .filter((row) => !seen.has(row.id) && seen.add(row.id))
      .sort((a, b) => b.paidAt.localeCompare(a.paidAt));
    return { payments, unavailable: false };
  } catch (error) {
    console.error("Subscription payments lookup failed", error?.message);
    return { payments: [], unavailable: true };
  }
}

async function subscriptionPayments(request, env) {
  const access = await betaAccessStatus(request, env);
  if (!access.ok) return betaAccessResponse(access);
  return jsonNoStore({ ok: true, ...(await listSubscriptionPayments(env, access.ownerEmail)) });
}

async function subscriptionReceipt(request, env) {
  const access = await betaAccessStatus(request, env);
  if (!access.ok) return betaAccessResponse(access);
  const paymentId = decodeURIComponent(new URL(request.url).pathname.split("/").pop() || "");
  const notFound = () => jsonNoStore({ ok: false, error: "That receipt wasn’t found." }, 404);
  if (!PAYMENT_ID.test(paymentId) || !dodoApiKey(env) || !dodoBaseUrl(env)) return notFound();
  const owned = new Set((await ownerSubscriptions(env, access.ownerEmail)).map((plan) => plan.subscription_id));
  if (!owned.size) return notFound();
  try {
    const payment = await dodoGet(env, `/payments/${encodeURIComponent(paymentId)}`);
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
    console.error("Subscription receipt failed", error?.message);
    return jsonNoStore({ ok: false, error: "The receipt didn’t load. Try again in a minute." }, 502);
  }
}

export { subscriptionPayments, subscriptionReceipt };
