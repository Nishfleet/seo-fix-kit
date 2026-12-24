import assert from "node:assert/strict";
import test from "node:test";
import fc from "fast-check";
import { hasPaidFixPackForReport } from "../worker/lib/paid-features.js";
import { canReach, FIX_REQUEST_STATUSES } from "../shared/billing-states.js";
import { boughtFixPack, dodoEvents, OWNER, REPORT_ID, send, stubDodo, webhook } from "./support/dodo-fix-pack.mjs";

/** @param {any} order @param {any} item */
function fixPackEvents(order, item) {
  const events = dodoEvents(order, item);
  const money = (extra) => ({ payment_id: "pay_1", currency: "USD", brand_id: "brand-1", ...extra });
  return {
    ...events,
    paidRedelivered: events.paid,
    disputeAccepted: { type: "dispute.accepted", data: money({ dispute_id: "dsp_1" }) },
    disputeCancelled: { type: "dispute.cancelled", data: money({ dispute_id: "dsp_1" }) },
    disputeExpired: { type: "dispute.expired", data: money({ dispute_id: "dsp_1" }) }
  };
}

const NON_TERMINAL = [
  "paid",
  "paidRedelivered",
  "processing",
  "failedRetry",
  "partialRefund",
  "fullRefund",
  "refundFailed"
];
const DISPUTE_OPEN = ["disputeOpened", "disputeChallenged"];
const DISPUTE_RESOLVED = ["disputeWon", "disputeCancelled", "disputeExpired"];
const DISPUTE_FORFEIT = ["disputeLost", "disputeAccepted"];

const deliveries = fc
  .record({
    outcome: fc.constantFrom("none", ...DISPUTE_RESOLVED, ...DISPUTE_FORFEIT),
    later: fc.constantFrom("none", ...DISPUTE_RESOLVED),
    picks: fc.array(fc.constantFrom(...NON_TERMINAL, ...DISPUTE_OPEN, "outcome", "later"), {
      minLength: 1,
      maxLength: 12
    })
  })
  .map(({ outcome, later, picks }) =>
    picks
      .map((pick) => (pick === "outcome" ? outcome : pick === "later" ? later : pick))
      .filter((pick) => pick !== "none")
  );

function expectedAccess(seen) {
  if (!seen.has("paid") && !seen.has("paidRedelivered")) return false;
  if (seen.has("fullRefund") || seen.has("refundFailed")) return false;
  if (DISPUTE_FORFEIT.some((name) => seen.has(name))) return false;
  const disputed = DISPUTE_OPEN.some((name) => seen.has(name));
  return !disputed || DISPUTE_RESOLVED.some((name) => seen.has(name));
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
        const events = fixPackEvents(order, item);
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
          assert.equal(
            Boolean(row.paid_at),
            seen.has("paid") || seen.has("paidRedelivered"),
            "paid_at is set exactly when the payment arrived"
          );
        }
        const [row] = db.rows("SELECT * FROM fix_requests");
        const unlocked = await hasPaidFixPackForReport(env, OWNER, REPORT_ID);
        assert.equal(
          unlocked,
          expectedAccess(seen),
          `after ${sequence.join(", ")}: status ${row.status}, dispute ${row.dispute_event}, refunded ${row.refunded_at}`
        );
        if ((seen.has("paid") || seen.has("paidRedelivered")) && seen.has("fullRefund"))
          assert.ok(row.refunded_at, "a full refund is recorded");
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
