import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import test from "node:test";
import { app } from "../worker/index.js";
import { KEPT_FIX_PACK_SQL } from "../worker/lib/paid-features.js";
import { createTestD1 } from "./support/d1.mjs";

const ctx = { waitUntil() {}, passThroughOnException() {} };
const ADMIN = { authorization: "Bearer admin-token" };
const DAY = 86_400_000;
const ago = (days) => new Date(Date.now() - days * DAY).toISOString();

function world() {
  const db = createTestD1();
  const env = { WAITLIST_DB: db, ADMIN_EXPORT_TOKEN: "admin-token" };
  const call = (method, path, { body, headers = ADMIN } = {}) =>
    app.fetch(
      new Request(`https://seofixkit.com${path}`, {
        method,
        headers: {
          origin: "https://seofixkit.com",
          "cf-connecting-ip": "203.0.113.9",
          ...(body ? { "content-type": "application/json" } : {}),
          ...headers
        },
        body: body ? JSON.stringify(body) : undefined
      }),
      env,
      ctx
    );
  return { db, call };
}

test("the funnel refuses a window that is not a whole number from 1 to 90, and defaults a missing one to 7", async () => {
  const { db, call } = world();
  db.seed("access_events", { step: "beta_view", created_at: ago(0.5) });
  db.seed("access_events", { step: "beta_view", created_at: ago(20) });
  for (const [query, days, views] of [
    ["", 7, 1],
    ["1", 1, 1],
    ["90", 90, 2]
  ]) {
    const response = await call("GET", `/admin/funnel?windowDays=${query}`);
    assert.equal(response.status, 200, query);
    const body = await response.json();
    assert.equal(body.windowDays, days, query);
    assert.equal(body.steps.beta_view, views, query);
  }
  const missing = await call("GET", "/admin/funnel");
  assert.equal((await missing.json()).windowDays, 7);
  const quiet = world();
  quiet.db.seed("access_events", { step: "beta_submit", created_at: ago(0.5) });
  const empty = await (await quiet.call("GET", "/admin/funnel?windowDays=7")).json();
  assert.equal(empty.steps.beta_view, 0);
  assert.equal(empty.steps.beta_submit, 1);
  assert.ok(
    Object.values(empty.conversionPct).every((value) => value === null),
    "no page views means no conversion rate, not 0%"
  );
  const counted = await (await call("GET", "/admin/funnel?windowDays=90")).json();
  assert.equal(counted.conversionPct.beta_view, 100);
  for (const query of ["abc", "-5", "0", "2.5", "91", "1e400", "99999999999999999999"]) {
    const response = await call("GET", `/admin/funnel?windowDays=${query}`);
    assert.equal(response.status, 400, query);
    const body = await response.json();
    assert.equal(body.error, "windowDays must be a whole number from 1 to 90.", query);
    assert.equal(body.field, "windowDays", query);
  }
});

