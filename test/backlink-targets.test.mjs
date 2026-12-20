import assert from "node:assert/strict";
import test from "node:test";
import { backlinkTargetDomains } from "../shared/backlinks.js";

test("link jobs always scan our own site, plus stored and extra targets, once each", () => {
  assert.deepEqual(
    backlinkTargetDomains({}, ""),
    ["seofixkit.com"],
    "never zero targets, so the jobs never fail empty"
  );
  assert.deepEqual(backlinkTargetDomains({ domains: { "a.example": 1, "seofixkit.com": 2 } }, "b.example, a.example"), [
    "a.example",
    "seofixkit.com",
    "b.example"
  ]);
});
