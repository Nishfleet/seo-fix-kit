import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { app } from "../worker/index.js";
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

test("the funnel reads a non-number window as the 7-day default instead of failing", async () => {
  const { db, call } = world();
  db.seed("access_events", { step: "beta_view", created_at: ago(1) });
  db.seed("access_events", { step: "beta_view", created_at: ago(20) });
  for (const [query, days, views] of [
    ["abc", 7, 1],
    ["", 7, 1],
    ["-5", 1, 0],
    ["2.5", 2, 1],
    ["1e400", 90, 2],
    ["99999999999999999999", 90, 2]
  ]) {
    const response = await call("GET", `/admin/funnel?windowDays=${query}`);
    assert.equal(response.status, 200, query);
    const body = await response.json();
    assert.equal(body.windowDays, days, query);
    assert.equal(body.steps.beta_view, views, query);
  }
});

test("an invite's lifetime stays between one day and a year, and a past expiry is refused", async () => {
  const { db, call } = world();
  const huge = await call("POST", "/admin/invites", { body: { email: "a@example.com", ttlDays: 1e12 } });
  assert.equal(huge.status, 200);
  const hugeDays = (Date.parse((await huge.json()).invite.expiresAt) - Date.now()) / DAY;
  assert.ok(hugeDays > 364 && hugeDays <= 365, String(hugeDays));

  const negative = await call("POST", "/admin/invites", { body: { email: "b@example.com", ttlDays: -10 } });
  const negativeDays = (Date.parse((await negative.json()).invite.expiresAt) - Date.now()) / DAY;
  assert.ok(negativeDays > 0.99 && negativeDays <= 1, String(negativeDays));

  const past = await call("POST", "/admin/invites", { body: { email: "c@example.com", expiresAt: "2001-01-01" } });
  assert.equal(past.status, 400);
  assert.match((await past.json()).error, /future/);
  assert.equal(db.rows("SELECT COUNT(*) AS n FROM beta_invites WHERE owner_email = 'c@example.com'")[0].n, 0);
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