test("an invite's lifetime and uses must be whole numbers in range, and a past expiry is refused", async () => {
  const { db, call } = world();
  for (const [field, value, pattern] of [
    ["ttlDays", 1e12, /Days must be a whole number from 1 to 365/],
    ["ttlDays", -3, /Days must be a whole number from 1 to 365/],
    ["ttlDays", 0, /Days must be a whole number/],
    ["ttlDays", 2.5, /Days must be a whole number/],
    ["maxUses", 2.7, /Uses must be a whole number from 1 to 10/],
    ["maxUses", 0, /Uses must be a whole number/],
    ["maxUses", 11, /Uses must be a whole number/],
    ["maxUses", "abc", /Uses must be a whole number/]
  ]) {
    const response = await call("POST", "/admin/invites", { body: { email: "bad@example.com", [field]: value } });
    assert.equal(response.status, 400, `${field}=${value}`);
    assert.match((await response.json()).error, pattern, `${field}=${value}`);
  }
  assert.equal(db.rows("SELECT COUNT(*) AS n FROM beta_invites WHERE owner_email = 'bad@example.com'")[0].n, 0);

  const year = await call("POST", "/admin/invites", { body: { email: "a@example.com", ttlDays: 365, maxUses: 3 } });
  assert.equal(year.status, 200);
  const invite = (await year.json()).invite;
  const yearDays = (Date.parse(invite.expiresAt) - Date.now()) / DAY;
  assert.ok(yearDays > 364 && yearDays <= 365, String(yearDays));
  assert.equal(invite.maxUses, 3);

  const plain = await call("POST", "/admin/invites", { body: { email: "b@example.com", ttlDays: "", maxUses: null } });
  assert.equal(plain.status, 200);
  const defaults = (await plain.json()).invite;
  assert.equal(defaults.maxUses, 1);
  assert.ok((Date.parse(defaults.expiresAt) - Date.now()) / DAY > 13.9);

  const past = await call("POST", "/admin/invites", { body: { email: "c@example.com", expiresAt: "2001-01-01" } });
  assert.equal(past.status, 400);
  assert.match((await past.json()).error, /future/);
  assert.equal(db.rows("SELECT COUNT(*) AS n FROM beta_invites WHERE owner_email = 'c@example.com'")[0].n, 0);
});

test("revenue by channel counts only kept fix packs, and the refund rate follows the payments made in the window", async () => {
  const { db, call } = world();
  db.seed("waitlist_leads", {
    email: "buyer@example.com",
    utm_source: "launch",
    created_at: ago(60),
    updated_at: ago(60)
  });
  const order = (id, extra) =>
    db.seed("fix_requests", {
      id,
      report_id: `r-${id}`,
      owner_email: "buyer@example.com",
      target_url: "https://x.example.com/",
      target_host: "x.example.com",
      status: "delivered",
      is_test: 0,
      payment_amount: 9900,
      payment_currency: "USD",
      paid_at: ago(50),
      delivered_at: ago(49),
      created_at: ago(50),
      updated_at: ago(49),
      ...extra
    });
  order("kept", {});
  order("won", { dispute_event: "dispute.won" });
  order("lost", { dispute_event: "dispute.lost" });
  order("open", { dispute_event: "dispute.opened" });
  order("refunded", { status: "refunded", refunded_at: ago(45) });
  order("undelivered", { status: "paid", delivered_at: null });
  const event = (webhookId, eventType, paymentId, daysAgo) =>
    db.seed("dodo_webhook_events", {
      webhook_id: webhookId,
      event_type: eventType,
      payment_id: paymentId,
      status: "processed",
      payload_json: JSON.stringify({ type: eventType, data: {} }),
      first_received_at: ago(daysAgo),
      last_received_at: ago(daysAgo),
      created_at: ago(daysAgo),
      updated_at: ago(daysAgo)
    });
  event("wh-old", "payment.succeeded", "pay_old", 40);
  event("wh-old-refund", "refund.succeeded", "pay_old", 2);
  event("wh-new", "payment.succeeded", "pay_new", 3);

  const response = await call("GET", "/admin/metrics/revenue");
  assert.equal(response.status, 200);
  const body = await response.json();
  const launch = body.channels.find((row) => row.channel === "launch");
  assert.equal(launch.fixPackMinor, 2 * 9900);
  assert.deepEqual(
    [body.rates.allPayments.paid, body.rates.allPayments.refunded, body.rates.allPayments.refundPct],
    [1, 0, 0]
  );
});

