import assert from "node:assert/strict";
import test from "node:test";
import fc from "fast-check";
import { canReach, PLAN_PAUSED, PLAN_STATUSES } from "../shared/billing-states.js";
import {
  live,
  planWorld,
  PLANS,
  plans,
  replay,
  reversal,
  send,
  stubDodo,
  subscriptionEvent,
  webhook
} from "./support/dodo-plans.mjs";

const PERIOD_ENDS = [
  "2026-10-01T00:00:00.000Z",
  "2026-11-01T00:00:00.000Z",
  "2026-12-01T00:00:00.000Z",
  "2027-01-01T00:00:00.000Z"
];
const STARTS = ["active", "renewed", "unpaused"];
const ENDS = ["cancelled", "expired"];
const PRO_ENDS = ["refund.succeeded", "dispute.lost"];
const KINDS = [...STARTS, ...PLAN_PAUSED, ...ENDS];

const subscriptionStep = fc.record({
  plan: fc.constantFrom("pro", "agency"),
  kind: fc.constantFrom(...KINDS),
  end: fc.constantFrom(...PERIOD_ENDS)
});
const reversalStep = fc.record({
  reversal: fc.constantFrom("refund.succeeded", "dispute.opened", "dispute.lost", "dispute.won")
});
const repeatStep = fc.record({ repeat: fc.nat() });
const step = fc.oneof(
  { weight: 6, arbitrary: subscriptionStep },
  { weight: 2, arbitrary: reversalStep },
  { weight: 2, arbitrary: repeatStep }
);

const describe = (move) =>
  move.repeat !== undefined
    ? `repeat #${move.repeat}`
    : move.reversal || `${move.plan} ${move.kind} until ${move.end.slice(0, 7)}`;
const webhookStatus = (db, id) =>
  db.rows("SELECT status, error FROM dodo_webhook_events WHERE webhook_id = ?", id)[0] || {};
const rowFor = (rows, planName) => rows.find((row) => row.subscription_id === PLANS[planName].subscriptionId);
const isLive = (row) => Boolean(row && row.status === "active" && !row.revoked_at);

/** @param {ReturnType<typeof planWorld>} world @param {any[]} moves */
async function run(world, moves) {
  const { db, env } = world;
  const sent = [];
  const ended = new Set();
  const latestEnd = new Map();
  const statuses = new Map();
  for (const [index, move] of moves.entries()) {
    const story = moves
      .slice(0, index + 1)
      .map(describe)
      .join(" → ");
    const before = plans(db);
    const replayed = move.repeat !== undefined && sent.length ? sent[move.repeat % sent.length] : null;
    if (move.repeat !== undefined && !replayed) continue;
    const id = replayed ? replayed.id : `wh_${index}`;
    const payload = replayed
      ? replayed.payload
      : move.reversal
        ? reversal(move.reversal)
        : subscriptionEvent(move.plan, move.kind, move.end);
    const wasSettled = ["processed", "ignored"].includes(webhookStatus(db, id).status);
    const result = await send(env, webhook(payload, id));
    assert.ok(result.status < 500, `${story}: answered ${result.status} ${JSON.stringify(result.body)}`);
    if (!replayed) sent.push({ id, payload, move });
    const after = plans(db);
    const source = replayed ? replayed.move : move;

    if (replayed && wasSettled) assert.deepEqual(after, before, `${story}: a repeated webhook changed a plan`);

    for (const row of after) {
      assert.ok(PLAN_STATUSES.includes(row.status), `${story}: unknown plan status ${row.status}`);
      const was = statuses.get(row.id) || "";
      assert.ok(canReach("plans", was, row.status), `${story}: a plan moved ${was || "(new)"} to ${row.status}`);
      statuses.set(row.id, row.status);
      const stored = latestEnd.get(row.id) || "";
      if (row.current_period_end && stored) {
        assert.ok(
          row.current_period_end >= stored,
          `${story}: the paid-until date moved back from ${stored} to ${row.current_period_end}`
        );
      }
      if (row.current_period_end > stored) latestEnd.set(row.id, row.current_period_end);
    }

    assert.ok(live(db).length <= 1, `${story}: two live plans ${JSON.stringify(after)}`);

    if (source.plan && ENDS.includes(source.kind)) ended.add(source.plan);
    if (source.reversal && PRO_ENDS.includes(source.reversal)) ended.add("pro");
    for (const planName of ended) {
      assert.ok(!isLive(rowFor(after, planName)), `${story}: ${planName} ended, then came back`);
    }

    if (!replayed && source.plan && PLAN_PAUSED.includes(source.kind)) {
      const was = rowFor(before, source.plan);
      if ((isLive(was) || PLAN_PAUSED.includes(was?.status)) && source.end < was.current_period_end) {
        assert.deepEqual(rowFor(after, source.plan), was, `${story}: a pause from an older period changed the plan`);
      }
    }

    if (!replayed && source.plan && STARTS.includes(source.kind)) {
      const was = rowFor(before, source.plan);
      if (PLAN_PAUSED.includes(was?.status) && source.end < was.current_period_end) {
        assert.deepEqual(
          rowFor(after, source.plan),
          was,
          `${story}: a start from before the pause turned the plan back on`
        );
      }
    }

    if (!replayed && source.plan === "pro" && STARTS.includes(source.kind)) {
      const agencyLive = isLive(rowFor(before, "agency"));
      if (agencyLive) {
        assert.ok(!isLive(rowFor(after, "pro")), `${story}: Pro turned on while Agency was live`);
        if (!rowFor(before, "pro") && !ended.has("pro")) {
          assert.match(
            webhookStatus(db, id).error || "",
            /^duplicate_subscription_needs_cancel/,
            `${story}: a second plan raised no duplicate-plan alert`
          );
        }
      }
    }
  }
}

