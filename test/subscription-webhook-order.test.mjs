import assert from "node:assert/strict";
import { createHmac, randomBytes } from "node:crypto";
import test from "node:test";
import fc from "fast-check";
import { app } from "../worker/index.js";
import { canReach, PLAN_STATUSES } from "../shared/billing-states.js";
import { createTestD1 } from "./support/d1.mjs";

const ORIGIN = "https://seofixkit.com";
const OWNER = "owner@acme.dev";
const SECRET = `whsec_${randomBytes(24).toString("base64")}`;
const ENV = {
  DODO_SEOFIXKIT_API_KEY: "k",
  DODO_SEOFIXKIT_ENVIRONMENT: "test_mode",
  DODO_SEOFIXKIT_BRAND_ID: "brand-1",
  DODO_SEOFIXKIT_WEBHOOK_SECRET: SECRET,
  DODO_SEOFIXKIT_PRODUCT_MONITORING_ID: "pdt_pro",
  DODO_SEOFIXKIT_PRODUCT_AGENCY_ID: "pdt_agency",
  DODO_SEOFIXKIT_PRODUCT_FIX_PACK_ID: "pdt_fix"
};

const PLANS = {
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

function stubDodo() {
  const original = globalThis.fetch;
  globalThis.fetch = async (input) => {
    const url = String(input instanceof Request ? input.url : input);
    if (url.endsWith("/payments/pay_pro_1"))
      return Response.json({ payment_id: "pay_pro_1", subscription_id: "sub_pro" });
    return Response.json({ ok: true, status: "cancelled" });
  };
  return () => (globalThis.fetch = original);
}

async function send(env, request) {
  const pending = [];
  const ctx = { waitUntil: (promise) => pending.push(promise), passThroughOnException() {} };
  const response = await app.fetch(request, env, ctx);
  await Promise.allSettled(pending);
  return { status: response.status, body: await response.json().catch(() => null) };
}

function webhook(payload, id) {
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

function subscriptionEvent(planName, status, nextBillingDate = "2026-11-01T00:00:00.000Z") {
  const plan = PLANS[planName];
  return {
    business_id: "biz_1",
    type: `subscription.${status}`,
    timestamp: new Date().toISOString(),
    data: {
      payload_type: "Subscription",
      subscription_id: plan.subscriptionId,
      status: status === "renewed" ? "active" : status,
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

function reversal(type) {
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

const EVENTS = {
  proActive: subscriptionEvent("pro", "active"),
  proRenewed: subscriptionEvent("pro", "renewed", "2026-12-01T00:00:00.000Z"),
  proOnHold: subscriptionEvent("pro", "on_hold"),
  proCancelled: subscriptionEvent("pro", "cancelled"),
  proExpired: subscriptionEvent("pro", "expired"),
  proRefunded: reversal("refund.succeeded"),
  proDisputeLost: reversal("dispute.lost"),
  proDisputeWon: reversal("dispute.won"),
  agencyActive: subscriptionEvent("agency", "active"),
  agencyRenewed: subscriptionEvent("agency", "renewed", "2026-12-01T00:00:00.000Z"),
  agencyOnHold: subscriptionEvent("agency", "on_hold"),
  agencyCancelled: subscriptionEvent("agency", "cancelled")
};
const ENDS = {
  pro: ["proCancelled", "proExpired", "proRefunded", "proDisputeLost"],
  agency: ["agencyCancelled"]
};

const plans = (db) =>
  db.rows("SELECT id, offer_key, subscription_id, status, revoked_at FROM offer_entitlements ORDER BY offer_key, id");
const settled = (db, webhookId) =>
  ["processed", "ignored"].includes(
    db.rows("SELECT status FROM dodo_webhook_events WHERE webhook_id = ?", webhookId)[0]?.status
  );
const live = (db) => plans(db).filter((row) => row.status === "active" && !row.revoked_at);

test("plan webhooks in any order, sent any number of times, never leave two live plans or revive an ended one", async () => {
  const restore = stubDodo();
  try {
    await fc.assert(
      fc.asyncProperty(
        fc.array(fc.constantFrom(...Object.keys(EVENTS)), { minLength: 1, maxLength: 12 }),
        async (sequence) => {
          const db = createTestD1();
          const env = { ...ENV, WAITLIST_DB: db };
          const seen = new Set();
          const statuses = new Map();
          for (const name of sequence) {
            const before = settled(db, `wh_${name}`) ? plans(db) : null;
            const result = await send(env, webhook(EVENTS[name], `wh_${name}`));
            assert.ok(result.status < 500, `${name} answered ${result.status}: ${JSON.stringify(result.body)}`);
            if (before) assert.deepEqual(plans(db), before, `a repeated ${name} changed nothing`);
            seen.add(name);
            const rows = plans(db);
            for (const row of rows) {
              assert.ok(PLAN_STATUSES.includes(row.status), `unknown plan status ${row.status}`);
              const was = statuses.get(row.id) || "";
              assert.ok(canReach("plans", was, row.status), `${name} moved a plan ${was || "(new)"} to ${row.status}`);
              statuses.set(row.id, row.status);
            }
            assert.ok(live(db).length <= 1, `after ${sequence.join(", ")}: ${JSON.stringify(rows)}`);
            for (const [planName, ends] of Object.entries(ENDS)) {
              if (!ends.some((end) => seen.has(end))) continue;
              const revived = live(db).find((row) => row.subscription_id === PLANS[planName].subscriptionId);
              assert.ok(!revived, `${planName} ended, then came back after ${sequence.join(", ")}`);
            }
          }
        }
      ),
      {
        numRuns: 200,
        examples: [
          [["proDisputeLost", "proActive"]],
          [["agencyCancelled", "agencyRenewed"]],
          [["agencyRenewed", "proActive"]],
          [["proActive", "proOnHold", "agencyRenewed", "proRenewed"]],
          [["proActive", "proOnHold", "proRefunded", "proRenewed"]],
          [["proRenewed", "proDisputeLost", "proDisputeWon", "proOnHold", "proActive"]]
        ]
      }
    );
  } finally {
    restore();
  }
});

async function replay(names) {
  const db = createTestD1();
  const env = { ...ENV, WAITLIST_DB: db };
  for (const [index, [planName, status, periodEnd]] of names.entries()) {
    const result = await send(env, webhook(subscriptionEvent(planName, status, periodEnd), `wh_${index}`));
    assert.ok(result.status < 500, JSON.stringify(result.body));
  }
  return db.rows("SELECT status, revoked_at, current_period_end FROM offer_entitlements");
}

test("a late on-hold from before a renewal leaves the renewed plan on", async (t) => {
  const restore = stubDodo();
  t.after(restore);
  const [row] = await replay([
    ["pro", "active", "2026-11-01T00:00:00.000Z"],
    ["pro", "renewed", "2026-12-01T00:00:00.000Z"],
    ["pro", "on_hold", "2026-11-01T00:00:00.000Z"]
  ]);
  assert.deepEqual(row, { status: "active", revoked_at: null, current_period_end: "2026-12-01T00:00:00.000Z" });
});

test("an on-hold for the current period still pauses the plan", async (t) => {
  const restore = stubDodo();
  t.after(restore);
  const [row] = await replay([
    ["pro", "active", "2026-11-01T00:00:00.000Z"],
    ["pro", "on_hold", "2026-11-01T00:00:00.000Z"]
  ]);
  assert.equal(row.status, "on_hold");
  assert.ok(row.revoked_at);
});

test("a late event never moves the paid-until date backwards", async (t) => {
  const restore = stubDodo();
  t.after(restore);
  const [row] = await replay([
    ["pro", "renewed", "2026-12-01T00:00:00.000Z"],
    ["pro", "active", "2026-11-01T00:00:00.000Z"]
  ]);
  assert.equal(row.status, "active");
  assert.equal(row.current_period_end, "2026-12-01T00:00:00.000Z");
});
