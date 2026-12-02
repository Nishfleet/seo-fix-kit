import assert from "node:assert/strict";
import { test } from "node:test";
import { runBounded } from "../../worker/lib/bounded.js";

const flush = () => new Promise((resolve) => setImmediate(resolve));

async function runSchedule(count, limit, choices, failAt) {
  const pending = [];
  const started = [];
  let inFlight = 0;
  let peak = 0;
  let failedSeen = false;
  let startedAfterFailure = false;
  const run = runBounded(
    Array.from({ length: count }, (_item, index) => index),
    limit,
    (item) =>
      new Promise((resolve, reject) => {
        if (failedSeen) startedAfterFailure = true;
        started.push(item);
        inFlight += 1;
        peak = Math.max(peak, inFlight);
        pending.push({ item, resolve, reject });
      })
  );
  let outcome;
  run.then(
    (value) => (outcome = { value }),
    (error) => (outcome = { error })
  );
  const branching = [];
  let step = 0;
  for (;;) {
    await flush();
    if (!pending.length) break;
    const choice = choices[step] ?? 0;
    branching.push(pending.length);
    const [task] = pending.splice(choice, 1);
    inFlight -= 1;
    if (task.item === failAt) {
      failedSeen = true;
      task.reject(new Error(`task ${task.item}`));
    } else {
      task.resolve(task.item * 10);
    }
    step += 1;
  }
  await flush();
  return { outcome, started, peak, branching, startedAfterFailure };
}

async function explore(count, limit, failAt, check) {
  const stack = [[]];
  let schedules = 0;
  while (stack.length) {
    const prefix = stack.pop();
    const result = await runSchedule(count, limit, prefix, failAt);
    schedules += 1;
    check(result);
    for (let step = prefix.length; step < result.branching.length; step += 1) {
      const zeros = Array(step - prefix.length).fill(0);
      for (let alternative = 1; alternative < result.branching[step]; alternative += 1) {
        stack.push([...prefix, ...zeros, alternative]);
      }
    }
  }
  return schedules;
}

const width = (count, limit) => Math.min(count, Math.max(1, Math.trunc(limit) || 1));
const LIMITS = [0, 1, 2, 3, 4, -1, 2.7, Number.NaN, 10];

test("bounded model check: every completion order of up to 5 tasks stays under the limit and keeps input order", async () => {
  let total = 0;
  for (let count = 0; count <= 5; count += 1) {
    for (const limit of LIMITS) {
      total += await explore(count, limit, -1, (result) => {
        assert.ok(result.peak <= width(count, limit), `peak ${result.peak} for ${count}/${limit}`);
        if (count > 0) assert.equal(result.peak, width(count, limit));
        assert.deepEqual(
          [...result.started].sort((left, right) => left - right),
          Array.from({ length: count }, (_item, index) => index)
        );
        assert.deepEqual(
          result.outcome?.value,
          Array.from({ length: count }, (_item, index) => index * 10)
        );
      });
    }
  }
  assert.ok(total >= 450, `explored ${total} schedules`);
});

test("bounded model check: after any task fails, no new task starts and the run rejects with that failure", async () => {
  for (let count = 1; count <= 5; count += 1) {
    for (const limit of [1, 2, 3]) {
      for (let failAt = 0; failAt < count; failAt += 1) {
        await explore(count, limit, failAt, (result) => {
          assert.equal(result.startedAfterFailure, false);
          assert.ok(result.peak <= width(count, limit));
          assert.equal(result.outcome?.error?.message, `task ${failAt}`);
          assert.equal(new Set(result.started).size, result.started.length);
        });
      }
    }
  }
});
