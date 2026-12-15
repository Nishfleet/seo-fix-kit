import assert from "node:assert/strict";
import test from "node:test";
import fc from "fast-check";
import { createTestD1 } from "./support/d1.mjs";
import {
  BURN_DAY_SHARE,
  MONTHLY_DATA_BUDGET_USD,
  RUNAWAY_ALERT,
  burnCapUsd,
  runawayThresholdUsd,
  spendMonth
} from "../shared/spend-budget.js";
import {
  allowancePausedMessage,
  dataAllowanceForOwner,
  monthlyAllowance,
  payingAllowancesUsd,
  recordSpend,
  runawayThreshold
} from "../worker/lib/spend-budget.js";
import { askEngine } from "../worker/lib/ai-answer-engines.js";

const PLANS = ["proof_monitoring", "agency_workspace", "fix_pack"];
const NOW = Date.parse("2026-12-15T10:00:00.000Z");

function entitle(db, owner, offer) {
  db.insert("offer_entitlements", {
    id: `${owner}-${offer}`,
    owner_email: owner,
    offer_key: offer,
    status: "active",
    created_at: new Date(NOW).toISOString(),
    updated_at: new Date(NOW).toISOString()
  });
}

test("a customer is stopped only by their own month and day caps, never by what other customers spend", async () => {
  await fc.assert(
    fc.asyncProperty(
      fc.array(fc.record({ who: fc.integer({ min: 0, max: 3 }), quarters: fc.integer({ min: 0, max: 40 }) }), {
        maxLength: 60
      }),
      async (calls) => {
        const env = { WAITLIST_DB: createTestD1() };
        const owners = [0, 1, 2, 3].map((index) => ({
          email: `c${index}@example.com`,
          plan: PLANS[index % PLANS.length],
          spent: 0
        }));
        for (const { who, quarters } of calls) {
          const owner = owners[who];
          const cost = quarters / 4;
          const budget = MONTHLY_DATA_BUDGET_USD[owner.plan];
          const fits = owner.spent + cost <= burnCapUsd(budget) + 1e-9 && owner.spent + cost <= budget + 1e-9;
          const allowance = await monthlyAllowance(env, owner.email, owner.plan, NOW);
          const took = await allowance.take(cost, "dataforseo");
          await recordSpend(env, owner.email, "dataforseo", allowance, NOW);
          assert.equal(took, fits, `${owner.plan} at $${owner.spent} asked for $${cost}`);
          if (took) owner.spent += cost;
          if (!took && cost > 0) assert.notEqual(allowance.refusedBy, "");
        }
        for (const owner of owners) {
          const month = env.WAITLIST_DB.rows(
            `SELECT COALESCE(SUM(usd), 0) AS usd FROM vendor_spend WHERE owner_email = ? AND month = ?`,
            owner.email,
            spendMonth(NOW)
          )[0].usd;
          assert.ok(Math.abs(month - owner.spent) < 1e-6, "the month total is exactly what was taken");
          assert.ok(month <= burnCapUsd(MONTHLY_DATA_BUDGET_USD[owner.plan]) + 1e-6);
        }
      }
    ),
    { numRuns: 25 }
  );
});

test("the runaway alert level follows paying customers' allowances, with a floor and a manual override", () => {
  fc.assert(
    fc.property(fc.double({ min: 0, max: 1e6, noNaN: true }), fc.double({ min: 0, max: 1e6, noNaN: true }), (a, b) => {
      const low = runawayThresholdUsd({ allowancesUsd: Math.min(a, b) });
      const high = runawayThresholdUsd({ allowancesUsd: Math.max(a, b) });
      assert.ok(low >= RUNAWAY_ALERT.floorUsd);
      assert.ok(high >= low, "more paying customers never lowers the alert level");
      const expected = (Math.max(a, b) / 30) * RUNAWAY_ALERT.headroom;
      if (expected > RUNAWAY_ALERT.floorUsd) assert.ok(Math.abs(high - expected) < 0.01);
      assert.equal(runawayThresholdUsd({ allowancesUsd: a, overrideUsd: "7.5" }), 7.5);
      assert.equal(
        runawayThresholdUsd({ allowancesUsd: a, overrideUsd: "nonsense" }),
        runawayThresholdUsd({ allowancesUsd: a })
      );
    })
  );
});

test("the alert level is worked out from active plans and Fix Packs still in their 30 days", async () => {
  const db = createTestD1();
  for (let index = 0; index < 10; index += 1) entitle(db, `agency${index}@example.com`, "agency_workspace");
  entitle(db, "pro@example.com", "proof_monitoring");
  entitle(db, "agency0@example.com", "proof_monitoring");
  const env = { WAITLIST_DB: db };
  const usd = await payingAllowancesUsd(env, NOW);
  assert.equal(usd, 10 * MONTHLY_DATA_BUDGET_USD.agency_workspace + MONTHLY_DATA_BUDGET_USD.proof_monitoring);
  assert.equal(await runawayThreshold(env, NOW), runawayThresholdUsd({ allowancesUsd: usd }));
  assert.equal(await runawayThreshold({ ...env, DATA_SPEND_ALERT_USD: "42" }, NOW), 42);
});

