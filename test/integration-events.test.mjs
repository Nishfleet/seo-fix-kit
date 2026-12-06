import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test from "node:test";
import zapier from "../integrations/zapier/app.js";
import { EVENTS as zapierEvents } from "../integrations/zapier/events.js";
import { integrationEvents } from "../server/generate-integration-events.js";
import { WEBHOOK_EVENTS } from "../shared/webhook-events.js";

const require = createRequire(import.meta.url);
const { EVENTS: n8nEvents } = require("../integrations/n8n/nodes/events.js");
const { SeoFixKitTrigger } = require("../integrations/n8n/index.js");

test("Zapier and n8n offer every webhook event, generated from shared/webhook-events.js", () => {
  const expected = integrationEvents();
  assert.deepEqual(zapierEvents, expected, "run npm run integration-events");
  assert.deepEqual(n8nEvents, expected, "run npm run integration-events");
  assert.deepEqual(
    Object.values(zapier.triggers).map((trigger) => trigger.operation.sample.event),
    [...WEBHOOK_EVENTS]
  );
  const options = new SeoFixKitTrigger().description.properties.find((field) => field.name === "events").options;
  assert.deepEqual(
    options.map((option) => option.value),
    [...WEBHOOK_EVENTS]
  );
});

test("each Zapier trigger subscribes to its own event and has a stable key", async () => {
  const trigger = zapier.triggers.review_low_star.operation;
  const calls = [];
  const z = {
    request: async (options) => {
      calls.push(options);
      return { status: 200, data: { webhook: { id: "w1" } } };
    }
  };
  await trigger.performSubscribe(z, { targetUrl: "https://hooks.zapier.com/x" });
  assert.deepEqual(calls[0].json.events, ["review.low_star"]);
  assert.deepEqual(await trigger.performList(z), [], "no audit rows passed off as review samples");
  for (const key of ["audit_completed", "audit_failed", "critical_change", "traffic_dropped", "fix_regressed"])
    assert.ok(zapier.triggers[key], key);
  for (const key of Object.keys(zapier.triggers)) assert.match(key, /^[a-zA-Z][a-zA-Z0-9_]*$/);
});
