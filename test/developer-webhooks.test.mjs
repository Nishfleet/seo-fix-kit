import assert from "node:assert/strict";
import test from "node:test";
import { DEVELOPER_WEBHOOK_EVENTS } from "../src/developer-webhooks.js";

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
