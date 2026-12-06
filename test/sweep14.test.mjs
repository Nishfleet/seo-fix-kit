import assert from "node:assert/strict";
import test from "node:test";
import { checkoutReturnNotice } from "../src/lib/labels.js";
import { DEVELOPER_WEBHOOK_EVENTS } from "../src/developer-webhooks.js";
import worker from "../worker/index.js";
import { createTestD1 } from "./support/d1.mjs";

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

test("webhooks added in the app subscribe to every documented alert", () => {
  for (const event of [
    "crawlers.silent",
    "connection.broken",
    "large_crawl.created",
    "large_crawl.ready_to_merge",
    "comment.mentioned"
  ]) {
    assert.ok(DEVELOPER_WEBHOOK_EVENTS.includes(event), event);
  }
});

test("old /report links from the extension go to the app report", async () => {
  const response = await worker.fetch(
    new Request("https://seofixkit.test/report/abc-123"),
    { WAITLIST_DB: createTestD1() },
    { waitUntil() {}, passThroughOnException() {} }
  );
  assert.equal(response.status, 301);
  assert.equal(new URL(response.headers.get("location"), "https://seofixkit.test").pathname, "/beta/reports/abc-123");
});
