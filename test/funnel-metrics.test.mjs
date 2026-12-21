import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import { funnelCohorts, funnelGroups, loadFunnelRows, paymentMoney } from "../worker/lib/funnel-metrics.js";
import { createTestD1 } from "./support/d1.mjs";

const DAY = 86_400_000;
const NOW = Date.parse("2026-12-16T12:00:00.000Z");
const MONDAY = Date.parse("2026-12-14T00:00:00.000Z");
const LAST_MONDAY = MONDAY - 7 * DAY;
const iso = (ms) => new Date(ms).toISOString();

function rows() {
  return {
    signups: [
      { owner: "paid@acme.dev", at: LAST_MONDAY + DAY },
      { owner: "Paid@acme.dev", at: LAST_MONDAY + 3 * DAY },
      { owner: "cancel@acme.dev", at: LAST_MONDAY + 2 * DAY },
      { owner: "refund@acme.dev", at: LAST_MONDAY + 2 * DAY },
      { owner: "fixpack@acme.dev", at: LAST_MONDAY + 4 * DAY },
      { owner: "partial@acme.dev", at: LAST_MONDAY + 5 * DAY },
      { owner: "running@acme.dev", at: MONDAY + DAY },
      { owner: "idle@acme.dev", at: MONDAY + DAY }
    ],
    trials: [
      { owner: "paid@acme.dev", startedAt: iso(LAST_MONDAY + DAY), endsAt: iso(LAST_MONDAY + 8 * DAY) },
      { owner: "cancel@acme.dev", startedAt: iso(LAST_MONDAY + 2 * DAY), endsAt: iso(LAST_MONDAY + 9 * DAY) },
      { owner: "refund@acme.dev", startedAt: iso(LAST_MONDAY + 2 * DAY), endsAt: iso(LAST_MONDAY + 9 * DAY) },
      { owner: "running@acme.dev", startedAt: iso(MONDAY + DAY), endsAt: iso(MONDAY + 8 * DAY) }
    ],
    payments: [
      { owner: "paid@acme.dev", at: iso(LAST_MONDAY + DAY), kind: "subscription", amountMinor: 0, currency: "USD" },
      {
        owner: "paid@acme.dev",
        at: iso(LAST_MONDAY + 8 * DAY),
        kind: "subscription",
        amountMinor: 2900,
        refundedMinor: 0,
        currency: "USD"
      },
      {
        owner: "refund@acme.dev",
        at: iso(LAST_MONDAY + 9 * DAY),
        kind: "subscription",
        amountMinor: 2900,
        refundedMinor: 2900,
        currency: "USD"
      },
      {
        owner: "fixpack@acme.dev",
        at: iso(LAST_MONDAY + 5 * DAY),
        kind: "fix_pack",
        amountMinor: 9900,
        refundedMinor: 0,
        currency: "USD"
      },
      {
        owner: "partial@acme.dev",
        at: iso(LAST_MONDAY + 5 * DAY),
        kind: "fix_pack",
        amountMinor: 10000,
        refundedMinor: 2500,
        currency: "USD"
      },
      {
        owner: "partial@acme.dev",
        at: iso(LAST_MONDAY + 6 * DAY),
        kind: "addon",
        amountMinor: 1500,
        refundedMinor: 0,
        currency: "EUR"
      }
    ]
  };
}

