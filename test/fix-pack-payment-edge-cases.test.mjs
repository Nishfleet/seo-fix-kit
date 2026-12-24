import assert from "node:assert/strict";
import test from "node:test";
import { hasPaidFixPackForReport } from "../worker/lib/paid-features.js";
import { OWNER, REPORT_ID, boughtFixPack, dodoEvents, send, stubDodo, webhook } from "./support/dodo-fix-pack.mjs";

async function order(t) {
  t.after(stubDodo());
  const world = await boughtFixPack();
  const events = dodoEvents(world.order, world.item);
  const row = () => world.db.rows("SELECT * FROM fix_requests")[0];
  const receipt = (id) =>
    world.db.rows("SELECT status, error FROM dodo_webhook_events WHERE webhook_id = ?", id)[0] || null;
  const logged = (event) =>
    world.db.rows("SELECT reason FROM fix_request_events WHERE event = ?", event).map((entry) => entry.reason);
  return { ...world, events, row, receipt, logged };
}

const withPayment = (event, data) => ({ ...event, data: { ...event.data, ...data } });

test("a second payment for an already-paid Fix Pack is kept apart as a duplicate that needs a refund", async (t) => {
  const { env, db, events, row, receipt, logged } = await order(t);
  await send(env, webhook(events.paid, "wh_paid"));
  const second = await send(env, webhook(withPayment(events.paid, { payment_id: "pay_2" }), "wh_paid_2"));
  assert.equal(second.status, 200);
  assert.equal(row().payment_id, "pay_1", "the order keeps its first payment");
  assert.deepEqual(db.rows("SELECT payment_id, role FROM fix_request_payments ORDER BY payment_id"), [
    { payment_id: "pay_1", role: "primary" },
    { payment_id: "pay_2", role: "duplicate" }
  ]);
  assert.deepEqual(logged("duplicate_payment"), ["duplicate_payment_needs_refund"]);
  assert.equal(receipt("wh_paid_2").status, "error", "the receipt stays flagged until the duplicate is refunded");
  assert.match(receipt("wh_paid_2").error, /duplicate_payment_needs_refund: pay_2 \(kept pay_1\)/);
});

test("a refund that arrives before its payment is applied once the payment lands", async (t) => {
  const { env, events, row, receipt } = await order(t);
  const early = await send(env, webhook(events.fullRefund, "wh_refund"));
  assert.notEqual(early.status, 500);
  assert.equal(receipt("wh_refund").status, "error", "the early refund waits for its payment");
  await send(env, webhook(events.paid, "wh_paid"));
  assert.equal(row().status, "refunded");
  assert.ok(row().refunded_at);
  assert.equal(receipt("wh_refund").status, "processed");
  assert.equal(await hasPaidFixPackForReport(env, OWNER, REPORT_ID), false);
});

for (const [label, data, pattern] of [
  ["under half the checkout price", { total_amount: 4000 }, /under half of the expected 9900 USD/],
  ["in another currency", { currency: "EUR" }, /paid 9900 EUR, checkout expected 9900 USD/]
]) {
  test(`a payment ${label} unlocks the order but flags the receipt for the admin`, async (t) => {
    const { env, events, row, receipt } = await order(t);
    assert.equal(row().expected_amount, 9900, "checkout recorded the price it quoted");
    await send(env, webhook(withPayment(events.paid, data), "wh_paid"));
    assert.equal(row().status, "paid");
    assert.equal(receipt("wh_paid").status, "error");
    assert.match(receipt("wh_paid").error, pattern);
  });
}

test("a payment on a checkout that a newer checkout replaced is recorded with that reason", async (t) => {
  const { env, db, events, row } = await order(t);
  db.sqlite.exec("UPDATE fix_requests SET checkout_session_id = 'cs_newer'");
  await send(env, webhook(withPayment(events.paid, { checkout_session_id: "cs_1" }), "wh_paid"));
  const paid = row();
  assert.equal(paid.status, "paid", "the customer paid, so the order unlocks");
  assert.equal(paid.status_reason, "checkout_session_superseded");
});

test("refund.failed on a delivered Fix Pack marks the refund failed and keeps the delivery date", async (t) => {
  const { env, db, events, row } = await order(t);
  await send(env, webhook(events.paid, "wh_paid"));
  const deliveredAt = new Date().toISOString();
  db.sqlite.exec(`UPDATE fix_requests SET status = 'delivered', delivered_at = '${deliveredAt}'`);
  await send(env, webhook(events.refundFailed, "wh_refund_failed"));
  assert.equal(row().status, "refund_failed");
  assert.equal(row().delivered_at, deliveredAt);
  assert.equal(row().refunded_at, null);
});

test("a webhook drill aimed at a real customer's order is ignored", async (t) => {
  const { env, events, row, logged } = await order(t);
  const drill = withPayment(events.paid, { metadata: { ...events.paid.data.metadata, webhook_drill: "true" } });
  const response = await send(env, webhook(drill, "wh_drill"));
  assert.equal(response.status, 200);
  assert.equal(row().status, "checkout_created");
  assert.equal(row().paid_at, null);
  assert.deepEqual(logged("payment_identity_rejected"), ["webhook_drill_requires_test_request"]);
});
