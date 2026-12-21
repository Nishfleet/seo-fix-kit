import assert from "node:assert/strict";
import { createHmac, randomBytes } from "node:crypto";
import test from "node:test";
import { app } from "../worker/index.js";
import { sendLifecycleEmails } from "../worker/lib/lifecycle-emails.js";
import { dataAllowanceForOwner, monthlyAllowance } from "../worker/lib/spend-budget.js";
import { aiVisibilityPlan } from "../worker/lib/ai-visibility.js";
import { proTrialDays, proTrialEligible, trialEndFor } from "../worker/lib/pro-trial.js";
import { publicPlans } from "../worker/lib/plan-pricing.js";
import { TRIAL_REMINDER_DAYS_BEFORE, trialReminderDay, trialTimeline } from "../shared/trial-timeline.js";
import { pricingHtml } from "../worker/routes/pages.js";
import { createTestD1 } from "./support/d1.mjs";

const ORIGIN = "https://seofixkit.com";
const OWNER = "trial@acme.dev";
const SECRET = `whsec_${randomBytes(24).toString("base64")}`;
const BASE_ENV = {
  DODO_SEOFIXKIT_API_KEY: "dodo-test-key",
  DODO_SEOFIXKIT_ENVIRONMENT: "test",
  DODO_SEOFIXKIT_BRAND_ID: "brand-1",
  DODO_SEOFIXKIT_WEBHOOK_SECRET: SECRET,
  DODO_SEOFIXKIT_PRODUCT_MONITORING_ID: "pdt_pro"
};
const ctx = { waitUntil() {}, passThroughOnException() {} };

function proEvent(type, { subscriptionId = "sub_t1", owner = OWNER, trialDays = 7, nextBillingDate = "" } = {}) {
  return {
    type,
    data: {
      subscription_id: subscriptionId,
      status: "active",
      brand_id: "brand-1",
      customer: { email: owner },
      product_cart: [{ product_id: "pdt_pro", quantity: 1 }],
      trial_period_days: trialDays,
      next_billing_date: nextBillingDate,
      metadata: {
        product_key: "seofixkit_proof_monitoring",
        offer_key: "proof_monitoring",
        owner_email: owner,
        trial_days: String(trialDays)
      }
    }
  };
}

function webhook(payload, webhookId) {
  const body = JSON.stringify(payload);
  const timestamp = String(Math.floor(Date.now() / 1000));
  const key = Buffer.from(SECRET.replace(/^whsec_/, ""), "base64");
  const signature = `v1,${createHmac("sha256", key).update(`${webhookId}.${timestamp}.${body}`).digest("base64")}`;
  return new Request(`${ORIGIN}/api/webhooks/dodo`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "webhook-id": webhookId,
      "webhook-timestamp": timestamp,
      "webhook-signature": signature
    },
    body
  });
}

async function send(env, request) {
  const response = await app.fetch(request, env, ctx);
  return { status: response.status, body: await response.json().catch(() => ({})) };
}

test("trial length comes from SEOFIXKIT_PRO_TRIAL_DAYS: 7 by default, 0 turns it off, capped at 30", () => {
  assert.equal(proTrialDays({}), 7);
  assert.equal(proTrialDays({ SEOFIXKIT_PRO_TRIAL_DAYS: "0" }), 0);
  assert.equal(proTrialDays({ SEOFIXKIT_PRO_TRIAL_DAYS: "14" }), 14);
  assert.equal(proTrialDays({ SEOFIXKIT_PRO_TRIAL_DAYS: "90" }), 30);
  assert.equal(proTrialDays({ SEOFIXKIT_PRO_TRIAL_DAYS: "abc" }), 0);
});

test("the trial ends at Dodo's first billing date when it is plausible, else after the trial days", () => {
  const start = "2026-12-06T10:00:00.000Z";
  assert.equal(trialEndFor({ trialPeriodDays: 7 }, start), "2026-12-13T10:00:00.000Z");
  assert.equal(
    trialEndFor({ trialPeriodDays: 7, nextBillingDate: "2026-12-13T12:00:00Z" }, start),
    "2026-12-13T12:00:00.000Z"
  );
  assert.equal(
    trialEndFor({ trialPeriodDays: 7, nextBillingDate: "2027-01-13T10:00:00Z" }, start),
    "2026-12-13T10:00:00.000Z"
  );
  assert.equal(trialEndFor({ trialPeriodDays: 0 }, start), "");
});