test("weekly cohorts count trials, conversions, in-trial cancels, refunds and net revenue per signup", () => {
  const funnel = funnelCohorts(rows(), { now: NOW, weeks: 2 });
  assert.deepEqual(
    funnel.weeks.map((row) => row.week),
    ["2026-12-07", "2026-12-14"]
  );
  const [last, current] = funnel.weeks;
  assert.equal(last.signups, 5);
  assert.equal(last.trials, 3);
  assert.equal(last.trialPct, 60);
  assert.equal(last.trialsDecided, 3);
  assert.equal(last.trialPaid, 2);
  assert.equal(last.trialPaidPct, 66.7);
  assert.equal(last.trialCancelled, 1);
  assert.equal(last.trialCancelledPct, 33.3);
  assert.equal(last.trialRefunded, 1);
  assert.equal(last.trialRefundedPct, 50);
  assert.equal(last.paid, 4);
  assert.equal(last.paidPct, 80);
  assert.equal(last.fixPackPaid, 2);
  assert.equal(last.refunded, 1);
  assert.equal(last.refundedPct, 25);
  assert.equal(last.grossMinor, 2900 + 2900 + 9900 + 10000);
  assert.equal(last.refundMinor, 2900 + 2500);
  assert.equal(last.netMinor, 2900 + 9900 + 7500);
  assert.equal(last.netPerSignupMinor, Math.round((2900 + 9900 + 7500) / 5));
  assert.equal(last.otherCurrencyPayments, 1);

  assert.equal(current.signups, 2);
  assert.equal(current.trials, 1);
  assert.equal(current.inTrial, 1);
  assert.equal(current.trialsDecided, 0);
  assert.equal(current.trialPaidPct, null);
  assert.equal(current.trialCancelledPct, null);
  assert.equal(current.paidPct, 0);
  assert.equal(current.refundedPct, null);
  assert.equal(current.netPerSignupMinor, 0);

  assert.equal(funnel.total.signups, 7);
  assert.equal(funnel.total.netMinor, last.netMinor);
  assert.ok(funnel.definitions.netPerSignup.includes("every signup"));
});

test("a cancelled trial whose end date has not come yet is still in trial, and becomes cancelled after it", () => {
  const data = rows();
  const before = funnelCohorts(data, { now: LAST_MONDAY + 8 * DAY, weeks: 2 }).weeks[0];
  assert.equal(before.inTrial, 2);
  assert.equal(before.trialCancelled, 0);
  const after = funnelCohorts(data, { now: NOW, weeks: 2 }).weeks[0];
  assert.equal(after.inTrial, 0);
  assert.equal(after.trialCancelled, 1);
});

test("signups outside the window, empty weeks and a Fix Pack only buyer", () => {
  const funnel = funnelCohorts(
    {
      signups: [
        { owner: "old@acme.dev", at: NOW - 400 * DAY },
        { owner: "buyer@acme.dev", at: iso(MONDAY) }
      ],
      payments: [{ owner: "buyer@acme.dev", at: iso(MONDAY), kind: "fix_pack", amountMinor: 4900 }]
    },
    { now: NOW, weeks: 3 }
  );
  assert.equal(funnel.weeks.length, 3);
  assert.equal(funnel.weeks[0].signups, 0);
  assert.equal(funnel.weeks[0].netPerSignupMinor, null);
  assert.equal(funnel.weeks[2].paid, 1);
  assert.equal(funnel.weeks[2].trials, 0);
  assert.equal(funnel.weeks[2].netPerSignupMinor, 4900);
  assert.equal(funnel.total.signups, 1);
});

test("refunds never exceed the payment and partial refunds keep the payer counted as paid", () => {
  assert.deepEqual(paymentMoney({ amountMinor: 1000, refundedMinor: 5000 }), {
    amount: 1000,
    refunded: 1000,
    fullyRefunded: true
  });
  assert.equal(paymentMoney({ amountMinor: 1000, refundedMinor: 999 }).fullyRefunded, false);
  const { groups } = funnelGroups(
    {
      signups: [{ owner: "a@x.dev", at: NOW }],
      payments: [{ owner: "a@x.dev", at: NOW, kind: "subscription", amountMinor: 1000, refundedMinor: 400 }]
    },
    { now: NOW, groupOf: () => "all" }
  );
  assert.equal(groups[0].refunded, 0);
  assert.equal(groups[0].netMinor, 600);
});

