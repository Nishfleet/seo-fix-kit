import assert from "node:assert/strict";
import test from "node:test";
import { scaleDomain } from "../src/lib/chart-domain.js";

test("the score axis covers every point: 53 to 61 is labelled up to 65", () => {
  const { domain, ticks } = scaleDomain(51, 63);
  assert.deepEqual(domain, [50, 65]);
  assert.deepEqual(ticks, [50, 55, 60, 65]);
  assert.ok(ticks[ticks.length - 1] >= 61 && ticks[0] <= 53);
});
