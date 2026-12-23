import assert from "node:assert/strict";
import { createHmac, randomBytes } from "node:crypto";
import test from "node:test";
import { app } from "../worker/index.js";
import { sendLifecycleEmails } from "../worker/lib/lifecycle-emails.js";
import { paymentReconcileAlerts, runPaymentReconcile } from "../worker/lib/payment-reconcile.js";
import { sendUrgentOpsAlerts } from "../worker/routes/admin.js";
import { sha256Hex } from "../worker/lib/security.js";
import { createTestD1 } from "./support/d1.mjs";

const ORIGIN = "https://seofixkit.com";
const OWNER = "owner@acme.dev";
const ADMIN = "ops@acme.dev";
const REPORT_ID = "acme-dev-report-1";
const SESSION_ID = "cs_test_1";
const WEBHOOK_SECRET = `whsec_${randomBytes(24).toString("base64")}`;
const DODO = "https://test.dodopayments.com";
const MINUTE = 60_000;

const BASE_ENV = {
  DODO_SEOFIXKIT_API_KEY: "dodo-test-key",
  DODO_SEOFIXKIT_PRODUCT_FIX_PACK_ID: "pdt_fix_pack",
  DODO_SEOFIXKIT_BRAND_ID: "brand-1",
  DODO_SEOFIXKIT_ENVIRONMENT: "test",
  DODO_SEOFIXKIT_WEBHOOK_SECRET: WEBHOOK_SECRET,
  SEOFIXKIT_EMAIL_FROM: "hello@seofixkit.com",
  SEOFIXKIT_ADMIN_EMAIL: ADMIN
};

function createWorld(envOverrides = {}) {
  const db = createTestD1();
  const sent = [];
  const env = { ...BASE_ENV, WAITLIST_DB: db, EMAIL: { send: async (message) => void sent.push(message) } };
  for (const [key, value] of Object.entries(envOverrides)) {
    if (value === undefined) delete env[key];
    else env[key] = value;
  }
  return { db, env, sent };
}

/** @param {{ checkout?: () => Response, payment?: () => Response }} dodo */
async function withDodo(dodo, callback) {
  const calls = [];
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (input, options = {}) => {
    const url = String(input instanceof Request ? input.url : input);
    const method = options.method || "GET";
    calls.push({ url, method, authorization: new Headers(options.headers || {}).get("authorization") });
    if (url === `${DODO}/checkouts/preview`) {
      return Response.json({ display_price: "$99.00", currency: "USD", total_amount: 9900 });
    }
    if (url === `${DODO}/checkouts` && method === "POST") {
      return Response.json({ checkout_url: `${DODO}/session/${SESSION_ID}`, session_id: SESSION_ID });
    }
    if (url === `${DODO}/checkouts/${SESSION_ID}` && dodo.checkout) return dodo.checkout();
    if (url === `${DODO}/payments/pay_1` && dodo.payment) return dodo.payment();
    return new Response("unexpected outgoing request", { status: 599 });
  };
  try {
    return await callback(calls);
  } finally {
    globalThis.fetch = originalFetch;
  }
}

const lookups = (calls) => calls.filter((call) => call.method === "GET" && call.url !== `${DODO}/checkouts/preview`);

