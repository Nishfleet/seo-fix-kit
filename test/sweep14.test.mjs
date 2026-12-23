import assert from "node:assert/strict";
import test from "node:test";
import { checkoutReturnNotice } from "../src/lib/labels.js";

test("billing explains each checkout return and waits for the plan to turn on", () => {
  assert.equal(checkoutReturnNotice("proof_monitoring-return").waiting, true);
  assert.equal(checkoutReturnNotice("monitoring-return", { monitoringActive: true }).tone, "success");
  assert.equal(checkoutReturnNotice("agency_workspace-return", { monitoringActive: true }).waiting, true);
  assert.equal(
    checkoutReturnNotice("agency_workspace-return", { agencyActive: true }).text,
    "Thanks. Agency Workspace is on."
  );
  assert.match(checkoutReturnNotice("cancelled").text, /haven’t been charged/);
  assert.equal(checkoutReturnNotice("expired").tone, "error");
  assert.equal(checkoutReturnNotice("addon-return"), null);
  assert.equal(checkoutReturnNotice(""), null);
});
