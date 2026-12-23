import assert from "node:assert/strict";
import test from "node:test";
import worker from "../worker/index.js";
import { createTestD1 } from "./support/d1.mjs";

test("old /report links from the extension go to the app report", async () => {
  const response = await worker.fetch(
    new Request("https://seofixkit.test/report/abc-123"),
    { WAITLIST_DB: createTestD1() },
    { waitUntil() {}, passThroughOnException() {} }
  );
  assert.equal(response.status, 301);
  assert.equal(new URL(response.headers.get("location"), "https://seofixkit.test").pathname, "/beta/reports/abc-123");
});
