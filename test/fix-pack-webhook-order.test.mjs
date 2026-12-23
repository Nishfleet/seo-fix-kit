import assert from "node:assert/strict";
import { createHmac, randomBytes } from "node:crypto";
import test from "node:test";
import fc from "fast-check";
import { app } from "../worker/index.js";
import { hasPaidFixPackForReport } from "../worker/lib/paid-features.js";
import { sha256Hex } from "../worker/lib/security.js";
import { canReach, FIX_REQUEST_STATUSES } from "../shared/billing-states.js";
import { createTestD1 } from "./support/d1.mjs";

const ORIGIN = "https://seofixkit.com";
const OWNER = "owner@example.com";
const REPORT_ID = "example-com-report-1";
const SECRET = `whsec_${randomBytes(24).toString("base64")}`;
const ENV = {
  DODO_SEOFIXKIT_API_KEY: "dodo-test-key",
  DODO_SEOFIXKIT_PRODUCT_FIX_PACK_ID: "pdt_fix_pack",
  DODO_SEOFIXKIT_PRODUCT_MONITORING_ID: "pdt_monitoring",
  DODO_SEOFIXKIT_BRAND_ID: "brand-1",
  DODO_SEOFIXKIT_ENVIRONMENT: "test",
  DODO_SEOFIXKIT_WEBHOOK_SECRET: SECRET
};

