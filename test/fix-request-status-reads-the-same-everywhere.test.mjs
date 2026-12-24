import assert from "node:assert/strict";
import test from "node:test";
import { FIX_REQUEST_STATUSES, fixRequestStatusLabel } from "../shared/fulfillment.js";
import { checkoutHeading, checkoutMessage, statusLabel } from "../src/lib/labels.js";

test("a Fix Pack request's status reads the same from the server as in the app", () => {
  for (const status of FIX_REQUEST_STATUSES) {
    assert.equal(fixRequestStatusLabel(status), statusLabel(status), status);
  }
});

test("a checkout the customer left unfinished says so, and doesn't read as open or in progress", () => {
  assert.equal(fixRequestStatusLabel("checkout_created"), "Checkout not finished");
  const message = checkoutMessage("checkout_created", false);
  assert.doesNotMatch(message, /open|prepar|progress/i);
  assert.match(message, /nothing has been charged/);
});

test("a buyer just back from checkout sees the payment being confirmed, not an unfinished checkout", () => {
  assert.equal(checkoutHeading("checkout_created", true, "Checkout not finished"), "Confirming payment");
  assert.equal(checkoutHeading("checkout_created", false, "Checkout not finished"), "Checkout not finished");
  assert.equal(checkoutHeading("paid", true, "Payment confirmed"), "Payment confirmed");
  assert.doesNotMatch(checkoutMessage("paid", false), /below|above/);
});
