import assert from "node:assert/strict";
import test from "node:test";
import { GOOGLE_UPDATES, updatesDuring } from "../shared/google-updates.js";

test("the December 2026 spam update is over, so late-December changes are not put down to it", () => {
  const spam = GOOGLE_UPDATES.find((entry) => entry.name === "December 2026 spam update");
  assert.equal(spam?.end, "2026-12-09");
  const names = updatesDuring(GOOGLE_UPDATES, "2026-12-20", "2026-12-26").map((entry) => entry.name);
  assert.equal(names.includes("December 2026 spam update"), false);
});
