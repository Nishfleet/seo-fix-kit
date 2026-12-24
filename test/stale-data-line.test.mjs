import assert from "node:assert/strict";
import test from "node:test";
import { staleLine } from "../src/lib/stale-line.js";

test("figures that failed to refresh say when they are from: the time today, the day and time before", () => {
  const now = new Date(2026, 11, 23, 15, 30);
  assert.equal(staleLine(new Date(2026, 11, 23, 9, 5).getTime(), now), "Couldn’t refresh. Showing data from 09:05.");
  assert.equal(
    staleLine(new Date(2026, 11, 21, 18, 40).getTime(), now),
    "Couldn’t refresh. Showing data from 21 Dec, 18:40."
  );
  assert.equal(staleLine(0, now), "Couldn’t refresh. Showing the last data we loaded.");
});