test("an account that spends half its month in a day is paused until midnight UTC, alone, and support hears once", async () => {
  const sent = [];
  const env = {
    WAITLIST_DB: createTestD1(),
    SEOFIXKIT_EMAIL_FROM: "app@seofixkit.com",
    EMAIL: { send: async (message) => sent.push(message) }
  };
  const owner = "loop@example.com";
  entitle(env.WAITLIST_DB, owner, "proof_monitoring");
  const budget = MONTHLY_DATA_BUDGET_USD.proof_monitoring;
  const looping = await monthlyAllowance(env, owner, "proof_monitoring", NOW);
  let calls = 0;
  while (await looping.take(1, "dataforseo")) calls += 1;
  await looping.take(1, "dataforseo");
  await recordSpend(env, owner, "dataforseo", looping, NOW);
  assert.equal(calls, Math.floor(budget * BURN_DAY_SHARE));
  assert.equal(looping.refusedBy, "burn");
  assert.equal(sent.length, 1);
  assert.match(sent[0].subject, /paused after spending half its month/);
  assert.match(allowancePausedMessage("burn", NOW), /until midnight UTC \(2026-12-16 00:00 UTC\)/);

  const shown = await dataAllowanceForOwner(env, owner, "self-serve", NOW);
  assert.equal(shown.pausedUntil, "2026-12-16T00:00:00.000Z");
  assert.equal(shown.resetsOn, "2027-01-01T00:00:00.000Z");

  const neighbour = await monthlyAllowance(env, "busy@example.com", "proof_monitoring", NOW);
  assert.equal(await neighbour.take(5), true, "someone else's pause never touches this account");

  const tomorrow = await monthlyAllowance(env, owner, "proof_monitoring", NOW + 86_400_000);
  assert.equal(await tomorrow.take(1, "dataforseo"), true, "the account picks up again the next day");
  assert.equal((await dataAllowanceForOwner(env, owner, "self-serve", NOW + 86_400_000)).pausedUntil, null);
});

test("a used-up month says when it starts again", () => {
  assert.match(
    allowancePausedMessage("month", NOW),
    /starts again on 1 January 2027, or straight away when you add data credits/
  );
});

const claudeReply = () =>
  Response.json({
    model: "claude-opus-5-5",
    content: [{ type: "text", text: "Trailco is a good pick." }],
    usage: { input_tokens: 20_000, output_tokens: 800, server_tool_use: { web_search_requests: 2 } },
    stop_reason: "end_turn"
  });

test("AI answers asked straight from an engine are charged at their real cost to the customer, not stopped by the app-wide AI ceiling", async () => {
  const env = {
    WAITLIST_DB: createTestD1(),
    AI_VISIBILITY_ANTHROPIC_API_KEY: "test-key",
    AI_SPEND_DAILY_USD: "0"
  };
  const owner = "pro@example.com";
  const allowance = await monthlyAllowance(env, owner, "proof_monitoring", NOW);
  const answer = await askEngine(env, { key: "anthropic", model: "claude-opus-5-5" }, "Best trail shoes", claudeReply, {
    allowance
  });
  assert.match(answer.text, /Trailco/);
  await recordSpend(env, owner, "anthropic-ai-answers", allowance, NOW);
  const rows = env.WAITLIST_DB.rows(
    `SELECT vendor, calls, usd FROM vendor_spend WHERE owner_email = ? AND month = ? AND vendor <> 'reserved'`,
    owner,
    spendMonth(NOW)
  );
  assert.equal(rows.length, 1);
  assert.equal(rows[0].vendor, "anthropic-ai-answers");
  assert.equal(rows[0].calls, 1);
  assert.ok(rows[0].usd > 0.05 && rows[0].usd < 0.5, `charged $${rows[0].usd}, the call's own token and search cost`);

  await assert.rejects(
    askEngine(env, { key: "anthropic", model: "claude-opus-5-5" }, "Best trail shoes", claudeReply),
    /paused/i,
    "without a customer allowance the call still meets the app-wide AI ceiling"
  );
});

test("an AI answer is refused once the customer's month is used up, with the date it starts again", async () => {
  const env = { WAITLIST_DB: createTestD1(), AI_VISIBILITY_ANTHROPIC_API_KEY: "test-key" };
  const owner = "spent@example.com";
  env.WAITLIST_DB.insert("vendor_spend", {
    owner_email: owner,
    month: spendMonth(NOW),
    vendor: "dataforseo",
    calls: 1,
    usd: MONTHLY_DATA_BUDGET_USD.proof_monitoring,
    updated_at: new Date(NOW).toISOString()
  });
  let asked = 0;
  const allowance = await monthlyAllowance(env, owner, "proof_monitoring", NOW);
  await assert.rejects(
    askEngine(
      env,
      { key: "anthropic", model: "claude-opus-5-5" },
      "Best trail shoes",
      async () => {
        asked += 1;
        return claudeReply();
      },
      { allowance }
    ),
    /allowance is used up\. It starts again on/
  );
  assert.equal(asked, 0, "nothing is asked");
});
