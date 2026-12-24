import assert from "node:assert/strict";
import { createHmac, randomBytes } from "node:crypto";
import test from "node:test";
import { app } from "../worker/index.js";
import { sendDailyOpsDigest } from "../worker/routes/admin.js";
import { sha256Hex } from "../worker/lib/security.js";
import { createTestD1 } from "./support/d1.mjs";
const ORIGIN = "https://seofixkit.com";
const OWNER = "owner@example.com";
const REPORT_ID = "example-com-report-1";
const WEBHOOK_SECRET = `whsec_${randomBytes(24).toString("base64")}`;
const DODO_CHECKOUT_URL = "https://test.dodopayments.com/session/cs_test_1";

const BASE_ENV = {
  DODO_SEOFIXKIT_API_KEY: "dodo-test-key",
  DODO_SEOFIXKIT_PRODUCT_FIX_PACK_ID: "pdt_fix_pack",
  DODO_SEOFIXKIT_PRODUCT_MONITORING_ID: "pdt_monitoring",
  DODO_SEOFIXKIT_BRAND_ID: "brand-1",
  DODO_SEOFIXKIT_ENVIRONMENT: "test",
  DODO_SEOFIXKIT_WEBHOOK_SECRET: WEBHOOK_SECRET
};

function createWorld(envOverrides = {}) {
  const db = createTestD1();
  const env = { ...BASE_ENV, WAITLIST_DB: db };
  for (const [key, value] of Object.entries(envOverrides)) {
    if (value === undefined) delete env[key];
    else env[key] = value;
  }
  return { db, env };
}

async function withDodo(
  callback,
  { checkoutUrl = DODO_CHECKOUT_URL, sessionId = "cs_test_1", checkoutResponse = null } = {}
) {
  const calls = [];
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (input, options = {}) => {
    const url = String(input instanceof Request ? input.url : input);
    const call = {
      url,
      method: options.method || "GET",
      headers: new Headers(options.headers || {}),
      body: options.body ? JSON.parse(options.body) : null
    };
    calls.push(call);
    if (url === "https://test.dodopayments.com/checkouts/preview") {
      return Response.json({ display_price: "$99.00", currency: "USD", total_amount: 9900 });
    }
    if (url === "https://test.dodopayments.com/checkouts") {
      if (checkoutResponse) return checkoutResponse();
      return Response.json({ checkout_url: checkoutUrl, session_id: sessionId });
    }
    return new Response("unexpected outgoing request", { status: 599 });
  };
  let result;
  try {
    result = await callback(calls);
  } finally {
    globalThis.fetch = originalFetch;
  }
  const unexpected = calls.filter((call) => !call.url.startsWith("https://test.dodopayments.com/"));
  assert.deepEqual(
    unexpected.map((call) => call.url),
    [],
    "only Dodo is called"
  );
  return result;
}

function dodoCheckoutCalls(calls) {
  return calls.filter((call) => call.url === "https://test.dodopayments.com/checkouts");
}

async function send(env, request) {
  const pending = [];
  const ctx = {
    waitUntil(promise) {
      pending.push(promise);
    },
    passThroughOnException() {}
  };
  const response = await app.fetch(request, env, ctx);
  await Promise.allSettled(pending);
  const text = await response.text();
  let body;
  try {
    body = JSON.parse(text);
  } catch {
    body = text;
  }
  return { status: response.status, body };
}

