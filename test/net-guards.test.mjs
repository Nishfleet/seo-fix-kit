import assert from "node:assert/strict";
import test from "node:test";
import { isRepeatSubmit } from "../src/lib/submit-guard.js";

test("a second submit of the same values within 300ms is a repeat", () => {
  const at = (ms, values = "a") => ({ at: ms, values });
  assert.equal(isRepeatSubmit(undefined, at(1000)), false);
  assert.equal(isRepeatSubmit(at(1000), at(1010)), true);
  assert.equal(isRepeatSubmit(at(1000), at(1299)), true);
  assert.equal(isRepeatSubmit(at(1000), at(1300)), false);
  assert.equal(isRepeatSubmit(at(1000), at(900)), false);
});

test("a quick second submit with new values goes through, so a form that clears and is filled again is never swallowed", () => {
  assert.equal(isRepeatSubmit({ at: 1000, values: "First note" }, { at: 1100, values: "Second note" }), false);
});

test("a failed import is tried again before it gives up", async () => {
  globalThis.window = { setTimeout: (run) => setTimeout(run, 0), addEventListener() {} };
  const { retryImport } = await import("../src/lib/lazy-retry.js");
  let calls = 0;
  const loaded = await retryImport(async () => {
    calls += 1;
    if (calls < 3) throw new Error("chunk missing");
    return { default: "page" };
  });
  assert.deepEqual(loaded, { default: "page" });
  assert.equal(calls, 3);
  calls = 0;
  await assert.rejects(
    retryImport(async () => {
      calls += 1;
      throw new Error("gone");
    }),
    /gone/
  );
  assert.equal(calls, 3);
});