test("a first Pro subscription with a trial gets one trial: capped data, one AI visibility site, then full Pro", async () => {
  const db = createTestD1();
  const env = { ...BASE_ENV, WAITLIST_DB: db };
  assert.equal(await proTrialEligible(env, OWNER), true);

  const first = await send(env, webhook(proEvent("subscription.active"), "wh_t1"));
  assert.equal(first.status, 200, JSON.stringify(first.body));
  const [row] = db.rows("SELECT trial_ends_at, status FROM offer_entitlements");
  assert.equal(row.status, "active");
  assert.ok(Date.parse(row.trial_ends_at) > Date.now() + 6 * 86_400_000);
  assert.equal(db.rows("SELECT * FROM pro_trials").length, 1);
  assert.ok(!JSON.stringify(db.rows("SELECT * FROM pro_trials")).includes(OWNER), "only a hash of the email is kept");

  assert.equal(await proTrialEligible(env, OWNER), false);
  const allowance = await dataAllowanceForOwner(env, OWNER);
  assert.equal(allowance.trial, true);
  assert.equal(allowance.budgetUsd, 1);
  assert.ok((await monthlyAllowance(env, OWNER, "proof_monitoring")).left <= 1);
  const plan = await aiVisibilityPlan(env, { ownerEmail: OWNER });
  assert.deepEqual([plan.siteLimit, plan.trial], [1, true]);

  const renewal = await send(env, webhook(proEvent("subscription.renewed"), "wh_t2"));
  assert.equal(renewal.status, 200);
  assert.equal(db.rows("SELECT * FROM pro_trials").length, 1, "a renewal never starts a second trial");

  const after = Date.now() + 8 * 86_400_000;
  assert.ok((await monthlyAllowance(env, OWNER, "proof_monitoring", after)).left > 1, "full allowance after the trial");
});

test("someone who already had a plan, or already used a trial, is not offered one", async () => {
  const db = createTestD1();
  const env = { ...BASE_ENV, WAITLIST_DB: db };
  const now = new Date().toISOString();
  db.insert("offer_entitlements", {
    id: "old",
    owner_email: "back@acme.dev",
    offer_key: "agency_workspace",
    status: "cancelled",
    source: "dodo_subscription",
    provider: "dodo",
    created_at: now,
    updated_at: now,
    revoked_at: now
  });
  assert.equal(await proTrialEligible(env, "back@acme.dev"), false);
  assert.equal(await proTrialEligible({ ...env, SEOFIXKIT_PRO_TRIAL_DAYS: "0" }, "new@acme.dev"), false);
  assert.equal(await proTrialEligible(env, "new@acme.dev"), true);
});

test("a paid subscription without trial days never gets trial limits", async () => {
  const db = createTestD1();
  const env = { ...BASE_ENV, WAITLIST_DB: db };
  await send(env, webhook(proEvent("subscription.active", { trialDays: 0 }), "wh_p1"));
  const [row] = db.rows("SELECT trial_ends_at FROM offer_entitlements");
  assert.equal(row.trial_ends_at ?? null, null);
  assert.equal((await dataAllowanceForOwner(env, OWNER)).trial, false);
});

test("a 7-day trial sends its reminder email on day 5, not before, and only once", async () => {
  const db = createTestD1();
  const started = Date.now();
  const first = await send({ ...BASE_ENV, WAITLIST_DB: db }, webhook(proEvent("subscription.active"), "wh_day5"));
  assert.equal(first.status, 200, JSON.stringify(first.body));
  const sent = [];
  const env = {
    WAITLIST_DB: db,
    SEOFIXKIT_EMAIL_FROM: "hello@seofixkit.com",
    EMAIL: { send: async (message) => sent.push(message) }
  };
  const at = (days, hours = 0) => new Date(started + days * 86_400_000 + hours * 3_600_000);
  const reminders = () => sent.filter((m) => m.headers?.["X-SEOFIXKIT-Tag"] === "trial-ending");
  for (const day of [0, 1, 2, 3, 4]) await sendLifecycleEmails(env, { now: at(day, 23) });
  assert.equal(reminders().length, 0, "no reminder before day 5");
  await sendLifecycleEmails(env, { now: at(5, 0.25) });
  assert.deepEqual(
    reminders().map((m) => m.to),
    [OWNER]
  );
  assert.match(reminders()[0].text, /Cancel plan before then/);
  await sendLifecycleEmails(env, { now: at(5, 1) });
  await sendLifecycleEmails(env, { now: at(6) });
  assert.equal(reminders().length, 1, "the reminder sends once");
});

