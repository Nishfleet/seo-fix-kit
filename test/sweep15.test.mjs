import assert from "node:assert/strict";
import test from "node:test";
import { isPartialRefund } from "../worker/routes/billing/payment-records.js";

test("partial refunds that add up to the full price count as a full refund", () => {
  const order = { payment_amount: 29900, payment_currency: "USD", refund_amount: null, refund_id: "" };
  assert.equal(isPartialRefund(order, { amount: 15000, currency: "USD", refundId: "r1", isPartialRefund: true }), true);
  const afterFirst = { ...order, refund_amount: 15000, refund_id: "r1" };
  assert.equal(
    isPartialRefund(afterFirst, { amount: 14900, currency: "USD", refundId: "r2", isPartialRefund: true }),
    false
  );
  assert.equal(
    isPartialRefund(afterFirst, { amount: 10000, currency: "USD", refundId: "r2", isPartialRefund: true }),
    true
  );
  assert.equal(
    isPartialRefund(afterFirst, { amount: 15000, currency: "USD", refundId: "r1", isPartialRefund: true }),
    true
  );
  assert.equal(isPartialRefund(order, { amount: 29900, currency: "USD", refundId: "r3" }), false);
});