test("a fix request PATCH changes only the fields it sends", async () => {
  const { db, call } = world();
  const id = randomUUID();
  db.seed("fix_requests", {
    id,
    report_id: "r",
    owner_email: "buyer@example.com",
    target_url: "https://x.example.com/",
    target_host: "x.example.com",
    status: "paid",
    paid_at: ago(1),
    payment_id: "pay_1",
    payment_amount: 9900,
    admin_note: "call Tuesday",
    customer_note: "We start Monday.",
    assigned_to: "kim",
    due_at: "2027-01-05T00:00:00.000Z",
    created_at: ago(1),
    updated_at: ago(1)
  });
  const response = await call("PATCH", `/admin/fix-requests/${id}`, { body: { status: "in_progress" } });
  assert.equal(response.status, 200);
  const row = db.rows(
    "SELECT status, admin_note, customer_note, assigned_to, due_at FROM fix_requests WHERE id = ?",
    id
  )[0];
  assert.deepEqual(row, {
    status: "in_progress",
    admin_note: "call Tuesday",
    customer_note: "We start Monday.",
    assigned_to: "kim",
    due_at: "2027-01-05T00:00:00.000Z"
  });

  const cleared = await call("PATCH", `/admin/fix-requests/${id}`, { body: { adminNote: "" } });
  assert.equal(cleared.status, 200);
  assert.equal(db.rows("SELECT admin_note FROM fix_requests WHERE id = ?", id)[0].admin_note, "");

  const badDate = await call("PATCH", `/admin/fix-requests/${id}`, { body: { dueAt: "not a date" } });
  assert.equal(badDate.status, 400);
  assert.equal((await badDate.json()).field, "dueAt");
  assert.equal(db.rows("SELECT due_at FROM fix_requests WHERE id = ?", id)[0].due_at, "2027-01-05T00:00:00.000Z");

  const before = db.rows("SELECT * FROM fix_requests WHERE id = ?", id)[0];
  for (const list of [[], [{ status: "delivered" }]]) {
    const refused = await call("PATCH", `/admin/fix-requests/${id}`, { body: list });
    assert.equal(refused.status, 400, JSON.stringify(list));
    assert.equal((await refused.json()).error, "Request body must be a JSON object, not a list.");
  }
  assert.deepEqual(db.rows("SELECT * FROM fix_requests WHERE id = ?", id)[0], before, "a list body changes nothing");
});

const KEPT_METRIC_SQL = readFileSync(new URL("../AGENTS.md", import.meta.url), "utf8").match(/--sql "([^"]+)"/)[1];
const keptCount = (db) => Object.values(db.rows(KEPT_METRIC_SQL)[0])[0];

/** @param {ReturnType<typeof createTestD1>} db
 * @param {string} id
 * @param {Record<string, unknown>} extra
 */
function seedOrder(db, id, extra = {}) {
  db.seed("fix_requests", {
    id,
    report_id: `r-${id}`,
    owner_email: "buyer@example.com",
    target_url: "https://x.example.com/",
    target_host: "x.example.com",
    status: "delivered",
    is_test: 0,
    payment_id: `pay-${id}`,
    payment_amount: 9900,
    payment_currency: "USD",
    paid_at: ago(3),
    delivered_at: ago(2),
    created_at: ago(3),
    updated_at: ago(2),
    ...extra
  });
}

test("the AGENTS.md kept-Fix-Pack query is the rule the digest and revenue metrics use, blank dispute field included", async () => {
  const where = KEPT_METRIC_SQL.replace(/^SELECT COUNT\(\*\) FROM fix_requests WHERE /, "");
  const squash = (sql) => sql.replace(/\s+/g, " ").trim();
  assert.equal(squash(where), squash(KEPT_FIX_PACK_SQL));

  const { db, call } = world();
  db.seed("waitlist_leads", {
    email: "buyer@example.com",
    utm_source: "launch",
    created_at: ago(2),
    updated_at: ago(2)
  });
  seedOrder(db, "kept");
  seedOrder(db, "blank-dispute", { dispute_event: "" });
  seedOrder(db, "lost", { dispute_event: "dispute.lost" });
  assert.equal(keptCount(db), 2);
  const sales = (await (await call("GET", "/admin/summary")).json()).opsHealth.sales;
  assert.equal(sales.fixPacksKeptAllTime, 2);
  const revenue = await (await call("GET", "/admin/metrics/revenue")).json();
  assert.equal(revenue.channels.find((row) => row.channel === "launch").fixPackMinor, 2 * 9900);
});

