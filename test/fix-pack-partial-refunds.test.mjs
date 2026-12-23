import assert from "node:assert/strict";
import test from "node:test";
import { hasPaidFixPackForReport } from "../worker/lib/paid-features.js";
import { OWNER, REPORT_ID, boughtFixPack, dodoEvents, send, stubDodo, webhook } from "./support/dodo-fix-pack.mjs";

const refund = (refundId, amount, extra = {}) => ({
  type: "refund.succeeded",
  data: {
    payment_id: "pay_1",
    refund_id: refundId,
    total_amount: amount,
    currency: "USD",
    brand_id: "brand-1",
    ...extra
  }
});

async function paidOrder(t) {
  t.after(stubDodo());
  const world = await boughtFixPack();
  const events = dodoEvents(world.order, world.item);
  const paid = await send(world.env, webhook(events.paid, "wh_paid"));
  assert.equal(paid.body?.paid, true, JSON.stringify(paid.body));
  const order = () => world.db.rows("SELECT status, refund_amount, refunded_at FROM fix_requests")[0];
  return { ...world, order };
}

test("a partial refund sent again under a new webhook id is counted once", async (t) => {
  const { env, order } = await paidOrder(t);
  await send(env, webhook(refund("ref_a", 1000, { is_partial: true }), "wh_a"));
  await send(env, webhook(refund("ref_b", 1000, { is_partial: true }), "wh_b"));
  const again = await send(env, webhook(refund("ref_a", 1000, { is_partial: true }), "wh_a_again"));
  assert.equal(again.status, 200);
  assert.deepEqual(order(), { status: "paid", refund_amount: 2000, refunded_at: null });
  assert.equal(await hasPaidFixPackForReport(env, OWNER, REPORT_ID), true);
});

test("partial refunds that add up to the price refund the order and lock the kit", async (t) => {
  const { env, order } = await paidOrder(t);
  await send(env, webhook(refund("ref_a", 4900, { is_partial: true }), "wh_a"));
  await send(env, webhook(refund("ref_b", 5000, { is_partial: true }), "wh_b"));
  const row = order();
  assert.equal(row.status, "refunded");
  assert.equal(row.refund_amount, 9900);
  assert.ok(row.refunded_at);
  assert.equal(await hasPaidFixPackForReport(env, OWNER, REPORT_ID), false);
});

test("a full refund sent twice keeps the refunded amount at the price", async (t) => {
  const { env, order } = await paidOrder(t);
  await send(env, webhook(refund("ref_full", 9900), "wh_full"));
  await send(env, webhook(refund("ref_full", 9900), "wh_full_again"));
  assert.equal(order().refund_amount, 9900);
  assert.equal(order().status, "refunded");
});
