import assert from "node:assert/strict";
import test from "node:test";
import { FIX_REQUEST_STATUSES, fixRequestStatusLabel } from "../shared/fulfillment.js";
import { checkoutMessage, statusLabel } from "../src/lib/labels.js";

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