test("an empty PATCH leaves the AGENTS.md kept-Fix-Pack count unchanged and timestamps NULL", async () => {
  assert.match(KEPT_METRIC_SQL, /^SELECT COUNT\(\*\) FROM fix_requests WHERE delivered_at IS NOT NULL/);
  const { db, call } = world();
  seedOrder(db, "kept-order");
  const paid = randomUUID();
  const started = randomUUID();
  seedOrder(db, paid, { status: "paid", delivered_at: null });
  seedOrder(db, started, { status: "in_progress", delivered_at: null, in_progress_at: ago(1) });
  assert.equal(keptCount(db), 1);

  for (const [id, body] of [
    [paid, {}],
    [paid, { adminNote: "checked" }],
    [paid, { dueAt: "" }],
    [started, {}],
    [started, { assignedTo: "kim" }]
  ]) {
    const response = await call("PATCH", `/admin/fix-requests/${id}`, { body });
    assert.equal(response.status, 200, JSON.stringify(body));
    assert.equal(keptCount(db), 1, JSON.stringify(body));
  }
  assert.deepEqual(
    db.rows("SELECT delivered_at, in_progress_at, due_at, next_update_at FROM fix_requests WHERE id = ?", paid)[0],
    { delivered_at: null, in_progress_at: null, due_at: null, next_update_at: null }
  );
  const startedRow = db.rows("SELECT delivered_at, in_progress_at FROM fix_requests WHERE id = ?", started)[0];
  assert.equal(startedRow.delivered_at, null);
  assert.ok(startedRow.in_progress_at);
});

test("the timestamp migration turns blank fix request timestamps back into NULL", async () => {
  const { db } = world();
  seedOrder(db, "blanked", {
    status: "paid",
    delivered_at: "",
    in_progress_at: "",
    due_at: "",
    next_update_at: ""
  });
  seedOrder(db, "real");
  assert.equal(keptCount(db), 2);
  await db.exec(readFileSync(new URL("../migrations/0263_fix_request_null_timestamps.sql", import.meta.url), "utf8"));
  assert.equal(keptCount(db), 1);
  assert.deepEqual(
    db.rows("SELECT delivered_at, in_progress_at, due_at, next_update_at FROM fix_requests WHERE id = 'blanked'")[0],
    { delivered_at: null, in_progress_at: null, due_at: null, next_update_at: null }
  );
  assert.ok(db.rows("SELECT delivered_at FROM fix_requests WHERE id = 'real'")[0].delivered_at);
});

test("a fix request PATCH refuses a delivery link that is not an https URL", async () => {
  const { db, call } = world();
  const id = randomUUID();
  seedOrder(db, id, { status: "paid", delivered_at: null, delivery_url: "https://files.example.com/old" });
  for (const deliveryUrl of [
    "http://files.example.com/pack.zip",
    "not a link",
    "javascript:alert(1)",
    "ftp://x.io/a"
  ]) {
    const response = await call("PATCH", `/admin/fix-requests/${id}`, { body: { deliveryUrl } });
    assert.equal(response.status, 400, deliveryUrl);
    assert.equal((await response.json()).field, "deliveryUrl", deliveryUrl);
  }
  assert.equal(
    db.rows("SELECT delivery_url FROM fix_requests WHERE id = ?", id)[0].delivery_url,
    "https://files.example.com/old"
  );
  const ok = await call("PATCH", `/admin/fix-requests/${id}`, {
    body: { deliveryUrl: "https://files.example.com/pack.zip" }
  });
  assert.equal(ok.status, 200);
  assert.equal(
    db.rows("SELECT delivery_url FROM fix_requests WHERE id = ?", id)[0].delivery_url,
    "https://files.example.com/pack.zip"
  );
  const cleared = await call("PATCH", `/admin/fix-requests/${id}`, { body: { deliveryUrl: "" } });
  assert.equal(cleared.status, 200);
});

