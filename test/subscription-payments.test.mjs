import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import test from "node:test";
import { app } from "../worker/index.js";
import { createTestD1 } from "./support/d1.mjs";

const ORIGIN = "https://seofixkit.com";
const ctx = { waitUntil() {}, passThroughOnException() {} };
const ENV = {
  DODO_SEOFIXKIT_API_KEY: "key",
  DODO_SEOFIXKIT_ENVIRONMENT: "test_mode",
  DODO_SEOFIXKIT_PRODUCT_MONITORING_ID: "pdt_pro",
  DODO_SEOFIXKIT_PRODUCT_MONITORING_ANNUAL_ID: "pdt_pro_year"
};
const now = new Date().toISOString();

function plan(db, owner, subscription, productId = "pdt_pro") {
  db.insert("offer_entitlements", {
    id: `ent-${subscription}`,
    owner_email: owner,
    offer_key: "proof_monitoring",
    status: "active",
    source: "dodo_subscription",
    provider: "dodo",
    product_id: productId,
    subscription_id: subscription,
    created_at: now,
    updated_at: now,
    revoked_at: null
  });
}

function signIn(db, email) {
  const token = randomBytes(32).toString("hex");
  db.insert("beta_sessions", {
    token_hash: createHash("sha256").update(token).digest("hex"),
    owner_email: email,
    created_at: now,
    expires_at: new Date(Date.now() + 86_400_000).toISOString(),
    last_seen_at: now,
    access_mode: "self-serve"
  });
  return token;
}

function stubFetch(handler) {
  const calls = [];
  const original = globalThis.fetch;
  globalThis.fetch = async (url, init = {}) => {
    calls.push({ url: String(url), method: init.method || "GET" });
    return handler(String(url));
  };
  return { calls, restore: () => (globalThis.fetch = original) };
}

const get = (db, path, session, env = ENV) =>
  app.fetch(
    new Request(`${ORIGIN}${path}`, { headers: { cookie: `sfk_beta_session=${session}`, origin: ORIGIN } }),
    { WAITLIST_DB: db, ...env },
    ctx
  );

const PAYMENTS = {
  items: [
    {
      payment_id: "pay_1",
      status: "succeeded",
      created_at: "2026-11-02T10:00:00Z",
      total_amount: 4900,
      currency: "USD"
    },
    {
      payment_id: "pay_2",
      status: "succeeded",
      created_at: "2026-12-02T10:00:00Z",
      total_amount: 4900,
      currency: "USD"
    },
    { payment_id: "pay_3", status: "failed", created_at: "2026-12-01T10:00:00Z", total_amount: 4900, currency: "USD" },
    {
      payment_id: "pay_4",
      status: "succeeded",
      refund_status: "partial",
      created_at: "2026-10-02T10:00:00Z",
      total_amount: 4900,
      currency: "USD"
    }
  ]
};

test("a Pro customer sees their subscription payments from Dodo, newest first, with a receipt link", async () => {
  const db = createTestD1();
  plan(db, "pro@acme.dev", "sub_pro");
  const session = signIn(db, "pro@acme.dev");
  const dodo = stubFetch(() => Response.json(PAYMENTS));
  try {
    const body = await (await get(db, "/api/billing/subscription-payments", session)).json();
    assert.equal(body.ok, true);
    assert.equal(body.unavailable, false);
    assert.deepEqual(
      body.payments.map(({ id, name, amount, refund }) => [id, name, amount, refund]),
      [
        ["pay_2", "Pro, monthly", "$49.00", ""],
        ["pay_1", "Pro, monthly", "$49.00", ""],
        ["pay_4", "Pro, monthly", "$49.00", "partially_refunded"]
      ]
    );
    assert.equal(body.payments[0].receiptPath, "/api/billing/receipts/pay_2");
    assert.equal(dodo.calls.length, 1);
    assert.match(dodo.calls[0].url, /\/payments\?subscription_id=sub_pro&page_size=50$/);
    assert.equal(dodo.calls[0].method, "GET");
  } finally {
    dodo.restore();
  }
});

test("a yearly plan is named as yearly", async () => {
  const db = createTestD1();
  plan(db, "year@acme.dev", "sub_year", "pdt_pro_year");
  const session = signIn(db, "year@acme.dev");
  const dodo = stubFetch(() => Response.json({ items: [PAYMENTS.items[0]] }));
  try {
    const body = await (await get(db, "/api/billing/subscription-payments", session)).json();
    assert.equal(body.payments[0].name, "Pro, yearly");
  } finally {
    dodo.restore();
  }
});

test("when Dodo is down the answer says payments are unavailable instead of failing", async () => {
  const db = createTestD1();
  plan(db, "down@acme.dev", "sub_down");
  const session = signIn(db, "down@acme.dev");
  const dodo = stubFetch(() => new Response("nope", { status: 503 }));
  try {
    const response = await get(db, "/api/billing/subscription-payments", session);
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { ok: true, payments: [], unavailable: true });
  } finally {
    dodo.restore();
  }
});

test("a customer without a subscription gets no payments and Dodo is not called", async () => {
  const db = createTestD1();
  const session = signIn(db, "free@acme.dev");
  const dodo = stubFetch(() => Response.json(PAYMENTS));
  try {
    const body = await (await get(db, "/api/billing/subscription-payments", session)).json();
    assert.deepEqual(body, { ok: true, payments: [], unavailable: false });
    assert.equal(dodo.calls.length, 0);
  } finally {
    dodo.restore();
  }
});

test("a receipt is served only for a payment on the customer's own subscription", async () => {
  const db = createTestD1();
  plan(db, "pro@acme.dev", "sub_pro");
  const session = signIn(db, "pro@acme.dev");
  const dodo = stubFetch((url) => {
    if (url.endsWith("/invoices/payments/pay_mine"))
      return new Response("%PDF-1.4", { headers: { "content-type": "application/pdf" } });
    if (url.endsWith("/payments/pay_mine")) return Response.json({ subscription_id: "sub_pro" });
    if (url.endsWith("/payments/pay_theirs")) return Response.json({ subscription_id: "sub_other" });
    return new Response("{}", { status: 404 });
  });
  try {
    const mine = await get(db, "/api/billing/receipts/pay_mine", session);
    assert.equal(mine.status, 200);
    assert.equal(mine.headers.get("content-type"), "application/pdf");
    assert.match(mine.headers.get("content-disposition"), /receipt-pay_mine\.pdf/);
    assert.equal(await mine.text(), "%PDF-1.4");
    const theirs = await get(db, "/api/billing/receipts/pay_theirs", session);
    assert.equal(theirs.status, 404);
    assert.ok(!dodo.calls.some((call) => call.url.endsWith("/invoices/payments/pay_theirs")));
    assert.equal((await get(db, "/api/billing/receipts/%ZZ", session)).status, 404);
    assert.ok(dodo.calls.every((call) => call.method === "GET"));
  } finally {
    dodo.restore();
  }
});