test("loads signups, hashed trials, Dodo charges with partial and full refunds, Fix Packs and add-ons from D1", async () => {
  const db = createTestD1();
  const at = (days) => iso(NOW - days * DAY);
  const lead = (email, days) => db.insert("waitlist_leads", { email, created_at: at(days), updated_at: at(days) });
  lead("trial@acme.dev", 6);
  lead("Pack@acme.dev", 5);
  lead("other@acme.dev", 4);
  db.insert("pro_trials", {
    email_hash: createHash("sha256").update("pro-trial:trial@acme.dev").digest("hex"),
    subscription_id: "sub_t",
    started_at: at(6),
    ends_at: at(-1)
  });
  db.insert("offer_entitlements", {
    id: "ent-t",
    owner_email: "trial@acme.dev",
    offer_key: "proof_monitoring",
    status: "active",
    subscription_id: "sub_t",
    created_at: at(6),
    updated_at: at(6)
  });
  const hook = (id, type, paymentId, data, days) =>
    db.insert("dodo_webhook_events", {
      webhook_id: id,
      event_type: type,
      payment_id: paymentId,
      status: "processed",
      payload_json: JSON.stringify({ type, data }),
      first_received_at: at(days),
      last_received_at: at(days),
      created_at: at(days),
      updated_at: at(days)
    });
  hook(
    "w1",
    "payment.succeeded",
    "pay_1",
    {
      subscription_id: "sub_t",
      total_amount: 3190,
      tax: 290,
      currency: "USD",
      customer: { email: "card@elsewhere.dev" }
    },
    1
  );
  hook("w2", "refund.succeeded", "pay_1", { refund_id: "r1", amount: 500, is_partial: true }, 1);
  hook("w3", "refund.succeeded", "pay_1", { refund_id: "r2", amount: 400, is_partial: true }, 0);
  hook("w4", "refund.succeeded", "pay_1", { refund_id: "r2", amount: 400, is_partial: true }, 0);
  db.insert("fix_requests", {
    id: "fr-1",
    owner_email: "pack@acme.dev",
    report_id: "rep-1",
    target_url: "https://acme.dev/",
    target_host: "acme.dev",
    status: "refunded",
    payment_amount: 9900,
    payment_currency: "USD",
    paid_at: at(4),
    refunded_at: at(3),
    refund_amount: 9900,
    created_at: at(4),
    updated_at: at(3)
  });
  db.insert("addon_purchases", {
    payment_id: "pay_a",
    owner_email: "other@acme.dev",
    addon_key: "credits",
    product_id: "p",
    kind: "credit",
    month: "2026-12",
    amount: 1500,
    currency: "USD",
    created_at: at(2)
  });

  const data = await loadFunnelRows({ WAITLIST_DB: db }, at(30));
  assert.equal(data.signups.length, 3);
  assert.deepEqual(data.trials, [{ owner: "trial@acme.dev", startedAt: at(6), endsAt: at(-1) }]);
  const charge = data.payments.find((row) => row.kind === "subscription");
  assert.equal(charge.owner, "trial@acme.dev");
  assert.equal(charge.amountMinor, 2900);
  assert.equal(charge.refundedMinor, 900);

  const funnel = funnelCohorts(data, { now: NOW, weeks: 2 });
  assert.equal(funnel.total.signups, 3);
  assert.equal(funnel.total.trialPaid, 1);
  assert.equal(funnel.total.paid, 3);
  assert.equal(funnel.total.refunded, 1);
  assert.equal(funnel.total.fixPackPaid, 1);
  assert.equal(funnel.total.netMinor, 2900 - 900 + 1500);

  const only = await loadFunnelRows({ WAITLIST_DB: db }, at(30), { owners: ["TRIAL@acme.dev"] });
  assert.deepEqual(
    only.signups.map((row) => row.owner),
    ["trial@acme.dev"]
  );
  assert.equal(only.payments.length, 1);
});