test("sales by source leaves out open and lost disputes, and the ops snapshot splits kept packs by window", async () => {
  const { db, call } = world();
  db.seed("waitlist_leads", {
    email: "buyer@example.com",
    utm_source: "launch",
    created_at: ago(2),
    updated_at: ago(2)
  });
  seedOrder(db, "kept");
  seedOrder(db, "won", { dispute_event: "dispute.won" });
  seedOrder(db, "lost", { dispute_event: "dispute.lost" });
  seedOrder(db, "open", { dispute_event: "dispute.opened" });
  seedOrder(db, "refunded", { status: "refunded", refunded_at: ago(1) });
  seedOrder(db, "old", { paid_at: ago(40), delivered_at: ago(39), created_at: ago(40) });
  seedOrder(db, "test-order", { is_test: 1, checkout_created_at: ago(3) });

  const funnel = await call("GET", "/admin/funnel?windowDays=7");
  assert.equal(funnel.status, 200);
  const launch = (await funnel.json()).sources.find((row) => row.source === "launch");
  assert.deepEqual(launch.fixPackRevenueMinor, { USD: 2 * 9900 });

  const real = await call("GET", "/admin/summary");
  assert.equal(real.status, 200);
  const sales = (await real.json()).opsHealth.sales;
  assert.equal(sales.fixPacksKept7d, 2);
  assert.equal(sales.fixPacksKeptAllTime, 3);
  assert.equal(sales.fixPacksKeptAllTime, keptCount(db));
  assert.equal(sales.fixPacksPaid, 5);
  assert.equal(sales.fixPackCheckouts, 0);
  assert.equal("fixPacksKept" in sales, false);

  const withTest = await call("GET", "/admin/summary?includeTest=1");
  const testSales = (await withTest.json()).opsHealth.sales;
  assert.equal(testSales.fixPacksPaid, 6);
  assert.equal(testSales.fixPackCheckouts, 1);
  assert.equal(testSales.fixPacksKept7d, 3);
  assert.equal(testSales.fixPacksKeptAllTime, 4);
});

test("the revenue panel loads on D1, which refuses a compound SELECT of more than five terms", async () => {
  const { db, call } = world();
  db.seed("product_events", { event: "fix_pr", owner_email: "a@example.com", day: ago(1).slice(0, 10) });
  db.seed("widget_leads", { owner_email: "a@example.com", created_at: ago(1) });
  const response = await call("GET", "/admin/metrics/revenue");
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.ok, true);
  assert.equal(body.mrr.months.length, 12);
});

test("the test database refuses the same oversized compound SELECT that D1 does", async () => {
  const { db } = world();
  const terms = (count) => Array.from({ length: count }, (_, index) => `SELECT ${index}`).join(" UNION ALL ");
  assert.equal((await db.prepare(terms(5)).all()).results.length, 5);
  await assert.rejects(db.prepare(terms(6)).all(), /too many terms in compound SELECT/);
});

test("an email change still sees every place an address is in use", async () => {
  const { db } = world();
  const { emailInUse } = await import("../worker/lib/email-change.js");
  const env = { WAITLIST_DB: db };
  assert.equal(await emailInUse(env, "free@example.com"), false);
  db.seed("account_email_moves", { old_email: "moved@example.com", new_email: "new@example.com", moved_at: ago(1) });
  assert.equal(await emailInUse(env, "moved@example.com"), true);
  db.seed("beta_invites", { id: "i1", code_hash: "h", owner_email: "invited@example.com", status: "active" });
  assert.equal(await emailInUse(env, "invited@example.com"), true);
});