test("plans stay consistent under any sequence of plan, refund, dispute and repeated webhooks", async (t) => {
  const restore = stubDodo();
  t.after(restore);
  const sub = (plan, kind, month) => ({ plan, kind, end: PERIOD_ENDS[month] });
  await fc.assert(
    fc.asyncProperty(fc.array(step, { minLength: 1, maxLength: 14 }), async (moves) => run(planWorld(), moves)),
    {
      numRuns: 300,
      examples: [
        [[sub("pro", "active", 1), sub("pro", "renewed", 2), sub("pro", "on_hold", 1)]],
        [[sub("pro", "renewed", 2), sub("pro", "on_hold", 2), sub("pro", "on_hold", 1)]],
        [[sub("pro", "renewed", 2), sub("pro", "cancelled", 1)]],
        [[sub("agency", "active", 1), sub("pro", "active", 1)]],
        [[sub("pro", "active", 1), { reversal: "dispute.lost" }, { reversal: "dispute.won" }, { repeat: 0 }]],
        [[sub("pro", "active", 2), sub("pro", "on_hold", 2), sub("pro", "active", 1)]]
      ]
    }
  );
});

test("a late pause from an older period leaves an already paused plan as it is", async (t) => {
  const restore = stubDodo();
  t.after(restore);
  const [row] = await replay([
    ["pro", "active", PERIOD_ENDS[1]],
    ["pro", "on_hold", PERIOD_ENDS[2]],
    ["pro", "paused", PERIOD_ENDS[0]]
  ]);
  assert.equal(row.status, "on_hold");
  assert.equal(row.current_period_end, PERIOD_ENDS[2]);
});

test("a late start from before a pause leaves the plan paused", async (t) => {
  const restore = stubDodo();
  t.after(restore);
  const [row] = await replay([
    ["pro", "renewed", PERIOD_ENDS[2]],
    ["pro", "on_hold", PERIOD_ENDS[2]],
    ["pro", "active", PERIOD_ENDS[1]]
  ]);
  assert.equal(row.status, "on_hold");
  assert.ok(row.revoked_at);
});

test("a start for the paused period still turns the plan back on", async (t) => {
  const restore = stubDodo();
  t.after(restore);
  const [row] = await replay([
    ["pro", "renewed", PERIOD_ENDS[2]],
    ["pro", "on_hold", PERIOD_ENDS[2]],
    ["pro", "active", PERIOD_ENDS[3]]
  ]);
  assert.deepEqual(row, { status: "active", revoked_at: null, current_period_end: PERIOD_ENDS[3] });
});

test("a cancellation that names an older period ends the plan but keeps the paid-until date", async (t) => {
  const restore = stubDodo();
  t.after(restore);
  const [row] = await replay([
    ["pro", "renewed", PERIOD_ENDS[2]],
    ["pro", "cancelled", PERIOD_ENDS[1]]
  ]);
  assert.equal(row.status, "cancelled");
  assert.ok(row.revoked_at);
  assert.equal(row.current_period_end, PERIOD_ENDS[2]);
});