function stubDodo() {
  const original = globalThis.fetch;
  globalThis.fetch = async (input) => {
    const url = String(input instanceof Request ? input.url : input);
    if (url === "https://test.dodopayments.com/checkouts/preview") {
      return Response.json({ display_price: "$99.00", currency: "USD", total_amount: 9900 });
    }
    if (url === "https://test.dodopayments.com/checkouts") {
      return Response.json({ checkout_url: "https://test.dodopayments.com/session/cs_1", session_id: "cs_1" });
    }
    return new Response("unexpected outgoing request", { status: 599 });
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

async function boughtFixPack() {
  const db = createTestD1();
  const env = { ...ENV, WAITLIST_DB: db };
  const token = `session-${randomBytes(16).toString("hex")}`;
  const now = new Date().toISOString();
  db.insert("beta_sessions", {
    token_hash: await sha256Hex(token),
    owner_email: OWNER,
    access_mode: "self-serve",
    created_at: now,
    last_seen_at: now,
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
    created_at: now,
    updated_at: now,
    expires_at: new Date(Date.now() + 7 * 86_400_000).toISOString()
  });
  const started = await send(
    env,
    new Request(`${ORIGIN}/api/beta/fix-request`, {
      method: "POST",
      headers: { "x-beta-session": token, "content-type": "application/json" },
      body: JSON.stringify({ reportId: REPORT_ID })
    })
  );
  assert.equal(started.body?.mode, "checkout", JSON.stringify(started.body));
  const [order] = db.rows("SELECT * FROM fix_requests");
  const [item] = db.rows("SELECT * FROM repair_queue_items WHERE report_id = ?", REPORT_ID);
  return { db, env, order, item };
}

function dodoEvents(order, item) {
  const paid = {
    payment_id: "pay_1",
    checkout_session_id: order.checkout_session_id,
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
  const money = (extra) => ({ payment_id: "pay_1", currency: "USD", brand_id: "brand-1", ...extra });
  return {
    paid: { type: "payment.succeeded", data: paid },
    processing: { type: "payment.processing", data: { ...paid, status: "processing" } },
    failedRetry: {
      type: "payment.failed",
      data: { ...paid, payment_id: "pay_0", status: "failed" }
    },
    partialRefund: {
      type: "refund.succeeded",
      data: money({ refund_id: "ref_part", total_amount: 1000, is_partial: true })
    },
    fullRefund: { type: "refund.succeeded", data: money({ refund_id: "ref_full", total_amount: 9900 }) },
    refundFailed: { type: "refund.failed", data: money({ refund_id: "ref_bad", total_amount: 9900 }) },
    disputeOpened: { type: "dispute.opened", data: money({ dispute_id: "dsp_1" }) },
    disputeChallenged: { type: "dispute.challenged", data: money({ dispute_id: "dsp_1" }) },
    disputeWon: { type: "dispute.won", data: money({ dispute_id: "dsp_1" }) },
    disputeLost: { type: "dispute.lost", data: money({ dispute_id: "dsp_1" }) }
  };
}

const NON_TERMINAL = ["paid", "processing", "failedRetry", "partialRefund", "fullRefund", "refundFailed"];
const DISPUTE_OPEN = ["disputeOpened", "disputeChallenged"];

const deliveries = fc
  .record({
    outcome: fc.constantFrom("none", "disputeWon", "disputeLost"),
    picks: fc.array(fc.constantFrom(...NON_TERMINAL, ...DISPUTE_OPEN, "outcome"), { minLength: 1, maxLength: 12 })
  })
  .map(({ outcome, picks }) =>
    picks.map((pick) => (pick === "outcome" ? outcome : pick)).filter((pick) => pick !== "none")
  );

function expectedAccess(seen) {
  if (!seen.has("paid")) return false;
  if (seen.has("fullRefund") || seen.has("refundFailed")) return false;
  if (seen.has("disputeLost")) return false;
  const disputed = DISPUTE_OPEN.some((name) => seen.has(name));
  return !disputed || seen.has("disputeWon");
}

function orderState(db) {
  return {
    orders: db.rows("SELECT * FROM fix_requests ORDER BY id"),
    payments: db.rows("SELECT * FROM fix_request_payments ORDER BY payment_id"),
    ledger: db.rows("SELECT webhook_id, status FROM dodo_webhook_events ORDER BY webhook_id")
  };
}

test("Fix Pack webhooks in any order, sent any number of times, end in the state the money says", async () => {
  const restore = stubDodo();
  try {
    await fc.assert(
      fc.asyncProperty(deliveries, async (sequence) => {
        const { db, env, order, item } = await boughtFixPack();
        const events = dodoEvents(order, item);
        const seen = new Set();
        let paidAt = null;
        let status = db.rows("SELECT status FROM fix_requests")[0].status;
        for (const name of sequence) {
          const before = seen.has(name) ? orderState(db) : null;
          const result = await send(env, webhook(events[name], `wh_${name}`));
          assert.ok(result.status < 500, `${name} answered ${result.status}: ${JSON.stringify(result.body)}`);
          if (before) assert.deepEqual(orderState(db), before, `a repeated ${name} changed nothing`);
          seen.add(name);
          const [row] = db.rows("SELECT * FROM fix_requests");
          assert.ok(FIX_REQUEST_STATUSES.includes(row.status), `unknown status ${row.status}`);
          assert.ok(canReach("fix_requests", status, row.status), `${name} moved ${status} to ${row.status}`);
          status = row.status;
          if (paidAt) assert.equal(row.paid_at, paidAt, "paid_at never moves once set");
          paidAt = row.paid_at;
          assert.equal(Boolean(row.paid_at), seen.has("paid"), "paid_at is set exactly when the payment arrived");
        }
        const [row] = db.rows("SELECT * FROM fix_requests");
        const unlocked = await hasPaidFixPackForReport(env, OWNER, REPORT_ID);
        assert.equal(
          unlocked,
          expectedAccess(seen),
          `after ${sequence.join(", ")}: status ${row.status}, dispute ${row.dispute_event}, refunded ${row.refunded_at}`
        );
        if (seen.has("paid") && seen.has("fullRefund")) assert.ok(row.refunded_at, "a full refund is recorded");
      }),
      {
        numRuns: 200,
        examples: [
          [["disputeWon", "disputeOpened", "paid"]],
          [["paid", "disputeLost", "disputeChallenged"]],
          [["disputeLost", "disputeChallenged", "paid", "disputeChallenged", "paid"]],
          [["fullRefund", "paid", "paid", "fullRefund"]]
        ]
      }
    );
  } finally {
    restore();
  }
});
