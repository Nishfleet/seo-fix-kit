import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { app } from "../worker/index.js";
import { sha256Hex } from "../worker/lib/security.js";
import { createTestD1 } from "./support/d1.mjs";

const ORIGIN = "https://seofixkit.com";
const OWNER = "owner@example.com";
const REPORT_ID = "example-com-report-1";
const ctx = { waitUntil() {}, passThroughOnException() {} };
const iso = () => new Date().toISOString();

function landsDuring(db, sqlStart, write) {
  const prepare = db.prepare.bind(db);
  let fired = false;
  db.prepare = (sql) => {
    if (!fired && sql.trimStart().startsWith(sqlStart)) {
      fired = true;
      write();
    }
    return prepare(sql);
  };
}

test("an admin edit that races a refund is refused and the refund stands", async () => {
  const db = createTestD1();
  const env = { WAITLIST_DB: db, ADMIN_EXPORT_TOKEN: "admin-token" };
  const id = randomUUID();
  const then = new Date(Date.now() - 86_400_000).toISOString();
  db.insert("fix_requests", {
    id,
    report_id: "r",
    owner_email: OWNER,
    target_url: "https://x.example.com/",
    target_host: "x.example.com",
    status: "paid",
    paid_at: then,
    payment_id: "pay_1",
    payment_amount: 9900,
    created_at: then,
    updated_at: then
  });
  landsDuring(db, "UPDATE fix_requests SET status = ?, assigned_to = ?", () =>
    db.sqlite
      .prepare("UPDATE fix_requests SET status = 'refunded', refunded_at = ?, updated_at = ? WHERE id = ?")
      .run(iso(), iso(), id)
  );
  const response = await app.fetch(
    new Request(`${ORIGIN}/admin/fix-requests/${id}`, {
      method: "PATCH",
      headers: {
        authorization: "Bearer admin-token",
        origin: ORIGIN,
        "cf-connecting-ip": "203.0.113.9",
        "content-type": "application/json"
      },
      body: JSON.stringify({ status: "in_progress" })
    }),
    env,
    ctx
  );
  assert.equal(response.status, 409);
  assert.equal(db.rows("SELECT status FROM fix_requests WHERE id = ?", id)[0].status, "refunded");
});

test("a payment that lands while checkout is being opened is not overwritten back to checkout", async (t) => {
  const db = createTestD1();
  const env = {
    WAITLIST_DB: db,
    DODO_SEOFIXKIT_API_KEY: "dodo-test-key",
    DODO_SEOFIXKIT_PRODUCT_FIX_PACK_ID: "pdt_fix_pack",
    DODO_SEOFIXKIT_BRAND_ID: "brand-1",
    DODO_SEOFIXKIT_ENVIRONMENT: "test",
    DODO_SEOFIXKIT_WEBHOOK_SECRET: "whsec_dGVzdA=="
  };
  const token = `session-${randomUUID()}`;
  db.insert("beta_sessions", {
    token_hash: await sha256Hex(token),
    owner_email: OWNER,
    access_mode: "self-serve",
    created_at: iso(),
    last_seen_at: iso(),
    expires_at: new Date(Date.now() + 3_600_000).toISOString()
  });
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
    url: report.url,
    origin: "https://example.com",
    target_host: "example.com",
    owner_email: OWNER,
    score: 81,
    summary_json: JSON.stringify(report.summary),
    report_json: JSON.stringify(report),
    created_at: iso(),
    updated_at: iso(),
    expires_at: new Date(Date.now() + 7 * 86_400_000).toISOString()
  });
  const original = globalThis.fetch;
  t.after(() => (globalThis.fetch = original));
  globalThis.fetch = async (input) => {
    const url = String(input instanceof Request ? input.url : input);
    if (url.endsWith("/checkouts/preview")) {
      return Response.json({ display_price: "$99.00", currency: "USD", total_amount: 9900 });
    }
    if (url.endsWith("/checkouts")) {
      db.sqlite
        .prepare("UPDATE fix_requests SET status = 'paid', paid_at = ?, payment_id = 'pay_old' WHERE report_id = ?")
        .run(iso(), REPORT_ID);
      return Response.json({ checkout_url: "https://test.dodopayments.com/session/cs_new", session_id: "cs_new" });
    }
    return new Response("unexpected", { status: 599 });
  };
  const response = await app.fetch(
    new Request(`${ORIGIN}/api/beta/fix-request`, {
      method: "POST",
      headers: { "x-beta-session": token, "content-type": "application/json" },
      body: JSON.stringify({ reportId: REPORT_ID })
    }),
    env,
    ctx
  );
  const body = await response.json();
  assert.equal(response.status, 200, JSON.stringify(body));
  assert.equal(body.mode, "paid");
  assert.equal(body.checkoutUrl, undefined);
  const [row] = db.rows("SELECT status, checkout_session_id, checkout_lock_until FROM fix_requests");
  assert.equal(row.status, "paid");
  assert.notEqual(row.checkout_session_id, "cs_new");
  assert.equal(row.checkout_lock_until, null);
});

test("an admin status update on an order deleted before it is read back answers 404, not a crash", async () => {
  const db = createTestD1();
  const env = { WAITLIST_DB: db, ADMIN_EXPORT_TOKEN: "admin-token" };
  const id = randomUUID();
  const then = new Date(Date.now() - 86_400_000).toISOString();
  db.insert("fix_requests", {
    id,
    report_id: "r",
    owner_email: OWNER,
    target_url: "https://x.example.com/",
    target_host: "x.example.com",
    status: "paid",
    paid_at: then,
    payment_id: "pay_1",
    payment_amount: 9900,
    created_at: then,
    updated_at: then
  });
  let saved = false;
  db.beforeStatement = (sql) => {
    if (sql.startsWith("UPDATE fix_requests SET status = ?, assigned_to = ?")) saved = true;
    else if (saved && sql === "SELECT * FROM fix_requests WHERE id = ? LIMIT 1") {
      saved = false;
      db.sqlite.prepare("DELETE FROM fix_requests WHERE id = ?").run(id);
    }
  };
  const response = await app.fetch(
    new Request(`${ORIGIN}/admin/fix-requests/${id}`, {
      method: "PATCH",
      headers: {
        authorization: "Bearer admin-token",
        origin: ORIGIN,
        "cf-connecting-ip": "203.0.113.9",
        "content-type": "application/json"
      },
      body: JSON.stringify({ status: "in_progress" })
    }),
    env,
    ctx
  );
  db.beforeStatement = null;
  assert.equal(response.status, 404, "the order went away after its status was saved");
  assert.deepEqual(await response.json(), { error: "Fix request not found." });
});
