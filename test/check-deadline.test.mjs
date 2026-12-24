import assert from "node:assert/strict";
import test from "node:test";
import { deadline, runWithin } from "../shared/deadline.js";
import { requestCheck } from "../shared/public-check/client.js";

test("work that finishes in time returns its value and its errors as they are", async () => {
  assert.deepEqual(await runWithin(async () => 42, 1000), { value: 42 });
  await assert.rejects(
    runWithin(async () => {
      throw new Error("broke");
    }, 1000),
    /broke/
  );
});

test("work that runs past its deadline is told to stop and reported as a timeout", async () => {
  let seen = null;
  const result = await runWithin(
    (signal) =>
      new Promise(() => {
        seen = signal;
      }),
    20
  );
  assert.deepEqual(result, { stopped: "timeout" });
  assert.equal(seen.aborted, true);
});

test("a cancelled deadline says cancelled, not timeout", () => {
  const limit = deadline(1000);
  assert.equal(limit.stopped(), "");
  limit.cancel();
  limit.clear();
  assert.equal(limit.signal.aborted, true);
  assert.equal(limit.stopped(), "cancelled");
});

test("a check the browser waits on too long becomes a retryable took-too-long failure", async () => {
  const saved = globalThis.fetch;
  let signal = null;
  globalThis.fetch = (_url, init) => {
    signal = init.signal;
    return new Promise(() => {});
  };
  try {
    const { failure } = await requestCheck("https://example.com/", () => {}, { waitMs: 20 });
    assert.equal(failure.code, "CLIENT_TIMEOUT");
    assert.equal(failure.title, "The check took too long");
    assert.match(failure.message, /90 seconds/);
    assert.equal(failure.retryable, true);
    assert.equal(signal.aborted, true, "the request itself is aborted");
  } finally {
    globalThis.fetch = saved;
  }
});
