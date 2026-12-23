import assert from "node:assert/strict";
import { test } from "node:test";
import fc from "fast-check";
import { init } from "z3-solver";
import * as dodo from "../../shared/dodo.js";
import { EARLY_BIRD, earlyBirdOffer } from "../../shared/early-bird.js";
import {
  SEVERITY_STEPS,
  diminishing,
  scoreBreakdown,
  scoreFromPenalty,
  severityPenalty
} from "../../shared/fix-patterns.js";
import { runBounded } from "../../worker/lib/bounded.js";
import {
  DISPUTE_KEPT_EVENTS,
  FIX_KIT_UNLOCKED_STATUSES,
  hasPaidFixPackForReport
} from "../../worker/lib/paid-features.js";
import { fixPackScheduledPrice } from "../../worker/lib/plan-pricing.js";
import { processAuditJob } from "../../worker/routes/audits.js";
import { createTestD1 } from "../support/d1.mjs";

const QUARTERS = {
  critical: { first: 48, repeat: 16, cap: 112 },
  warning: { first: 20, repeat: 6, cap: 40 },
  notice: { first: 4, repeat: 1, cap: 12 }
};
const STEP_QUARTERS = { warning: 60, notice: 20 };
const SEVERITIES = Object.keys(QUARTERS);
const DAY = 86_400_000;

test("score: the real penalty and score functions match their integer models over the whole bounded range", () => {
  for (const severity of SEVERITIES) {
    const { first, repeat, cap } = QUARTERS[severity];
    for (let count = 0; count <= 100_000; count += 1) {
      assert.equal(severityPenalty(count, severity) * 4, count === 0 ? 0 : Math.min(cap, first + (count - 1) * repeat));
    }
  }
  for (let quarters = 0; quarters <= 400_000; quarters += 1) {
    assert.equal(Number((quarters / 4).toFixed(2)), quarters / 4);
    if (quarters <= 4000) {
      assert.equal(scoreFromPenalty(quarters / 4), Math.max(0, Math.min(100, Math.floor((402 - quarters) / 4))));
    }
  }
  const findings = Array.from({ length: 60 }, (_item, index) => ({
    title: `Issue ${index % 7} on /p${index}`,
    severity: SEVERITIES[index % 3]
  }));
  const bySeverity = { critical: 0, warning: 0, notice: 0 };
  for (let group = 0; group < 7; group += 1) {
    for (const severity of SEVERITIES) {
      bySeverity[severity] += severityPenalty(
        findings.filter((item, index) => index % 7 === group && item.severity === severity).length,
        severity
      );
    }
  }
  const expected =
    bySeverity.critical +
    diminishingModel(bySeverity.warning * 4, STEP_QUARTERS.warning) / 4 +
    diminishingModel(bySeverity.notice * 4, STEP_QUARTERS.notice) / 4;
  assert.equal(scoreBreakdown(findings).penalty, Number(expected.toFixed(2)));
});

/** @param {number} quarters
 * @param {number} step
 * @returns {number} the closed form of halving steps: k whole steps are worth step * (2 - 2^(1-k)), and the part of the
 * next step is worth 2^-k each; the engine stops counting after 21 steps.
 */
function diminishingModel(quarters, step) {
  const k = Math.floor(quarters / step);
  if (k > 20) return step * (2 - 2 ** -20);
  return step * (2 - 2 ** (1 - k)) + (quarters - k * step) * 2 ** -k;
}

test("score: warnings and notices count with halving steps that match their closed form, never go down, stay under twice the step and never take a score below 60", () => {
  for (const severity of ["warning", "notice"]) {
    const step = STEP_QUARTERS[severity];
    assert.equal(SEVERITY_STEPS[severity] * 4, step);
    let previous = -1;
    for (let quarters = 0; quarters <= 40_000; quarters += 1) {
      const value = diminishing(quarters / 4, step / 4) * 4;
      assert.equal(value, diminishingModel(quarters, step));
      assert.ok(value >= previous && value < 2 * step);
      if (quarters <= 2 * step) assert.ok(value > previous);
      previous = value;
    }
  }
  for (let quarters = 0; quarters <= 40_000; quarters += 1) {
    const points = quarters / 4;
    const penalty = diminishing(points, SEVERITY_STEPS.warning) + diminishing(points, SEVERITY_STEPS.notice);
    assert.ok(scoreFromPenalty(Number(penalty.toFixed(2))) >= 60);
  }
});