test("the reminder day on the trial timeline is the day the email is due", () => {
  assert.equal(TRIAL_REMINDER_DAYS_BEFORE, 2);
  assert.equal(trialReminderDay(7), 5);
  assert.deepEqual(
    trialTimeline({ days: 7, price: "$99", cadence: "Per month" }).map((step) => `${step.when}: ${step.what}`),
    [
      "Today: Full Pro access. Nothing is charged.",
      "Day 5: We email you a reminder.",
      "Day 7: $99 a month, unless you cancel.",
      "Any time: Cancel in 2 clicks under Billing."
    ]
  );
  assert.match(trialTimeline({ days: 7 })[2].what, /price shown at checkout/);
  assert.deepEqual(trialTimeline({ days: 0 }), []);
});

test("the trial reminder never goes to someone whose trial ends later than two days out", async () => {
  const db = createTestD1();
  const now = new Date().toISOString();
  const hours = (n) => new Date(Date.now() + n * 3_600_000).toISOString();
  for (const [owner, endsAt] of [
    ["ending@acme.dev", hours(47)],
    ["later@acme.dev", hours(50)]
  ]) {
    db.insert("offer_entitlements", {
      id: `ent-${owner}`,
      owner_email: owner,
      offer_key: "proof_monitoring",
      status: "active",
      source: "dodo_subscription",
      provider: "dodo",
      product_id: "pdt_pro",
      subscription_id: "",
      trial_ends_at: endsAt,
      created_at: now,
      updated_at: now
    });
  }
  const sent = [];
  const env = {
    WAITLIST_DB: db,
    SEOFIXKIT_EMAIL_FROM: "hello@seofixkit.com",
    EMAIL: { send: async (message) => sent.push(message) }
  };
  await sendLifecycleEmails(env);
  assert.deepEqual(
    sent.filter((m) => m.headers?.["X-SEOFIXKIT-Tag"] === "trial-ending").map((m) => m.to),
    ["ending@acme.dev"]
  );
});

test("the pricing page offers the Pro trial and says a card is required", async () => {
  const pricing = publicPlans(BASE_ENV);
  const pro = pricing.plans.find((plan) => plan.key === "proof_monitoring");
  assert.equal(pro.trialDays, 7);
  assert.equal(pro.cta.label, "Start 7-day free trial");
  const html = pricingHtml(ORIGIN, pricing);
  assert.match(html, /Card required/);
  assert.match(html, /<strong>Day 5<\/strong> <span>We email you a reminder\.<\/span>/);
  assert.match(html, /<strong>Day 7<\/strong>/);
  assert.match(html, /Cancel in 2 clicks under Billing/);
  assert.doesNotMatch(html, /countdown|only \d+ left|hurry/i);
  const off = publicPlans({ ...BASE_ENV, SEOFIXKIT_PRO_TRIAL_DAYS: "0" });
  assert.equal(off.plans.find((plan) => plan.key === "proof_monitoring").trialDays, undefined);
});

test("upgrading to Agency during the Pro trial keeps the trial end, its limits and the reminder email", async () => {
  const db = createTestD1();
  const env = {
    ...BASE_ENV,
    DODO_SEOFIXKIT_PRODUCT_AGENCY_ID: "pdt_agency",
    WAITLIST_DB: db,
    SEOFIXKIT_EMAIL_FROM: "hello@seofixkit.com",
    EMAIL: { send: async (message) => sent.push(message) }
  };
  const sent = [];
  assert.equal((await send(env, webhook(proEvent("subscription.active", { trialDays: 2 }), "wh_u1"))).status, 200);
  const changed = proEvent("subscription.plan_changed", { trialDays: 2 });
  changed.data.product_cart = [{ product_id: "pdt_agency", quantity: 1 }];
  assert.equal((await send(env, webhook(changed, "wh_u2"))).status, 200);
  const rows = db.rows("SELECT offer_key, status, trial_ends_at FROM offer_entitlements ORDER BY offer_key");
  assert.equal(rows.length, 2, JSON.stringify(rows));
  const [agency, pro] = rows;
  assert.equal(agency.offer_key, "agency_workspace");
  assert.equal(agency.status, "active");
  assert.equal(pro.status, "plan_changed");
  assert.equal(agency.trial_ends_at, pro.trial_ends_at, "the trial carries over to the new plan");
  assert.equal((await dataAllowanceForOwner(env, OWNER)).trial, true);

  const original = globalThis.fetch;
  globalThis.fetch = async () => Response.json({ status: "active", recurring_pre_tax_amount: 24900, currency: "USD" });
  try {
    await sendLifecycleEmails(env);
    await sendLifecycleEmails(env);
  } finally {
    globalThis.fetch = original;
  }
  const trial = sent.filter((m) => m.headers?.["X-SEOFIXKIT-Tag"] === "trial-ending");
  assert.equal(trial.length, 1);
  assert.match(trial[0].subject, /free Agency trial/);
});