function apiRequest(path, { method = "GET", token = "", body, country = "" } = {}) {
  const headers = {};
  if (token) headers["x-beta-session"] = token;
  if (country) headers["cf-ipcountry"] = country;
  if (body !== undefined) headers["content-type"] = "application/json";
  return new Request(`${ORIGIN}${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body)
  });
}

function signWebhook(webhookId, timestamp, body, secret) {
  const key = Buffer.from(String(secret).replace(/^whsec_/, ""), "base64");
  return `v1,${createHmac("sha256", key).update(`${webhookId}.${timestamp}.${body}`).digest("base64")}`;
}

function webhookRequest(payload, webhookId, options = {}) {
  const body = JSON.stringify(payload);
  const timestamp = String(options.timestamp ?? Math.floor(Date.now() / 1000));
  const headers = {
    "content-type": "application/json",
    "webhook-id": webhookId,
    "webhook-timestamp": timestamp
  };
  if (options.signed !== false) {
    headers["webhook-signature"] = signWebhook(webhookId, timestamp, body, options.secret ?? WEBHOOK_SECRET);
  }
  return new Request(`${ORIGIN}/api/webhooks/dodo`, { method: "POST", headers, body });
}

async function arrangeOwnerSession(db, email = OWNER) {
  const token = `session-${randomBytes(16).toString("hex")}`;
  const now = new Date().toISOString();
  db.insert("beta_sessions", {
    token_hash: await sha256Hex(token),
    owner_email: email,
    access_mode: "founder-override",
    created_at: now,
    last_seen_at: now,
    expires_at: new Date(Date.now() + 60 * 60 * 1000).toISOString()
  });
  return token;
}

function arrangeSavedReport(db, email = OWNER) {
  const now = new Date().toISOString();
  const report = {
    id: REPORT_ID,
    url: "https://example.com/",
    score: 81,
    summary: { totalFindings: 1 },
    findings: [
      {
        id: "issue-1",
        severity: "critical",
        title: "Missing title",
        pageUrl: "https://example.com/",
        evidence: "Rendered title is missing.",
        fix: "Add a descriptive title.",
        confidence: "verified",
        source: "rendered"
      }
    ],
    repairPlan: []
  };
  db.insert("audit_reports", {
    id: REPORT_ID,
    url: "https://example.com/",
    origin: "https://example.com",
    target_host: "example.com",
    owner_email: email,
    score: 81,
    summary_json: JSON.stringify(report.summary),
    report_json: JSON.stringify(report),
    created_at: now,
    updated_at: now,
    expires_at: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString()
  });
}

function arrangeVerifiedSite(db, email = OWNER, host = "example.com") {
  const now = new Date().toISOString();
  db.insert("site_claims", {
    id: "site-claim-1",
    owner_email: email,
    host,
    verification_token: "verify-token",
    status: "verified",
    verification_method: "meta",
    created_at: now,
    updated_at: now,
    verified_at: now
  });
}

async function startFixPackCheckout(world, token) {
  const { body } = await withDodo(() =>
    send(world.env, apiRequest("/api/beta/fix-request", { method: "POST", token, body: { reportId: REPORT_ID } }))
  );
  assert.equal(body.mode, "checkout", JSON.stringify(body));
  return fixRequestRow(world.db);
}

function fixRequestRow(db) {
  const rows = db.rows("SELECT * FROM fix_requests WHERE report_id = ?", REPORT_ID);
  assert.equal(rows.length, 1, "exactly one fix request for the report");
  return rows[0];
}

function queueItem(db) {
  return db.rows("SELECT * FROM repair_queue_items WHERE report_id = ?", REPORT_ID)[0];
}

function paymentData(fixRequest, item, overrides = {}) {
  return {
    payment_id: "pay_1",
    checkout_session_id: fixRequest.checkout_session_id,
    status: "succeeded",
    total_amount: 9900,
    currency: "USD",
    brand_id: "brand-1",
    customer: { email: OWNER },
    product_cart: [{ product_id: "pdt_fix_pack", quantity: 1 }],
    metadata: {
      product_key: "seofixkit_fix_pack",
      fix_request_id: fixRequest.id,
      report_id: REPORT_ID,
      repair_issue_id: item.issue_id,
      repair_queue_item_id: item.id,
      repair_title: item.title
    },
    ...overrides
  };
}

function subscriptionData(overrides = {}) {
  return {
    subscription_id: "sub_1",
    status: "active",
    brand_id: "brand-1",
    customer: { email: OWNER },
    product_cart: [{ product_id: "pdt_monitoring", quantity: 1 }],
    current_period_start: "2026-10-01T00:00:00.000Z",
    current_period_end: "2026-11-01T00:00:00.000Z",
    metadata: {
      product_key: "seofixkit_proof_monitoring",
      offer_key: "proof_monitoring",
      owner_email: OWNER,
      target_host: "example.com",
      site_claim_id: "site-claim-1",
      audit_schedule_id: ""
    },
    ...overrides
  };
}

function databaseSnapshot(db, { except = [] } = {}) {
  const tables = db
    .rows(
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name != 'api_latency' ORDER BY name"
    )
    .filter((row) => !except.includes(row.name))
    .map((row) => row.name);
  return Object.fromEntries(tables.map((table) => [table, db.rows(`SELECT * FROM "${table}" ORDER BY rowid`)]));
}

function paymentState(db) {
  return {
    fixRequests: db.rows("SELECT * FROM fix_requests ORDER BY id"),
    fixRequestEvents: db.rows("SELECT * FROM fix_request_events ORDER BY created_at, id"),
    webhookEvents: db.rows("SELECT * FROM dodo_webhook_events ORDER BY webhook_id"),
    entitlements: db.rows("SELECT * FROM offer_entitlements ORDER BY id"),
    entitlementEvents: db.rows("SELECT * FROM offer_entitlement_events ORDER BY created_at, id")
  };
}

test("logged-in owner starts Fix Pack checkout from a saved report", async () => {
  const world = createWorld();
  const token = await arrangeOwnerSession(world.db);
  arrangeSavedReport(world.db);

  const { response, calls } = await withDodo(async (calls) => ({
    response: await send(
      world.env,
      apiRequest("/api/beta/fix-request", {
        method: "POST",
        token,
        body: { reportId: REPORT_ID, note: "Title first." }
      })
    ),
    calls
  }));

  assert.equal(response.status, 200, JSON.stringify(response.body));
  assert.equal(response.body.ok, true);
  assert.equal(response.body.mode, "checkout");
  assert.equal(response.body.checkoutUrl, DODO_CHECKOUT_URL);
  assert.equal(response.body.request.status, "checkout_created");

  const fixRequest = fixRequestRow(world.db);
  const item = queueItem(world.db);
  assert.equal(fixRequest.owner_email, OWNER);
  assert.equal(fixRequest.target_host, "example.com");
  assert.equal(fixRequest.status, "checkout_created");
  assert.equal(fixRequest.checkout_session_id, "cs_test_1");
  assert.equal(fixRequest.checkout_url, DODO_CHECKOUT_URL);
  assert.equal(fixRequest.product_id, "pdt_fix_pack");
  assert.equal(fixRequest.note, "Title first.");
  assert.equal(fixRequest.paid_at, null);
  assert.equal(response.body.request.id, fixRequest.id);
  assert.equal(response.body.selectedRepair.queueItemId, item.id);
  assert.equal(item.issue_id, "issue-1");

  const checkouts = dodoCheckoutCalls(calls);
  assert.equal(checkouts.length, 1);
  const [checkout] = checkouts;
  assert.equal(checkout.method, "POST");
  assert.equal(checkout.headers.get("authorization"), "Bearer dodo-test-key");
  assert.deepEqual(checkout.body.product_cart, [{ product_id: "pdt_fix_pack", quantity: 1 }]);
  assert.deepEqual(checkout.body.customer, { email: OWNER });
  assert.equal(checkout.body.metadata.product_key, "seofixkit_fix_pack");
  assert.equal(checkout.body.metadata.fix_request_id, fixRequest.id);
  assert.equal(checkout.body.metadata.report_id, REPORT_ID);
  assert.equal(checkout.body.metadata.target_host, "example.com");
  assert.equal(checkout.body.metadata.repair_issue_id, "issue-1");
  assert.equal(checkout.body.metadata.repair_queue_item_id, item.id);
  const returnUrl = new URL(checkout.body.return_url);
  assert.equal(returnUrl.origin, ORIGIN);
  assert.equal(returnUrl.pathname, `/beta/reports/${REPORT_ID}`);
  assert.equal(returnUrl.searchParams.get("fixRequestId"), fixRequest.id);

  const events = world.db.rows(
    "SELECT event, to_status FROM fix_request_events WHERE fix_request_id = ?",
    fixRequest.id
  );
  assert.deepEqual(events, [{ event: "created", to_status: "new" }]);
});

test("a Dodo checkout error shows the customer a plain message and its code, never Dodo's own wording", async () => {
  const world = createWorld();
  const token = await arrangeOwnerSession(world.db);
  arrangeSavedReport(world.db);
  const logged = [];
  const originalError = console.error;
  console.error = (...args) => logged.push(args.join(" "));
  let response;
  try {
    response = await withDodo(
      () =>
        send(world.env, apiRequest("/api/beta/fix-request", { method: "POST", token, body: { reportId: REPORT_ID } })),
      {
        checkoutResponse: () =>
          Response.json(
            { code: "INVALID_REQUEST", message: "product pdt_fix_pack is archived for brand-1" },
            { status: 422 }
          )
      }
    );
  } finally {
    console.error = originalError;
  }
  assert.equal(response.status, 503);
  assert.equal(response.body.code, "INVALID_REQUEST");
  assert.equal(response.body.error, "Checkout could not be started. Try again in a minute.");
  assert.doesNotMatch(JSON.stringify(response.body), /archived|brand-1/);
  assert.ok(
    logged.some((line) => line.includes("product pdt_fix_pack is archived")),
    "the provider message is logged"
  );
});

test("a Dodo checkout that fails with an empty body still logs its status for support", async () => {
  const world = createWorld();
  const token = await arrangeOwnerSession(world.db);
  arrangeSavedReport(world.db);
  const logged = [];
  const originalError = console.error;
  console.error = (...args) => logged.push(args.join(" "));
  let response;
  try {
    response = await withDodo(
      () =>
        send(world.env, apiRequest("/api/beta/fix-request", { method: "POST", token, body: { reportId: REPORT_ID } })),
      { checkoutResponse: () => new Response("", { status: 502 }) }
    );
  } finally {
    console.error = originalError;
  }
  assert.equal(response.body.error, "Checkout could not be started. Try again in a minute.");
  assert.ok(
    logged.some((line) => line.startsWith("Dodo request failed 502")),
    "the status is logged even without a provider message"
  );
});

test("signed payment.succeeded marks the fix request paid, and a replay is deduped", async () => {
  const world = createWorld();
  const token = await arrangeOwnerSession(world.db);
  arrangeSavedReport(world.db);
  const fixRequest = await startFixPackCheckout(world, token);
  const payload = { type: "payment.succeeded", data: paymentData(fixRequest, queueItem(world.db)) };

  const first = await withDodo(() => send(world.env, webhookRequest(payload, "wh_paid_1")));
  assert.equal(first.status, 200, JSON.stringify(first.body));
  assert.equal(first.body.received, true);
  assert.equal(first.body.status, "processed");
  assert.equal(first.body.paid, true);
  assert.equal(first.body.fixRequestId, fixRequest.id);

  const paid = fixRequestRow(world.db);
  assert.equal(paid.status, "paid");
  assert.equal(paid.payment_id, "pay_1");
  assert.equal(paid.payment_amount, 9900);
  assert.equal(paid.payment_currency, "USD");
  assert.equal(paid.payment_customer_email, OWNER);
  assert.equal(paid.dodo_brand_id, "brand-1");
  assert.ok(paid.paid_at);
  assert.ok(paid.due_at > paid.paid_at);

  const ledger = world.db.rows("SELECT * FROM dodo_webhook_events");
  assert.equal(ledger.length, 1);
  assert.equal(ledger[0].webhook_id, "wh_paid_1");
  assert.equal(ledger[0].event_type, "payment.succeeded");
  assert.equal(ledger[0].status, "processed");
  assert.equal(ledger[0].payment_id, "pay_1");
  assert.equal(ledger[0].fix_request_id, fixRequest.id);
  const paidEvents = world.db.rows(
    "SELECT * FROM fix_request_events WHERE fix_request_id = ? AND event = 'payment_succeeded'",
    fixRequest.id
  );
  assert.equal(paidEvents.length, 1);

  const before = paymentState(world.db);
  const replay = await withDodo(() => send(world.env, webhookRequest(payload, "wh_paid_1")));
  assert.equal(replay.status, 200);
  assert.equal(replay.body.received, true);
  assert.equal(replay.body.duplicate, true);
  assert.deepEqual(paymentState(world.db), before, "replay changed nothing");
  const changed = await withDodo(() =>
    send(world.env, webhookRequest({ ...payload, data: { ...payload.data, total_amount: 1 } }, "wh_paid_1"))
  );
  assert.equal(changed.status, 409, "a reused webhook id with another body is refused, not a server error");
  assert.equal(
    world.db.rows("SELECT status FROM dodo_webhook_events")[0].status,
    "processed",
    "the ledger row is kept"
  );
  assert.deepEqual(paymentState(world.db), before);

  const { response, calls } = await withDodo(async (calls) => ({
    response: await send(
      world.env,
      apiRequest("/api/beta/fix-request", { method: "POST", token, body: { reportId: REPORT_ID } })
    ),
    calls
  }));
  assert.equal(response.status, 200);
  assert.equal(response.body.mode, "paid");
  assert.equal(response.body.checkoutUrl, undefined);
  assert.equal(dodoCheckoutCalls(calls).length, 0);
});

test("unsigned, wrong-secret and stale webhooks are rejected, counted by reason without their payload, and change nothing else", async () => {
  const world = createWorld();
  const token = await arrangeOwnerSession(world.db);
  arrangeSavedReport(world.db);
  const fixRequest = await startFixPackCheckout(world, token);
  const payload = { type: "payment.succeeded", data: paymentData(fixRequest, queueItem(world.db)) };

  const scenarios = [
    ["unsigned", webhookRequest(payload, "wh_unsigned", { signed: false })],
    [
      "wrong secret",
      webhookRequest(payload, "wh_wrong_secret", { secret: `whsec_${randomBytes(24).toString("base64")}` })
    ],
    ["stale timestamp", webhookRequest(payload, "wh_stale", { timestamp: Math.floor(Date.now() / 1000) - 60 * 60 })],
    ["future timestamp", webhookRequest(payload, "wh_future", { timestamp: Math.floor(Date.now() / 1000) + 60 * 60 })]
  ];
  const except = ["dodo_webhook_rejections"];
  for (const [label, request] of scenarios) {
    const before = databaseSnapshot(world.db, { except });
    const response = await withDodo(() => send(world.env, request));
    assert.equal(response.status, 400, label);
    assert.equal(response.body.error, "Invalid signature.", label);
    assert.deepEqual(databaseSnapshot(world.db, { except }), before, `${label}: database changed`);
  }
  assert.equal(fixRequestRow(world.db).status, "checkout_created");

  const signed = webhookRequest(payload, "wh_tampered");
  const tampered = new Request(signed.url, {
    method: "POST",
    headers: signed.headers,
    body: JSON.stringify({ ...payload, data: { ...payload.data, total_amount: 1 } })
  });
  const before = databaseSnapshot(world.db, { except });
  const response = await withDodo(() => send(world.env, tampered));
  assert.equal(response.status, 400);
  assert.deepEqual(databaseSnapshot(world.db, { except }), before);

  const counted = world.db.rows(
    "SELECT reason, SUM(count) AS count FROM dodo_webhook_rejections GROUP BY reason ORDER BY reason"
  );
  assert.deepEqual(counted, [
    { reason: "bad_signature", count: 2 },
    { reason: "missing_headers", count: 1 },
    { reason: "stale_timestamp", count: 2 }
  ]);
  const stored = JSON.stringify(world.db.rows("SELECT * FROM dodo_webhook_rejections"));
  assert.doesNotMatch(stored, /pay_1|owner@example\.com|v1,/, "no payload or signature is stored");
});

test("Pro: checkout, activation once, cancellation, and billing summary", async () => {
  const world = createWorld();
  const token = await arrangeOwnerSession(world.db);
  arrangeVerifiedSite(world.db);

  const { response: checkout, calls } = await withDodo(
    async (calls) => ({
      response: await send(world.env, apiRequest("/api/beta/monitoring-checkout", { method: "POST", token, body: {} })),
      calls
    }),
    { sessionId: "cs_monitoring_1" }
  );
  assert.equal(checkout.status, 200, JSON.stringify(checkout.body));
  assert.equal(checkout.body.mode, "checkout");
  assert.equal(checkout.body.checkoutUrl, DODO_CHECKOUT_URL);
  assert.equal(checkout.body.target.targetHost, "example.com");
  const monitoringCheckouts = dodoCheckoutCalls(calls);
  assert.equal(monitoringCheckouts.length, 1);
  assert.deepEqual(monitoringCheckouts[0].body.product_cart, [{ product_id: "pdt_monitoring", quantity: 1 }]);
  assert.deepEqual(monitoringCheckouts[0].body.metadata, {
    product_key: "seofixkit_proof_monitoring",
    offer_key: "proof_monitoring",
    owner_email: OWNER,
    target_host: "example.com",
    site_claim_id: "site-claim-1",
    audit_schedule_id: "",
    trial_days: "7"
  });
  assert.equal(world.db.rows("SELECT id FROM offer_entitlements").length, 0, "no access before the webhook");

  const beforeSummary = await withDodo(() => send(world.env, apiRequest("/api/billing/summary", { token })));
  assert.equal(beforeSummary.status, 200);
  assert.notEqual(beforeSummary.body.monitoring.status, "active");
  assert.deepEqual(beforeSummary.body.subscriptions, []);
  assert.equal(beforeSummary.body.subscriptionState.status, "available");

  const active = { type: "subscription.active", data: subscriptionData() };
  const activated = await withDodo(() => send(world.env, webhookRequest(active, "wh_sub_active")));
  assert.equal(activated.status, 200, JSON.stringify(activated.body));
  assert.equal(activated.body.status, "processed");
  assert.equal(activated.body.entitlementStatus, "active");
  const replay = await withDodo(() => send(world.env, webhookRequest(active, "wh_sub_active")));
  assert.equal(replay.body.duplicate, true);
  const renewed = await withDodo(() =>
    send(world.env, webhookRequest({ type: "subscription.renewed", data: subscriptionData() }, "wh_sub_renewed"))
  );
  assert.equal(renewed.status, 200);

  const entitlements = world.db.rows("SELECT * FROM offer_entitlements");
  assert.equal(entitlements.length, 1);
  assert.equal(entitlements[0].owner_email, OWNER);
  assert.equal(entitlements[0].offer_key, "proof_monitoring");
  assert.equal(entitlements[0].status, "active");
  assert.equal(entitlements[0].provider, "dodo");
  assert.equal(entitlements[0].product_id, "pdt_monitoring");
  assert.equal(entitlements[0].subscription_id, "sub_1");
  assert.equal(entitlements[0].current_period_end, "2026-11-01T00:00:00.000Z");
  assert.equal(entitlements[0].revoked_at, null);

  const activeSummary = await withDodo(() => send(world.env, apiRequest("/api/billing/summary", { token })));
  assert.equal(activeSummary.body.monitoring.status, "active");
  assert.equal(activeSummary.body.subscriptionState.status, "active");
  assert.equal(activeSummary.body.subscriptions.length, 1);
  assert.equal(activeSummary.body.subscriptions[0].offerKey, "proof_monitoring");
  assert.equal(activeSummary.body.subscriptions[0].currentPeriodEnd, "2026-11-01T00:00:00.000Z");

  const { response: again, calls: againCalls } = await withDodo(async (calls) => ({
    response: await send(world.env, apiRequest("/api/beta/monitoring-checkout", { method: "POST", token, body: {} })),
    calls
  }));
  assert.equal(again.status, 200);
  assert.equal(again.body.mode, "active");
  assert.equal(again.body.checkoutAvailable, false);
  assert.equal(dodoCheckoutCalls(againCalls).length, 0);

  const cancelled = { type: "subscription.cancelled", data: subscriptionData({ status: "cancelled" }) };
  const revoked = await withDodo(() => send(world.env, webhookRequest(cancelled, "wh_sub_cancelled")));
  assert.equal(revoked.status, 200, JSON.stringify(revoked.body));
  assert.equal(revoked.body.entitlementStatus, "cancelled");
  const afterCancel = world.db.rows("SELECT * FROM offer_entitlements");
  assert.equal(afterCancel.length, 1);
  assert.equal(afterCancel[0].status, "cancelled");
  assert.ok(afterCancel[0].revoked_at);

  const cancelledSummary = await withDodo(() => send(world.env, apiRequest("/api/billing/summary", { token })));
  assert.notEqual(cancelledSummary.body.monitoring.status, "active");
  assert.deepEqual(cancelledSummary.body.subscriptions, []);

  const stale = await withDodo(() =>
    send(world.env, webhookRequest({ type: "subscription.active", data: subscriptionData() }, "wh_sub_active_late"))
  );
  assert.equal(stale.status, 200);
  assert.equal(world.db.rows("SELECT status FROM offer_entitlements")[0].status, "cancelled");

  const events = world.db.rows("SELECT event FROM offer_entitlement_events WHERE owner_email = ?", OWNER);
  assert.ok(events.some((row) => row.event === "subscription_active"));
  assert.ok(events.some((row) => row.event === "subscription_inactive"));
});

test("the daily digest reports last week's sales and the Fix Packs kept, leaving out test orders", async () => {
  const db = createTestD1();
  const now = new Date().toISOString();
  const order = (id, extra) =>
    db.seed("fix_requests", {
      id,
      report_id: id,
      created_at: now,
      updated_at: now,
      checkout_created_at: now,
      ...extra
    });
  order("kept", { payment_amount: 9900, paid_at: now, delivered_at: now });
  order("refunded", { payment_amount: 9900, paid_at: now, delivered_at: now, refunded_at: now });
  order("unpaid", {});
  order("test-order", { is_test: 1, payment_amount: 9900, paid_at: now, delivered_at: now });
  const sent = [];
  await sendDailyOpsDigest({
    WAITLIST_DB: db,
    SEOFIXKIT_ADMIN_EMAIL: "founder@example.com",
    SEOFIXKIT_EMAIL_FROM: "hello@example.com",
    EMAIL: { send: async (message) => sent.push(message) }
  });
  assert.equal(sent.length, 1);
  assert.match(sent[0].text, /Fix Pack checkouts: 3 started, 2 paid/);
  assert.match(sent[0].text, /Fix Packs delivered and kept: 1 in the last 7 days, 1 all time/);
});

test("Pro yearly: refused until its product is set, then checks out and activates on the yearly product", async () => {
  const closed = createWorld();
  const closedToken = await arrangeOwnerSession(closed.db);
  arrangeVerifiedSite(closed.db);
  const refused = await withDodo(() =>
    send(
      closed.env,
      apiRequest("/api/beta/monitoring-checkout", { method: "POST", token: closedToken, body: { interval: "year" } })
    )
  );
  assert.equal(refused.status, 409);
  assert.equal(refused.body.code, "ANNUAL_BILLING_UNAVAILABLE");

  const world = createWorld({ DODO_SEOFIXKIT_PRODUCT_MONITORING_ANNUAL_ID: "pdt_monitoring_year" });
  const token = await arrangeOwnerSession(world.db);
  arrangeVerifiedSite(world.db);
  const yearly = await withDodo(async (calls) => {
    const response = await send(
      world.env,
      apiRequest("/api/beta/monitoring-checkout", { method: "POST", token, body: { interval: "year" } })
    );
    return { response, calls };
  });
  assert.equal(yearly.response.status, 200, JSON.stringify(yearly.response.body));
  assert.deepEqual(dodoCheckoutCalls(yearly.calls)[0].body.product_cart, [
    { product_id: "pdt_monitoring_year", quantity: 1 }
  ]);
  const monthly = await withDodo(async (calls) => {
    const response = await send(
      world.env,
      apiRequest("/api/beta/monitoring-checkout", { method: "POST", token, body: {} })
    );
    return { response, calls };
  });
  assert.equal(monthly.response.status, 200);
  assert.deepEqual(
    dodoCheckoutCalls(monthly.calls)[0]?.body.product_cart,
    [{ product_id: "pdt_monitoring", quantity: 1 }],
    "a cached yearly checkout is not reused for monthly"
  );

  const summary = await withDodo(() => send(world.env, apiRequest("/api/billing/summary", { token })));
  assert.equal(summary.body.provider.annualReady.proof_monitoring, true);

  const active = {
    type: "subscription.active",
    data: subscriptionData({ product_cart: [{ product_id: "pdt_monitoring_year", quantity: 1 }] })
  };
  const activated = await withDodo(() => send(world.env, webhookRequest(active, "wh_sub_year")));
  assert.equal(activated.status, 200, JSON.stringify(activated.body));
  assert.equal(activated.body.entitlementStatus, "active");
  assert.equal(world.db.rows("SELECT product_id FROM offer_entitlements")[0].product_id, "pdt_monitoring_year");
});

test("the pricing page shows a yearly price and its saving only when Dodo returns a yearly product", async () => {
  const { annualOffer, publicPlans } = await import("../worker/lib/plan-pricing.js");
  const { pricingHtml } = await import("../worker/routes/pages.js");
  const monthly = { amountMinor: 9900, currency: "USD", price: "$99", cadence: "Per month" };
  const year = { amountMinor: 99000, currency: "USD", price: "$990", cadence: "Per year" };
  assert.deepEqual(annualOffer(monthly, year), { price: "$990", cadence: "Per year", perMonth: "$82.50", savePct: 17 });
  assert.equal(annualOffer(monthly, null), null);
  assert.equal(annualOffer(monthly, monthly), null);
  const recurring = (price, interval) => ({
    price: { type: "recurring_price", price, currency: "USD", payment_frequency_interval: interval }
  });
  const plans = publicPlans(
    { ...BASE_ENV, DODO_SEOFIXKIT_PRODUCT_MONITORING_ANNUAL_ID: "pdt_monitoring_year" },
    { products: { proof_monitoring: recurring(9900, "Month"), "proof_monitoring:year": recurring(99000, "Year") } }
  );
  const pro = plans.plans.find((plan) => plan.key === "proof_monitoring");
  assert.equal(pro.annual.price, "$990");
  assert.match(pricingHtml(ORIGIN, plans), /Or \$990 a year \(\$82\.50 a month\), 17% less than monthly\./);
});

const REGIONAL_ENV = {
  DODO_SEOFIXKIT_PRODUCT_FIX_PACK_T1_ID: "pdt_fix_pack_t1",
  DODO_SEOFIXKIT_PRODUCT_MONITORING_T2_ID: "pdt_monitoring_t2",
  DODO_SEOFIXKIT_PRODUCT_AGENCY_ID: "pdt_agency",
  DODO_SEOFIXKIT_PRODUCT_AGENCY_T2_ID: "pdt_agency_t2"
};

test("Regional Fix Pack: India checks out on the regional product with the country locked, and its payment unlocks", async () => {
  const world = createWorld(REGIONAL_ENV);
  const token = await arrangeOwnerSession(world.db);
  arrangeSavedReport(world.db);

  const { response, calls } = await withDodo(async (calls) => ({
    response: await send(
      world.env,
      apiRequest("/api/beta/fix-request", { method: "POST", token, country: "IN", body: { reportId: REPORT_ID } })
    ),
    calls
  }));
  assert.equal(response.status, 200, JSON.stringify(response.body));
  const preview = calls.find((call) => call.url.endsWith("/checkouts/preview"));
  assert.deepEqual(preview.body.product_cart, [{ product_id: "pdt_fix_pack_t1", quantity: 1 }]);
  const [checkout] = dodoCheckoutCalls(calls);
  assert.deepEqual(checkout.body.product_cart, [{ product_id: "pdt_fix_pack_t1", quantity: 1 }]);
  assert.deepEqual(checkout.body.billing_address, { country: "IN" });
  assert.deepEqual(checkout.body.feature_flags, { allow_discount_code: false, allow_customer_editing_country: false });
  const fixRequest = fixRequestRow(world.db);
  assert.equal(fixRequest.product_id, "pdt_fix_pack_t1");

  const payload = {
    type: "payment.succeeded",
    data: paymentData(fixRequest, queueItem(world.db), {
      total_amount: 3900,
      product_cart: [{ product_id: "pdt_fix_pack_t1", quantity: 1 }]
    })
  };
  const paid = await withDodo(() => send(world.env, webhookRequest(payload, "wh_paid_regional")));
  assert.equal(paid.status, 200, JSON.stringify(paid.body));
  assert.equal(paid.body.paid, true);
  assert.equal(fixRequestRow(world.db).status, "paid");
});

test("Regional Fix Pack: a payment on an unset or other plan's regional product does not unlock", async () => {
  for (const productId of ["pdt_fix_pack_t2", "pdt_monitoring_t2", "pdt_unknown"]) {
    const world = createWorld(REGIONAL_ENV);
    const token = await arrangeOwnerSession(world.db);
    arrangeSavedReport(world.db);
    const fixRequest = await startFixPackCheckout(world, token);
    const payload = {
      type: "payment.succeeded",
      data: paymentData(fixRequest, queueItem(world.db), { product_cart: [{ product_id: productId, quantity: 1 }] })
    };
    const result = await withDodo(() => send(world.env, webhookRequest(payload, `wh_${productId}`)));
    assert.notEqual(result.body.paid, true, productId);
    assert.notEqual(fixRequestRow(world.db).status, "paid", productId);
    const rejected = world.db.rows(
      "SELECT reason FROM fix_request_events WHERE fix_request_id = ? AND event = 'payment_identity_rejected'",
      fixRequest.id
    );
    assert.deepEqual(
      rejected.map((row) => row.reason),
      ["product_mismatch"],
      productId
    );
  }
});

test("Regional Fix Pack: outside a priced region, or with no regional product set, checkout is the normal product", async () => {
  for (const [country, overrides] of [
    ["US", REGIONAL_ENV],
    ["", REGIONAL_ENV],
    ["IN", {}]
  ]) {
    const world = createWorld(overrides);
    const token = await arrangeOwnerSession(world.db);
    arrangeSavedReport(world.db);
    const { calls } = await withDodo(async (calls) => ({
      response: await send(
        world.env,
        apiRequest("/api/beta/fix-request", { method: "POST", token, country, body: { reportId: REPORT_ID } })
      ),
      calls
    }));
    const [checkout] = dodoCheckoutCalls(calls);
    assert.deepEqual(checkout.body.product_cart, [{ product_id: "pdt_fix_pack", quantity: 1 }], country);
    assert.deepEqual(checkout.body.feature_flags, { allow_discount_code: false }, country);
    assert.equal(fixRequestRow(world.db).product_id, "pdt_fix_pack");
  }
});

test("Regional Pro and Agency: Brazil checks out on the regional products, and their subscriptions activate", async () => {
  const world = createWorld(REGIONAL_ENV);
  const token = await arrangeOwnerSession(world.db);
  arrangeVerifiedSite(world.db);
  const pro = await withDodo(async (calls) => ({
    response: await send(
      world.env,
      apiRequest("/api/beta/monitoring-checkout", { method: "POST", token, country: "BR", body: {} })
    ),
    calls
  }));
  assert.equal(pro.response.status, 200, JSON.stringify(pro.response.body));
  const [proCheckout] = dodoCheckoutCalls(pro.calls);
  assert.deepEqual(proCheckout.body.product_cart, [{ product_id: "pdt_monitoring_t2", quantity: 1 }]);
  assert.deepEqual(proCheckout.body.billing_address, { country: "BR" });
  assert.deepEqual(
    proCheckout.body.subscription_data,
    { trial_period_days: 7 },
    "a first Pro plan starts with the trial"
  );
  assert.equal(proCheckout.body.metadata.trial_days, "7");
  assert.match(pro.response.body.message, /7-day free trial/);
  assert.equal(proCheckout.body.feature_flags.allow_customer_editing_country, false);

  const agency = await withDodo(async (calls) => ({
    response: await send(
      world.env,
      apiRequest("/api/beta/agency-checkout", { method: "POST", token, country: "BR", body: {} })
    ),
    calls
  }));
  assert.equal(agency.response.status, 200, JSON.stringify(agency.response.body));
  const [agencyCheckout] = dodoCheckoutCalls(agency.calls);
  assert.deepEqual(agencyCheckout.body.product_cart, [{ product_id: "pdt_agency_t2", quantity: 1 }]);
  assert.equal(agencyCheckout.body.feature_flags.allow_customer_editing_country, false);

  const active = {
    type: "subscription.active",
    data: subscriptionData({ product_cart: [{ product_id: "pdt_monitoring_t2", quantity: 1 }] })
  };
  const activated = await withDodo(() => send(world.env, webhookRequest(active, "wh_sub_regional")));
  assert.equal(activated.status, 200, JSON.stringify(activated.body));
  assert.equal(activated.body.entitlementStatus, "active");
  assert.equal(world.db.rows("SELECT product_id FROM offer_entitlements")[0].product_id, "pdt_monitoring_t2");
});

test("Regional Pro: a subscription on another plan's regional product is refused", async () => {
  const world = createWorld(REGIONAL_ENV);
  const wrong = {
    type: "subscription.active",
    data: subscriptionData({ product_cart: [{ product_id: "pdt_agency_t2", quantity: 1 }] })
  };
  const result = await withDodo(() => send(world.env, webhookRequest(wrong, "wh_sub_wrong_regional")));
  assert.equal(result.status, 200, JSON.stringify(result.body));
  assert.equal(result.body.reason, "product_mismatch");
  assert.equal(world.db.rows("SELECT id FROM offer_entitlements WHERE status = 'active'").length, 0);
});

test("Public pricing shows the regional Fix Pack price with the country only where a regional product is set", async () => {
  const launch = new Date(Date.now() - 86_400_000).toISOString().slice(0, 10);
  const regional = createWorld({ ...REGIONAL_ENV, SEOFIXKIT_LAUNCH_DATE: launch });
  const india = await withDodo(() => send(regional.env, apiRequest("/api/public-pricing", { country: "IN" })));
  const indiaFixPack = india.body.plans.find((plan) => plan.key === "fix_pack");
  assert.deepEqual(india.body.region, { country: "IN", name: "India" });
  assert.equal(indiaFixPack.price, "$39");
  assert.equal(indiaFixPack.earlyBird.regularPrice, "$119");

  const us = await withDodo(() => send(regional.env, apiRequest("/api/public-pricing", { country: "US" })));
  assert.equal(us.body.region, null);
  assert.equal(us.body.plans.find((plan) => plan.key === "fix_pack").price, "$99");

  const unset = createWorld({ SEOFIXKIT_LAUNCH_DATE: launch });
  const fallback = await withDodo(() => send(unset.env, apiRequest("/api/public-pricing", { country: "IN" })));
  assert.equal(fallback.body.region, null);
  assert.equal(fallback.body.plans.find((plan) => plan.key === "fix_pack").price, "$99");

  const page = await withDodo(() => send(regional.env, apiRequest("/pricing", { country: "IN" })));
  assert.match(page.body, /Prices adjusted for India/);
});