test("score proof (Z3): penalties are bounded, flat past their cap and monotone; the score is 0-100 and never rises with the penalty or falls when findings are fixed", async () => {
  const { Context } = await init();
  const Z = Context("score");
  const unsat = async (...negation) => {
    const solver = new Z.Solver();
    solver.add(...negation);
    assert.equal(await solver.check(), "unsat");
  };
  const penalty = (count, severity) => {
    const { first, repeat, cap } = QUARTERS[severity];
    const raw = Z.Int.val(first).add(count.sub(1).mul(repeat));
    return Z.If(count.eq(0), Z.Int.val(0), Z.If(raw.lt(cap), raw, Z.Int.val(cap)));
  };
  const score = (quarters) => {
    const rounded = Z.Int.val(402).sub(quarters).div(4);
    return Z.If(rounded.gt(100), Z.Int.val(100), Z.If(rounded.lt(0), Z.Int.val(0), rounded));
  };
  const count = Z.Int.const("count");
  for (const severity of SEVERITIES) {
    const value = penalty(count, severity);
    const { cap } = QUARTERS[severity];
    await unsat(count.ge(0), Z.Or(value.lt(0), value.gt(cap), penalty(count.add(1), severity).lt(value)));
    await unsat(count.ge(100_000), Z.Not(value.eq(cap)));
  }
  const low = Z.Int.const("low");
  const high = Z.Int.const("high");
  await unsat(low.ge(0), high.ge(low), Z.Or(score(high).gt(score(low)), score(low).lt(0), score(low).gt(100)));
  const was = SEVERITIES.map((severity) => Z.Int.const(`was_${severity}`));
  const now = SEVERITIES.map((severity) => Z.Int.const(`now_${severity}`));
  const sum = (counts) =>
    counts.reduce((total, item, index) => total.add(penalty(item, SEVERITIES[index])), Z.Int.val(0));
  await unsat(...now.flatMap((item, index) => [item.ge(0), item.le(was[index])]), sum(now).gt(sum(was)));
});

async function runSchedule(count, limit, choices, failAt) {
  const pending = [];
  const started = [];
  const state = { inFlight: 0, peak: 0, failed: false, startedAfterFailure: false };
  const run = runBounded(
    Array.from({ length: count }, (_item, index) => index),
    limit,
    (item) =>
      new Promise((resolve, reject) => {
        if (state.failed) state.startedAfterFailure = true;
        started.push(item);
        state.inFlight += 1;
        state.peak = Math.max(state.peak, state.inFlight);
        pending.push({ item, resolve, reject });
      })
  );
  let outcome;
  run.then(
    (value) => (outcome = { value }),
    (error) => (outcome = { error })
  );
  const branching = [];
  for (let step = 0; ; step += 1) {
    await new Promise((resolve) => setImmediate(resolve));
    if (!pending.length) break;
    branching.push(pending.length);
    const [task] = pending.splice(choices[step] ?? 0, 1);
    state.inFlight -= 1;
    if (task.item === failAt) {
      state.failed = true;
      task.reject(new Error(`task ${task.item}`));
    } else task.resolve(task.item * 10);
  }
  await new Promise((resolve) => setImmediate(resolve));
  return { ...state, outcome, started, branching };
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
      for (let alternative = 1; alternative < result.branching[step]; alternative += 1) {
        stack.push([...prefix, ...Array(step - prefix.length).fill(0), alternative]);
      }
    }
  }
  return schedules;
}

