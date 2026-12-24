import assert from "node:assert/strict";
import test from "node:test";
import fc from "fast-check";
import { canReach, PLAN_STATUSES } from "../shared/billing-states.js";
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

const EVENTS = {
  proActive: subscriptionEvent("pro", "active"),
  proRenewed: subscriptionEvent("pro", "renewed", "2026-12-01T00:00:00.000Z"),
  proOnHold: subscriptionEvent("pro", "on_hold"),
  proCancelled: subscriptionEvent("pro", "cancelled"),
  proExpired: subscriptionEvent("pro", "expired"),
  proRefunded: reversal("refund.succeeded"),
  proDisputeLost: reversal("dispute.lost"),
  proDisputeWon: reversal("dispute.won"),
  agencyActive: subscriptionEvent("agency", "active"),
  agencyRenewed: subscriptionEvent("agency", "renewed", "2026-12-01T00:00:00.000Z"),
  agencyOnHold: subscriptionEvent("agency", "on_hold"),
  agencyCancelled: subscriptionEvent("agency", "cancelled")
};
const ENDS = {
  pro: ["proCancelled", "proExpired", "proRefunded", "proDisputeLost"],
  agency: ["agencyCancelled"]
};

const settled = (db, webhookId) =>
  ["processed", "ignored"].includes(
    db.rows("SELECT status FROM dodo_webhook_events WHERE webhook_id = ?", webhookId)[0]?.status
  );

test("plan webhooks in any order, sent any number of times, never leave two live plans or revive an ended one", async () => {
  const restore = stubDodo();
  try {
    await fc.assert(
      fc.asyncProperty(
        fc.array(fc.constantFrom(...Object.keys(EVENTS)), { minLength: 1, maxLength: 12 }),
        async (sequence) => {
          const { db, env } = planWorld();
          const seen = new Set();
          const statuses = new Map();
          for (const name of sequence) {
            const before = settled(db, `wh_${name}`) ? plans(db) : null;
            const result = await send(env, webhook(EVENTS[name], `wh_${name}`));
            assert.ok(result.status < 500, `${name} answered ${result.status}: ${JSON.stringify(result.body)}`);
            if (before) assert.deepEqual(plans(db), before, `a repeated ${name} changed nothing`);
            seen.add(name);
            const rows = plans(db);
            for (const row of rows) {
              assert.ok(PLAN_STATUSES.includes(row.status), `unknown plan status ${row.status}`);
              const was = statuses.get(row.id) || "";
              assert.ok(canReach("plans", was, row.status), `${name} moved a plan ${was || "(new)"} to ${row.status}`);
              statuses.set(row.id, row.status);
            }
            assert.ok(live(db).length <= 1, `after ${sequence.join(", ")}: ${JSON.stringify(rows)}`);
            for (const [planName, ends] of Object.entries(ENDS)) {
              if (!ends.some((end) => seen.has(end))) continue;
              const revived = live(db).find((row) => row.subscription_id === PLANS[planName].subscriptionId);
              assert.ok(!revived, `${planName} ended, then came back after ${sequence.join(", ")}`);
            }
          }
        }
      ),
      {
        numRuns: 200,
        examples: [
          [["proDisputeLost", "proActive"]],
          [["agencyCancelled", "agencyRenewed"]],
          [["agencyRenewed", "proActive"]],
          [["proActive", "proOnHold", "agencyRenewed", "proRenewed"]],
          [["proActive", "proOnHold", "proRefunded", "proRenewed"]],
          [["proRenewed", "proDisputeLost", "proDisputeWon", "proOnHold", "proActive"]]
        ]
      }
    );
  } finally {
    restore();
  }
});

test("a late on-hold from before a renewal leaves the renewed plan on", async (t) => {
  const restore = stubDodo();
  t.after(restore);
  const [row] = await replay([
    ["pro", "active", "2026-11-01T00:00:00.000Z"],
    ["pro", "renewed", "2026-12-01T00:00:00.000Z"],
    ["pro", "on_hold", "2026-11-01T00:00:00.000Z"]
  ]);
  assert.deepEqual(row, { status: "active", revoked_at: null, current_period_end: "2026-12-01T00:00:00.000Z" });
});

test("an on-hold for the current period still pauses the plan", async (t) => {
  const restore = stubDodo();
  t.after(restore);
  const [row] = await replay([
    ["pro", "active", "2026-11-01T00:00:00.000Z"],
    ["pro", "on_hold", "2026-11-01T00:00:00.000Z"]
  ]);
  assert.equal(row.status, "on_hold");
  assert.ok(row.revoked_at);
});

test("a late event never moves the paid-until date backwards", async (t) => {
  const restore = stubDodo();
  t.after(restore);
  const [row] = await replay([
    ["pro", "renewed", "2026-12-01T00:00:00.000Z"],
    ["pro", "active", "2026-11-01T00:00:00.000Z"]
  ]);
  assert.equal(row.status, "active");
  assert.equal(row.current_period_end, "2026-12-01T00:00:00.000Z");
});
