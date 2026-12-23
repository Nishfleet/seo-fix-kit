import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { OPENAPI } from "../shared/openapi.js";
import { WEBHOOK_EVENTS } from "../shared/webhook-events.js";

test("every webhook event is documented in OpenAPI, the agent text and skill.md", () => {
  assert.deepEqual(OPENAPI.components.schemas.WebhookEvent.enum, [...WEBHOOK_EVENTS]);
  const skill = readFileSync(new URL("../public/.well-known/skill.md", import.meta.url), "utf8");
  for (const event of WEBHOOK_EVENTS) assert.ok(skill.includes(`\`${event}\``), event);
});