async function send(env, request) {
  const pending = [];
  const ctx = { waitUntil: (promise) => void pending.push(promise), passThroughOnException() {} };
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

function apiRequest(path, { method = "GET", token = "", body } = {}) {
  const headers = {};
  if (token) headers["x-beta-session"] = token;
  if (body !== undefined) headers["content-type"] = "application/json";
  return new Request(`${ORIGIN}${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body)
  });
}

function webhookRequest(payload, webhookId, secret = WEBHOOK_SECRET) {
  const body = JSON.stringify(payload);
  const timestamp = String(Math.floor(Date.now() / 1000));
  const key = Buffer.from(String(secret).replace(/^whsec_/, ""), "base64");
  const signature = `v1,${createHmac("sha256", key).update(`${webhookId}.${timestamp}.${body}`).digest("base64")}`;
  return new Request(`${ORIGIN}/api/webhooks/dodo`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "webhook-id": webhookId,
      "webhook-timestamp": timestamp,
      "webhook-signature": signature
    },
    body
  });
}

async function arrangeOwnerSession(db) {
  const token = `session-${randomBytes(16).toString("hex")}`;
  const now = new Date().toISOString();
  db.insert("beta_sessions", {
    token_hash: await sha256Hex(token),
    owner_email: OWNER,
    access_mode: "founder-override",
    created_at: now,
    last_seen_at: now,
    expires_at: new Date(Date.now() + 60 * MINUTE).toISOString()
  });
  return token;
}

function arrangeSavedReport(db) {
  const now = new Date().toISOString();
  const report = {
    id: REPORT_ID,
    url: "https://acme.dev/",
    score: 81,
    summary: { totalFindings: 1 },
    findings: [
      {
        id: "issue-1",
        severity: "critical",
        title: "Missing title",
        pageUrl: "https://acme.dev/",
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
    url: "https://acme.dev/",
    origin: "https://acme.dev",
    target_host: "acme.dev",
    owner_email: OWNER,
    score: 81,
    summary_json: JSON.stringify(report.summary),
    report_json: JSON.stringify(report),
    created_at: now,
    updated_at: now,
    expires_at: new Date(Date.now() + 7 * 24 * 60 * MINUTE).toISOString()
  });
}

const fixRequestRow = (db) => db.rows("SELECT * FROM fix_requests WHERE report_id = ?", REPORT_ID)[0];
const reconcileCheck = (db, id) => db.rows("SELECT * FROM payment_reconcile_checks WHERE fix_request_id = ?", id)[0];

/** @returns {Promise<{ world: ReturnType<typeof createWorld>, token: string, order: any, paymentPayload: Record<string, unknown> }>} an open checkout whose Dodo session was created minutesAgo minutes ago */
async function openCheckout({ minutesAgo = 30, env = {} } = {}) {
  const world = createWorld(env);
  const token = await arrangeOwnerSession(world.db);
  arrangeSavedReport(world.db);
  const { status, body } = await withDodo({}, () =>
    send(
      { ...world.env, DODO_SEOFIXKIT_API_KEY: "dodo-test-key", DODO_SEOFIXKIT_ENVIRONMENT: "test" },
      apiRequest("/api/beta/fix-request", { method: "POST", token, body: { reportId: REPORT_ID } })
    )
  );
  assert.equal(status, 200, JSON.stringify(body));
  assert.equal(body.mode, "checkout");
  const createdAt = new Date(Date.now() - minutesAgo * MINUTE).toISOString();
  world.db.sqlite
    .prepare("UPDATE fix_requests SET checkout_created_at = ?, created_at = ? WHERE report_id = ?")
    .run(createdAt, createdAt, REPORT_ID);
  const order = fixRequestRow(world.db);
  const item = world.db.rows("SELECT * FROM repair_queue_items WHERE report_id = ?", REPORT_ID)[0];
  const paymentPayload = {
    payment_id: "pay_1",
    status: "succeeded",
    total_amount: 9900,
    currency: "USD",
    brand_id: "brand-1",
    customer: { email: OWNER },
    product_cart: [{ product_id: "pdt_fix_pack", quantity: 1 }],
    metadata: {
      product_key: "seofixkit_fix_pack",
      fix_request_id: order.id,
      report_id: REPORT_ID,
      repair_issue_id: item.issue_id,
      repair_queue_item_id: item.id,
      repair_title: item.title
    }
  };
  return { world, token, order, paymentPayload };
}

const paidDodo = (paymentPayload) => ({
  checkout: () => Response.json({ id: SESSION_ID, payment_id: "pay_1", payment_status: "succeeded" }),
  payment: () => Response.json(paymentPayload)
});

const ownerPaymentEmails = (sent) =>
  sent.filter((message) => message.to === OWNER && /pay|fix pack/i.test(message.subject));

test("a paid order whose webhook never arrives is unlocked by the scheduled reconcile, once", async () => {
  const { world, order, paymentPayload } = await openCheckout();

  const summary = await withDodo(paidDodo(paymentPayload), async (calls) => {
    const result = await runPaymentReconcile(world.env);
    assert.deepEqual(
      lookups(calls).map((call) => call.url),
      [`${DODO}/checkouts/${SESSION_ID}`, `${DODO}/payments/pay_1`]
    );
    assert.ok(lookups(calls).every((call) => call.authorization === "Bearer dodo-test-key"));
    return result;
  });
  assert.deepEqual(summary, { checked: 1, outcomes: { unlocked: 1 } });

  const paid = fixRequestRow(world.db);
  assert.equal(paid.status, "paid");
  assert.equal(paid.payment_id, "pay_1");
  assert.equal(paid.payment_amount, 9900);
  assert.ok(paid.paid_at);
  const ledger = world.db.rows(
    "SELECT webhook_id, event_type, status, payment_id, fix_request_id FROM dodo_webhook_events"
  );
  assert.deepEqual(ledger, [
    {
      webhook_id: "reconcile:pay_1",
      event_type: "payment.succeeded",
      status: "processed",
      payment_id: "pay_1",
      fix_request_id: order.id
    }
  ]);
  const check = reconcileCheck(world.db, order.id);
  assert.equal(check.outcome, "unlocked");
  assert.ok(check.unlocked_at);
  assert.equal(ownerPaymentEmails(world.sent).length, 1, "the customer gets the payment email");

  const again = await withDodo(paidDodo(paymentPayload), async (calls) => {
    const result = await runPaymentReconcile(world.env);
    assert.equal(lookups(calls).length, 0, "a paid order is not asked about again");
    return result;
  });
  assert.equal(again.checked, 0);

  const alerts = await paymentReconcileAlerts(world.env);
  assert.deepEqual(
    alerts.map((alert) => alert.key),
    ["payment-reconciled"],
    "ops hears that a webhook went missing"
  );
});

test("a webhook that arrives after reconcile unlocked the order changes nothing a customer sees", async () => {
  const { world, order, paymentPayload } = await openCheckout();
  await withDodo(paidDodo(paymentPayload), () => runPaymentReconcile(world.env));
  const unlocked = fixRequestRow(world.db);
  const emailsBefore = ownerPaymentEmails(world.sent).length;

  const late = await withDodo({}, () =>
    send(
      world.env,
      webhookRequest(
        { type: "payment.succeeded", data: { ...paymentPayload, checkout_session_id: SESSION_ID } },
        "wh_late"
      )
    )
  );
  assert.equal(late.status, 200, JSON.stringify(late.body));

  const after = fixRequestRow(world.db);
  assert.equal(after.status, "paid");
  assert.equal(after.paid_at, unlocked.paid_at, "paid_at keeps the first unlock");
  assert.equal(after.due_at, unlocked.due_at);
  assert.equal(world.db.rows("SELECT * FROM fix_request_payments WHERE fix_request_id = ?", order.id).length, 1);
  assert.equal(ownerPaymentEmails(world.sent).length, emailsBefore, "no second payment email");
});

test("a webhook that arrives first leaves reconcile and the return-page check with nothing to do", async () => {
  const { world, token, order, paymentPayload } = await openCheckout();
  const first = await withDodo({}, () =>
    send(
      world.env,
      webhookRequest(
        { type: "payment.succeeded", data: { ...paymentPayload, checkout_session_id: SESSION_ID } },
        "wh_first"
      )
    )
  );
  assert.equal(first.body.paid, true, JSON.stringify(first.body));
  const paid = fixRequestRow(world.db);

  await withDodo(paidDodo(paymentPayload), async (calls) => {
    assert.equal((await runPaymentReconcile(world.env)).checked, 0);
    const landing = await send(
      world.env,
      apiRequest("/api/beta/fix-request/check-payment", { method: "POST", token, body: { reportId: REPORT_ID } })
    );
    assert.deepEqual(landing.body, { paid: true, status: "paid", checked: false });
    assert.equal(lookups(calls).length, 0);
  });
  assert.deepEqual(fixRequestRow(world.db), paid);
  assert.equal(reconcileCheck(world.db, order.id), undefined);
});

test("a Dodo API error leaves the order alone and it is retried later with backoff", async () => {
  const { world, order, paymentPayload } = await openCheckout();
  const before = fixRequestRow(world.db);

  const failing = { checkout: () => Response.json({ message: "upstream unavailable" }, { status: 502 }) };
  const first = await withDodo(failing, () => runPaymentReconcile(world.env));
  assert.deepEqual(first, { checked: 1, outcomes: { failed: 1 } });
  assert.deepEqual(fixRequestRow(world.db), before, "the order is untouched");
  assert.equal(world.db.rows("SELECT * FROM dodo_webhook_events").length, 0);
  const check = reconcileCheck(world.db, order.id);
  assert.equal(check.outcome, "failed");
  assert.equal(check.failures, 1);
  assert.match(check.last_error, /dodo_lookup/);
  const retryIn = Date.parse(check.next_check_at) - Date.parse(check.checked_at);
  assert.equal(retryIn, 15 * MINUTE);

  await withDodo(failing, async (calls) => {
    assert.equal((await runPaymentReconcile(world.env)).checked, 0, "not retried before its backoff");
    assert.equal(lookups(calls).length, 0);
  });
  await withDodo(failing, () => runPaymentReconcile(world.env, { now: Date.now() + 16 * MINUTE }));
  const second = reconcileCheck(world.db, order.id);
  assert.equal(second.failures, 2);
  assert.equal(Date.parse(second.next_check_at) - Date.parse(second.checked_at), 30 * MINUTE, "backoff doubles");

  const recovered = await withDodo(paidDodo(paymentPayload), () =>
    runPaymentReconcile(world.env, { now: Date.now() + 50 * MINUTE })
  );
  assert.deepEqual(recovered.outcomes, { unlocked: 1 });
  assert.equal(fixRequestRow(world.db).status, "paid");
  assert.equal(reconcileCheck(world.db, order.id).failures, 0);
});

test("the finish-your-checkout email waits until reconcile has asked Dodo, and never goes to a payer", async () => {
  const reminders = (sent) => sent.filter((message) => /one step away/.test(message.subject));

  const unpaid = await openCheckout({ minutesAgo: 3 * 60 });
  await sendLifecycleEmails(unpaid.world.env);
  assert.equal(reminders(unpaid.world.sent).length, 0, "held: nobody has asked Dodo yet");
  const outcome = await withDodo(
    { checkout: () => Response.json({ id: SESSION_ID, payment_id: null, payment_status: null }) },
    () => runPaymentReconcile(unpaid.world.env)
  );
  assert.deepEqual(outcome.outcomes, { unpaid: 1 });
  await sendLifecycleEmails(unpaid.world.env);
  assert.deepEqual(
    reminders(unpaid.world.sent).map((message) => message.to),
    [OWNER],
    "sent once Dodo says it is unpaid"
  );

  const payer = await openCheckout({ minutesAgo: 3 * 60 });
  await withDodo(paidDodo(payer.paymentPayload), () => runPaymentReconcile(payer.world.env));
  await sendLifecycleEmails(payer.world.env);
  assert.equal(reminders(payer.world.sent).length, 0, "a customer who paid is never asked to finish checkout");

  const failing = await openCheckout({ minutesAgo: 3 * 60 });
  await withDodo({ checkout: () => new Response("busy", { status: 503 }) }, () =>
    runPaymentReconcile(failing.world.env)
  );
  await sendLifecycleEmails(failing.world.env);
  assert.equal(reminders(failing.world.sent).length, 0, "held while Dodo cannot be asked");
});

test("the return page asks Dodo now, unlocks a paid order, and is rate limited", async () => {
  const { world, token, paymentPayload } = await openCheckout({ minutesAgo: 1 });
  const check = () =>
    send(
      world.env,
      apiRequest("/api/beta/fix-request/check-payment", { method: "POST", token, body: { reportId: REPORT_ID } })
    );

  await withDodo(
    { checkout: () => Response.json({ id: SESSION_ID, payment_id: null, payment_status: null }) },
    async (calls) => {
      const pending = await check();
      assert.equal(pending.status, 200);
      assert.deepEqual(pending.body, { paid: false, status: "checkout_created", checked: true, outcome: "unpaid" });
      const tooSoon = await check();
      assert.deepEqual(tooSoon.body, { paid: false, status: "checkout_created", checked: false });
      assert.equal(lookups(calls).length, 1, "a second check within 10 seconds does not call Dodo");
    }
  );

  world.db.sqlite
    .prepare("UPDATE payment_reconcile_checks SET checked_at = ?")
    .run(new Date(Date.now() - MINUTE).toISOString());
  const unlocked = await withDodo(paidDodo(paymentPayload), () => check());
  assert.deepEqual(unlocked.body, { paid: true, status: "paid", checked: true, outcome: "unlocked" });

  const stranger = await send(
    world.env,
    apiRequest("/api/beta/fix-request/check-payment", { method: "POST", body: { reportId: REPORT_ID } })
  );
  assert.equal(stranger.status, 401);
});

test("without a Dodo API key reconcile logs and raises an ops alert, and holds the reminder", async () => {
  const { world, order } = await openCheckout({ minutesAgo: 3 * 60 });
  const env = { ...world.env, DODO_SEOFIXKIT_API_KEY: undefined };
  const errors = [];
  const originalError = console.error;
  console.error = (...args) => void errors.push(args.map(String).join(" "));
  try {
    const result = await withDodo({}, async (calls) => {
      const outcome = await runPaymentReconcile(env);
      assert.equal(calls.length, 0);
      return outcome;
    });
    assert.deepEqual(result, { checked: 0, outcomes: {}, blocked: "dodo_api_not_configured", waiting: 1 });
  } finally {
    console.error = originalError;
  }
  assert.ok(errors.some((line) => /Dodo API key or environment is not set/.test(line)));
  assert.equal(reconcileCheck(world.db, order.id), undefined);
  assert.deepEqual(
    (await paymentReconcileAlerts(env)).map((alert) => alert.key),
    ["payment-reconcile-blocked"]
  );
  await sendLifecycleEmails(env);
  assert.equal(world.sent.filter((message) => /one step away/.test(message.subject)).length, 0);
});

test("rejected webhook signatures raise one ops alert a day once they pass the hourly threshold", async () => {
  const world = createWorld();
  const reject = (id) =>
    send(
      world.env,
      webhookRequest({ type: "payment.succeeded", data: {} }, id, `whsec_${randomBytes(24).toString("base64")}`)
    );

  for (const id of ["wh_bad_1", "wh_bad_2"]) assert.equal((await reject(id)).status, 400);
  assert.deepEqual(await paymentReconcileAlerts(world.env), [], "two stray requests stay quiet");

  assert.equal((await reject("wh_bad_3")).status, 400);
  const [alert] = await paymentReconcileAlerts(world.env);
  assert.equal(alert.key, "webhook-rejected");
  assert.match(alert.line, /^3 Dodo webhook\(s\) were rejected in the last hour \(bad signature 3\)/);

  await sendUrgentOpsAlerts(world.env);
  await sendUrgentOpsAlerts(world.env);
  const opsAlerts = world.sent.filter(
    (message) => message.to === ADMIN && /rejected in the last hour/.test(message.text)
  );
  assert.equal(opsAlerts.length, 1, "alerted once, not every tick");

  const snapshot = await send(world.env, apiRequest("/api/webhooks/dodo", { method: "POST", body: {} }));
  assert.equal(snapshot.status, 400);
  const counted = world.db.rows("SELECT reason, count FROM dodo_webhook_rejections ORDER BY reason");
  assert.deepEqual(counted, [
    { reason: "bad_signature", count: 3 },
    { reason: "missing_headers", count: 1 }
  ]);
});