test("runBounded model check: every completion order of up to 5 tasks, any limit, and a failure at any position", async () => {
  const width = (count, limit) => Math.min(count, Math.max(1, Math.trunc(limit) || 1));
  const range = (count) => Array.from({ length: count }, (_item, index) => index);
  let total = 0;
  for (let count = 0; count <= 5; count += 1) {
    for (const limit of [0, 1, 2, 3, 4, -1, 2.7, Number.NaN, 10]) {
      total += await explore(count, limit, -1, (result) => {
        assert.equal(result.peak, width(count, limit));
        assert.deepEqual(
          [...result.started].sort((left, right) => left - right),
          range(count)
        );
        assert.deepEqual(
          result.outcome?.value,
          range(count).map((index) => index * 10)
        );
      });
      if (![1, 2, 3].includes(limit)) continue;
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
  assert.ok(total >= 450, `explored ${total} schedules`);
});

test("early bird proof: badge and charged price agree at every boundary of every launch date 2026-2030", () => {
  for (let day = Date.UTC(2026, 0, 1); day <= Date.UTC(2030, 11, 31); day += DAY) {
    const date = new Date(day).toISOString().slice(0, 10);
    const ends = day + EARLY_BIRD.days * DAY;
    for (const time of [day - 1, day, day + 1, (day + ends) / 2, ends - 1, ends, ends + 1, ends + 365 * DAY]) {
      const now = new Date(time);
      const offer = earlyBirdOffer(date, now);
      const charged = fixPackScheduledPrice(date, now).amountMinor / 100;
      assert.equal(offer !== null, time >= day && time < ends, `${date} ${now.toISOString()}`);
      assert.equal(charged, time >= ends ? EARLY_BIRD.regularPrice : EARLY_BIRD.price);
      if (offer) assert.equal(offer.endsAt, new Date(ends).toISOString());
    }
  }
  for (const value of [undefined, "", "2026-13-40", "soon", "2026-1-1"]) {
    assert.equal(earlyBirdOffer(value, new Date()), null);
    assert.equal(fixPackScheduledPrice(value, new Date()).amountMinor, EARLY_BIRD.price * 100);
  }
});

test("Dodo event proof: every event class is disjoint, and a dispute keeps the money exactly when Dodo says it was resolved our way", () => {
  const classes = Object.entries(dodo).filter(
    ([name, value]) => /^DODO_.*_EVENTS$/.test(name) && name !== "DODO_SUBSCRIPTION_EVENTS" && value instanceof Set
  );
  assert.ok(classes.length >= 10);
  const owner = new Map();
  for (const [name, events] of classes) {
    for (const event of events) {
      assert.equal(owner.get(event), undefined, `${event} is in ${owner.get(event)} and ${name}`);
      owner.set(event, name);
    }
  }
  assert.deepEqual([...DISPUTE_KEPT_EVENTS].sort(), [...dodo.DODO_DISPUTE_RESOLVED_EVENTS].sort());
});

test("money proof (exhaustive, real SQLite): the paid_owners view and the per-report unlock agree on every order state", async () => {
  const db = createTestD1();
  const env = { WAITLIST_DB: db };
  const statuses = ["new", "checkout_created", ...FIX_KIT_UNLOCKED_STATUSES, "refunded", "cancelled", "failed"];
  const disputes = [null, "", ...dodo.DODO_DISPUTE_EVENTS, ...dodo.DODO_DISPUTE_RESOLVED_EVENTS, "dispute.unknown"];
  let index = 0;
  for (const status of statuses) {
    for (const disputeEvent of disputes) {
      for (const refunded of [false, true]) {
        for (const isTest of [0, 1]) {
          index += 1;
          const owner = `o${index}@example.com`;
          db.seed("fix_requests", {
            id: `fr-${index}`,
            report_id: `r-${index}`,
            owner_email: owner,
            target_url: "https://example.com/",
            target_host: "example.com",
            status,
            is_test: isTest,
            dispute_event: disputeEvent,
            refunded_at: refunded ? "2026-01-02T00:00:00.000Z" : null,
            paid_at: "2026-01-01T00:00:00.000Z"
          });
          const moneyKept =
            FIX_KIT_UNLOCKED_STATUSES.includes(status) &&
            !refunded &&
            (!disputeEvent || dodo.DODO_DISPUTE_RESOLVED_EVENTS.has(disputeEvent));
          const label = JSON.stringify({ status, disputeEvent, refunded, isTest });
          assert.equal(await hasPaidFixPackForReport(env, owner, `r-${index}`), moneyKept, label);
          assert.equal(
            db.rows("SELECT 1 FROM paid_owners WHERE owner_email = ?", owner).length === 1,
            moneyKept && !isTest,
            label
          );
        }
      }
    }
  }
});

test("fair share model check: under any order of deliveries, redeliveries, busy browsers and failures, no customer runs more than 2 audits and no queued audit is dropped", async () => {
  const db = createTestD1();
  const owners = ["a@example.com", "b@example.com"];
  const jobId = (index) => `00000000-0000-4000-8000-${String(index).padStart(12, "0")}`;
  const step = fc.oneof(
    fc.record({ kind: fc.constant("deliver"), pick: fc.nat() }),
    fc.record({ kind: fc.constant("redeliver"), pick: fc.nat() }),
    fc.record({ kind: fc.constant("finish"), pick: fc.nat(), busy: fc.boolean() })
  );
  await fc.assert(
    fc.asyncProperty(
      fc.array(fc.integer({ min: 0, max: 1 }), { minLength: 1, maxLength: 7 }),
      fc.array(step, { maxLength: 30 }),
      async (jobOwners, steps) => {
        db.sqlite.exec("DELETE FROM audit_jobs");
        const queue = [];
        const gates = new Map();
        const work = new Map();
        const now = new Date().toISOString();
        jobOwners.forEach((owner, index) => {
          db.seed("audit_jobs", {
            id: jobId(index),
            owner_email: owners[owner],
            owner_session_hash: "s",
            access_mode: "self-serve",
            target_url: "https://example.com/",
            target_host: "example.com",
            status: "queued",
            max_pages: 1,
            created_at: now,
            updated_at: now,
            expires_at: now
          });
          queue.push(jobId(index));
        });
        const env = { WAITLIST_DB: db, AUDIT_QUEUE: { send: async (message) => void queue.push(message.jobId) } };
        const deliver = async (id) => {
          let reached;
          const atGate = new Promise((resolve) => (reached = resolve));
          const runAudit = () =>
            new Promise((_resolve, reject) => {
              gates.set(id, reject);
              reached();
            });
          const done = processAuditJob(env, id, { privateAddressResolver: async () => false, runAudit });
          if ((await Promise.race([done.then(() => "done"), atGate.then(() => "gate")])) === "gate") work.set(id, done);
        };
        const check = () => {
          const running = db.rows("SELECT id, owner_email FROM audit_jobs WHERE status = 'running'");
          for (const owner of owners) assert.ok(running.filter((row) => row.owner_email === owner).length <= 2, owner);
          assert.deepEqual(running.map((row) => row.id).sort(), [...gates.keys()].sort());
          for (const { id } of db.rows("SELECT id FROM audit_jobs WHERE status = 'queued'"))
            assert.ok(queue.includes(id), id);
        };
        const finish = async (id, busy) => {
          const reject = gates.get(id);
          gates.delete(id);
          reject(Object.assign(new Error(busy ? "busy" : "boom"), busy ? { code: "BROWSER_BUSY" } : {}));
          await work.get(id);
        };
        const quiet = console.error;
        console.error = () => {};
        try {
          for (const action of steps) {
            if (action.kind === "deliver" && queue.length)
              await deliver(queue.splice(action.pick % queue.length, 1)[0]);
            if (action.kind === "redeliver") await deliver(jobId(action.pick % jobOwners.length));
            if (action.kind === "finish" && gates.size) {
              const ids = [...gates.keys()];
              await finish(ids[action.pick % ids.length], action.busy);
            }
            check();
          }
          for (let round = 0; round < 50 && (queue.length || gates.size); round += 1) {
            for (const id of queue.splice(0)) await deliver(id);
            for (const id of [...gates.keys()]) await finish(id, false);
            check();
          }
        } finally {
          console.error = quiet;
        }
        assert.deepEqual(db.rows("SELECT id FROM audit_jobs WHERE status IN ('queued', 'running')"), []);
      }
    ),
    { numRuns: 40 }
  );
});
