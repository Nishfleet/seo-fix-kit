import assert from "node:assert/strict";
import test from "node:test";
import { INTEGRATIONS } from "../shared/integrations-catalog.js";
import { TRACKERS } from "../shared/trackers.js";

test("every task tracker we can push to is listed as a live integration", () => {
  const live = new Set(INTEGRATIONS.filter((item) => item.status === "live").map((item) => item.slug));
  for (const provider of Object.keys(TRACKERS)) {
    assert.ok(live.has(provider), `${provider} is missing from the integrations catalogue`);
  }
});
