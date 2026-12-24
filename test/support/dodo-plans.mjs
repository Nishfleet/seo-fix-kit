import assert from "node:assert/strict";
import { createHmac, randomBytes } from "node:crypto";
import { app } from "../../worker/index.js";
import { createTestD1 } from "./d1.mjs";

export const ORIGIN = "https://seofixkit.com";
export const OWNER = "owner@acme.dev";
const SECRET = `whsec_${randomBytes(24).toString("base64")}`;
export const ENV = {
  DODO_SEOFIXKIT_API_KEY: "k",
  DODO_SEOFIXKIT_ENVIRONMENT: "test_mode",
  DODO_SEOFIXKIT_BRAND_ID: "brand-1",
  DODO_SEOFIXKIT_WEBHOOK_SECRET: SECRET,
  DODO_SEOFIXKIT_PRODUCT_MONITORING_ID: "pdt_pro",
  DODO_SEOFIXKIT_PRODUCT_AGENCY_ID: "pdt_agency",
  DODO_SEOFIXKIT_PRODUCT_FIX_PACK_ID: "pdt_fix"
};

export const PLANS = {
  pro: {
    subscriptionId: "sub_pro",
    productId: "pdt_pro",
    productKey: "seofixkit_proof_monitoring",
    offerKey: "proof_monitoring"
  },
  agency: {
    subscriptionId: "sub_ag",
    productId: "pdt_agency",
    productKey: "seofixkit_agency_workspace",
    offerKey: "agency_workspace"
  }
};

export function stubDodo() {
  const original = globalThis.fetch;
  globalThis.fetch = async (input) => {
    const url = String(input instanceof Request ? input.url : input);
    if (url.endsWith("/payments/pay_pro_1"))
      return Response.json({ payment_id: "pay_pro_1", subscription_id: "sub_pro" });
    return Response.json({ ok: true, status: "cancelled" });
  };
  return () => (globalThis.fetch = original);
}

export async function send(env, request) {
  const pending = [];
  const ctx = { waitUntil: (promise) => pending.push(promise), passThroughOnException() {} };
  const response = await app.fetch(request, env, ctx);
  await Promise.allSettled(pending);
  return { status: response.status, body: await response.json().catch(() => null) };
}

export function webhook(payload, id) {
  const body = JSON.stringify(payload);
  const ts = String(Math.floor(Date.now() / 1000));
  const key = Buffer.from(SECRET.replace(/^whsec_/, ""), "base64");
  const sig = `v1,${createHmac("sha256", key).update(`${id}.${ts}.${body}`).digest("base64")}`;
  return new Request(`${ORIGIN}/api/webhooks/dodo`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "webhook-id": id,
      "webhook-timestamp": ts,
      "webhook-signature": sig
    },
    body
  });
}

/** @param {"pro" | "agency"} planName @param {string} status @param {string} [nextBillingDate] */
export function subscriptionEvent(planName, status, nextBillingDate = "2026-11-01T00:00:00.000Z") {
  const plan = PLANS[planName];
  return {
    business_id: "biz_1",
    type: `subscription.${status}`,
    timestamp: new Date().toISOString(),
    data: {
      payload_type: "Subscription",
      subscription_id: plan.subscriptionId,
      status: ["renewed", "unpaused"].includes(status) ? "active" : status,
      brand_id: "brand-1",
      customer: { customer_id: "cus_1", email: OWNER, name: "Owner" },
      product_id: plan.productId,
      quantity: 1,
      previous_billing_date: "2026-10-01T00:00:00.000Z",
      next_billing_date: nextBillingDate,
      cancel_at_next_billing_date: false,
      metadata: { product_key: plan.productKey, offer_key: plan.offerKey, owner_email: OWNER }
    }
  };
}

/** @param {string} type a refund.* or dispute.* event type for the Pro plan's first payment */
export function reversal(type) {
  const base = { payment_id: "pay_pro_1", business_id: "biz_1", brand_id: "brand-1", currency: "USD" };
  const data = type.startsWith("refund.")
    ? { ...base, payload_type: "Refund", refund_id: "ref_1", amount: 9900, is_partial: false, status: "succeeded" }
    : {
        ...base,
        payload_type: "Dispute",
        dispute_id: "dsp_1",
        amount: "9900",
        dispute_status: type.slice(8),
        dispute_stage: "chargeback"
      };
  return { business_id: "biz_1", type, timestamp: new Date().toISOString(), data };
}

export const plans = (db) =>
  db.rows(
    "SELECT id, offer_key, subscription_id, status, revoked_at, current_period_end FROM offer_entitlements ORDER BY offer_key, id"
  );

export const live = (db) => plans(db).filter((row) => row.status === "active" && !row.revoked_at);

export function planWorld() {
  const db = createTestD1();
  return { db, env: { ...ENV, WAITLIST_DB: db } };
}

/** @param {[ "pro" | "agency", string, string ][]} events plan, status and next billing date, sent in order */
export async function replay(events) {
  const { db, env } = planWorld();
  for (const [index, [planName, status, periodEnd]] of events.entries()) {
    const result = await send(env, webhook(subscriptionEvent(planName, status, periodEnd), `wh_${index}`));
    assert.ok(result.status < 500, JSON.stringify(result.body));
  }
  return db.rows("SELECT status, revoked_at, current_period_end FROM offer_entitlements");
}
