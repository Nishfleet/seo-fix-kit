import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import fs from "node:fs";
import test from "node:test";
import fc from "fast-check";
import { app } from "../worker/index.js";
import { sendLifecycleEmails } from "../worker/lib/lifecycle-emails.js";
import {
  CANCEL_REASONS,
  dunningFollowUpDay,
  lifecycleStateFromEvents,
  pickSaveOffer,
  renewalNoticeKey,
  resumeDuePauses
} from "../worker/lib/retention.js";
import { createTestD1 } from "./support/d1.mjs";

const ORIGIN = "https://seofixkit.com";
const DAY = 86_400_000;
const iso = (daysAgo) => new Date(Date.now() - daysAgo * DAY).toISOString();
const pending = [];
const ctx = {
  waitUntil(promise) {
    pending.push(promise);
  },
  passThroughOnException() {}
};
const DODO = {
  DODO_SEOFIXKIT_API_KEY: "key",
  DODO_SEOFIXKIT_ENVIRONMENT: "test_mode",
  DODO_SEOFIXKIT_PRODUCT_MONITORING_ID: "pdt_pro",
  DODO_SEOFIXKIT_PRODUCT_MONITORING_ANNUAL_ID: "pdt_pro_year"
};

function mailEnv(db, extra = {}) {
  const sent = [];
  return {
    sent,
    env: {
      WAITLIST_DB: db,
      SEOFIXKIT_EMAIL_FROM: "hello@seofixkit.com",
      EMAIL: { send: async (message) => sent.push(message) },
      ...extra
    }
  };
}

function event(db, { id, owner, toStatus, eventType, daysAgo = 0, event = "subscription_inactive", from = "active" }) {
  db.insert("offer_entitlement_events", {
    id,
    entitlement_id: `ent-${owner}`,
    owner_email: owner,
    offer_key: "proof_monitoring",
    event,
    from_status: from,
    to_status: toStatus,
    detail_json: JSON.stringify({ eventType }),
    created_at: iso(daysAgo)
  });
}

function plan(
  db,
  { id, owner, status = "active", productId = "pdt_pro", createdDaysAgo = 40, periodEnd = iso(-10), revokedDaysAgo }
) {
  db.insert("offer_entitlements", {
    id,
    owner_email: owner,
    offer_key: "proof_monitoring",
    status,
    source: "dodo_subscription",
    provider: "dodo",
    product_id: productId,
    subscription_id: `sub_${id}`,
    current_period_end: periodEnd,
    created_at: iso(createdDaysAgo),
    updated_at: iso(revokedDaysAgo ?? createdDaysAgo),
    revoked_at: revokedDaysAgo === undefined ? null : iso(revokedDaysAgo)
  });
}

function stubFetch(handler) {
  const calls = [];
  const original = globalThis.fetch;
  globalThis.fetch = async (url, init = {}) => {
    const call = { url: String(url), method: init.method || "GET", body: init.body ? JSON.parse(init.body) : null };
    calls.push(call);
    return Response.json(handler(call));
  };
  return { calls, restore: () => (globalThis.fetch = original) };
}

function signIn(db, email) {
  const token = randomBytes(32).toString("hex");
  db.insert("beta_sessions", {
    token_hash: createHash("sha256").update(token).digest("hex"),
    owner_email: email,
    created_at: iso(0),
    expires_at: iso(-1),
    last_seen_at: iso(0),
    access_mode: "self-serve"
  });
  return token;
}

const call = async (db, path, session, env, init = {}) => {
  const response = await app.fetch(
    new Request(`${ORIGIN}${path}`, {
      ...init,
      headers: {
        cookie: `sfk_beta_session=${session}`,
        origin: ORIGIN,
        ...(init.body ? { "content-type": "application/json" } : {})
      }
    }),
    { WAITLIST_DB: db, ...env },
    ctx
  );
  await Promise.allSettled(pending.splice(0));
  return response;
};

test("win-back reaches only customers who cancelled, never paused or on-hold ones", async () => {
  const db = createTestD1();
  event(db, {
    id: "w1",
    owner: "cancelled@acme.dev",
    toStatus: "cancelled",
    eventType: "subscription.cancelled",
    daysAgo: 31
  });
  event(db, { id: "w2", owner: "paused@acme.dev", toStatus: "paused", eventType: "subscription.paused", daysAgo: 31 });
  event(db, { id: "w3", owner: "hold@acme.dev", toStatus: "on_hold", eventType: "subscription.on_hold", daysAgo: 31 });
  event(db, {
    id: "w4",
    owner: "expired@acme.dev",
    toStatus: "inactive",
    eventType: "subscription.expired",
    daysAgo: 32
  });
  const { env, sent } = mailEnv(db);
  await sendLifecycleEmails(env);
  const winBacks = sent.filter((m) => m.headers?.["X-SEOFIXKIT-Tag"] === "win-back").map((m) => m.to);
  assert.deepEqual(winBacks.sort(), ["cancelled@acme.dev", "expired@acme.dev"]);
});

test("a failed payment gets a day-3 and a day-7 reminder that stop once the card works", async () => {
  const db = createTestD1();
  event(db, { id: "d1", owner: "late@acme.dev", toStatus: "on_hold", eventType: "subscription.on_hold", daysAgo: 3.5 });
  event(db, {
    id: "d2",
    owner: "fixed@acme.dev",
    toStatus: "on_hold",
    eventType: "subscription.on_hold",
    daysAgo: 3.5
  });
  event(db, {
    id: "d3",
    owner: "fixed@acme.dev",
    toStatus: "active",
    event: "subscription_active",
    from: "on_hold",
    daysAgo: 1
  });
  const { env, sent } = mailEnv(db);
  await sendLifecycleEmails(env);
  await sendLifecycleEmails(env);
  const tagged = (tag) => sent.filter((m) => m.headers?.["X-SEOFIXKIT-Tag"] === tag).map((m) => m.to);
  assert.deepEqual(tagged("dunning-day-3"), ["late@acme.dev"]);
  assert.deepEqual(tagged("payment-recovered"), ["fixed@acme.dev"]);
  assert.match(sent.find((m) => m.to === "late@acme.dev" && /still/.test(m.subject)).text, /Update payment details/);
});

test("a yearly plan gets one renewal notice with the date and amount, and none once cancellation is scheduled", async () => {
  const db = createTestD1();
  plan(db, { id: "y1", owner: "yearly@acme.dev", productId: "pdt_pro_year", periodEnd: iso(-30), createdDaysAgo: 335 });
  plan(db, {
    id: "y2",
    owner: "leaving@acme.dev",
    productId: "pdt_pro_year",
    periodEnd: iso(-30),
    createdDaysAgo: 335
  });
  plan(db, { id: "m1", owner: "monthly@acme.dev", periodEnd: iso(-10), createdDaysAgo: 100 });
  const dodo = stubFetch(({ url }) => ({
    status: "active",
    cancel_at_next_billing_date: url.endsWith("sub_y2"),
    next_billing_date: iso(-30),
    recurring_pre_tax_amount: 99000,
    currency: "USD"
  }));
  try {
    const { env, sent } = mailEnv(db, DODO);
    await sendLifecycleEmails(env);
    await sendLifecycleEmails(env);
    const notices = sent.filter((m) => m.headers?.["X-SEOFIXKIT-Tag"] === "renewal-notice");
    assert.deepEqual(
      notices.map((m) => m.to),
      ["yearly@acme.dev"]
    );
    assert.match(notices[0].text, /\$990\.00/);
    assert.match(notices[0].text, /Cancel plan/);
  } finally {
    dodo.restore();
  }
});

test("cancelling in the app shows one offer, schedules the cancel in Dodo, confirms by email, and can be undone", async () => {
  const db = createTestD1();
  plan(db, { id: "c1", owner: "me@acme.dev" });
  const session = signIn(db, "me@acme.dev");
  const dodo = stubFetch(({ method }) => (method === "GET" ? { status: "active", next_billing_date: iso(-10) } : {}));
  const { env, sent } = mailEnv(db, DODO);
  try {
    const state = await (await call(db, "/api/billing/lifecycle?live=1", session, env)).json();
    assert.equal(state.plan.cancellable, true);
    assert.deepEqual(state.saveOffers.price, { kind: "yearly" });
    assert.deepEqual(state.saveOffers.unused, { kind: "pause" });
    assert.deepEqual(state.saveOffers.missing, { kind: "pause" });
    assert.deepEqual(state.saveOffers.effort, { kind: "help", topic: "effort" });
    assert.deepEqual(state.saveOffers.risk, { kind: "help", topic: "risk" });
    assert.equal(state.saveOffers.other, null);

    const refused = await call(db, "/api/billing/save", session, env, {
      method: "POST",
      body: JSON.stringify({ offer: "pause", reason: "price", months: 1 })
    });
    assert.equal(refused.status, 409, "only the offer shown for that reason can be taken");

    const cancelled = await call(db, "/api/billing/cancel", session, env, {
      method: "POST",
      body: JSON.stringify({ reason: "price", comment: "Too much for one site", offerShown: "yearly" })
    });
    assert.equal(cancelled.status, 200);
    const patch = dodo.calls.find((c) => c.method === "PATCH");
    assert.equal(patch.url, "https://test.dodopayments.com/subscriptions/sub_c1");
    assert.equal(patch.body.cancel_at_next_billing_date, true);
    assert.equal(patch.body.cancellation_feedback, "too_expensive");
    assert.deepEqual(
      sent.map((m) => m.headers?.["X-SEOFIXKIT-Tag"]),
      ["cancel-confirmed"]
    );

    const kept = await call(db, "/api/billing/keep", session, env, { method: "POST", body: "{}" });
    assert.equal(kept.status, 200);
    assert.equal(dodo.calls.at(-1).body.cancel_at_next_billing_date, false);
    const outcomes = db.rows("SELECT outcome, offer_shown, reason FROM retention_actions ORDER BY created_at");
    assert.deepEqual(outcomes, [
      { outcome: "cancel_scheduled", offer_shown: "yearly", reason: "price" },
      { outcome: "cancel_undone", offer_shown: "", reason: "" }
    ]);
  } finally {
    dodo.restore();
  }
});

test("a pause taken in the app resumes itself when its months run out", async () => {
  const db = createTestD1();
  plan(db, { id: "p1", owner: "break@acme.dev" });
  const session = signIn(db, "break@acme.dev");
  const dodo = stubFetch(() => ({}));
  try {
    const paused = await call(db, "/api/billing/save", session, DODO, {
      method: "POST",
      body: JSON.stringify({ offer: "pause", reason: "unused", months: 2 })
    });
    const { resumeAt } = await paused.json();
    assert.equal(paused.status, 200);
    assert.deepEqual(dodo.calls[0].body, { status: "paused" });
    assert.deepEqual(await resumeDuePauses({ WAITLIST_DB: db, ...DODO }), []);
    await db.prepare("UPDATE offer_entitlements SET status = 'paused' WHERE id = 'p1'").run();
    const later = new Date(Date.parse(resumeAt) + 60_000);
    assert.deepEqual(await resumeDuePauses({ WAITLIST_DB: db, ...DODO }, { now: later }), ["break@acme.dev"]);
    assert.deepEqual(dodo.calls.at(-1).body, { status: "active" });
    assert.deepEqual(await resumeDuePauses({ WAITLIST_DB: db, ...DODO }, { now: later }), [], "resumes once");
  } finally {
    dodo.restore();
  }
});

test("reports made on a plan stay readable for 14 days after it ends, then lock", async () => {
  const report = JSON.parse(fs.readFileSync(new URL("../e2e/fixtures/report.json", import.meta.url), "utf8"));
  const seed = (db, owner) =>
    db.insert("audit_reports", {
      id: "acme-report-0002",
      url: report.url,
      origin: report.origin,
      score: report.score,
      summary_json: "{}",
      report_json: JSON.stringify(report),
      created_at: iso(20),
      updated_at: iso(20),
      owner_email: owner,
      owner_session_hash: "s",
      target_host: new URL(report.url).hostname,
      expires_at: iso(-29)
    });
  const status = async (revokedDaysAgo) => {
    const db = createTestD1();
    seed(db, "ex@acme.dev");
    plan(db, { id: "g1", owner: "ex@acme.dev", status: "cancelled", revokedDaysAgo });
    const session = signIn(db, "ex@acme.dev");
    return (await call(db, "/api/reports/acme-report-0002/brief.md", session, { SEOFIXKIT_TEASER_REPORTS: "true" }))
      .status;
  };
  assert.notEqual(await status(3), 402);
  assert.equal(await status(15), 402);
});

test("property: at most one save offer, money offers only for price, and help links for risk and effort", () => {
  fc.assert(
    fc.property(
      fc.constantFrom(...CANCEL_REASONS, "", "anything"),
      fc.constantFrom("month", "year"),
      fc.boolean(),
      fc.boolean(),
      fc.integer({ min: 0, max: 50 }),
      (reason, interval, yearlyAvailable, pauseOn, discountPercent) => {
        const offer = pickSaveOffer({ reason, interval, yearlyAvailable, pauseOn, discountPercent });
        if (["other", "", "anything"].includes(reason)) return offer === null;
        if (["effort", "risk"].includes(reason)) return offer?.kind === "help" && offer.topic === reason;
        if (["missing", "unused", "done", "switched"].includes(reason)) {
          return pauseOn ? offer?.kind === "pause" : offer?.kind === "help" && offer.topic === "value";
        }
        if (offer === null) return true;
        if (offer.kind === "yearly") return interval === "month" && yearlyAvailable;
        if (offer.kind === "pause") return pauseOn;
        return (
          offer.kind === "discount" && reason === "price" && offer.percent === discountPercent && discountPercent > 0
        );
      }
    )
  );
});

test("property: billing is never both on hold and paused, and the latest event decides the state", () => {
  const kinds = [
    { event: "subscription_active", to_status: "active" },
    { event: "subscription_inactive", to_status: "on_hold" },
    { event: "subscription_inactive", to_status: "failed" },
    { event: "subscription_inactive", to_status: "paused" },
    { event: "subscription_inactive", to_status: "cancelled" },
    { event: "subscription_unchanged", detail_json: JSON.stringify({ eventType: "subscription.past_due" }) }
  ];
  fc.assert(
    fc.property(fc.array(fc.constantFrom(...kinds.keys()), { minLength: 1, maxLength: 12 }), (picks) => {
      const events = picks.map((pick, index) => ({
        id: `e${index}`,
        offer_key: "proof_monitoring",
        created_at: new Date(Date.UTC(2026, 0, 1, 0, index)).toISOString(),
        ...kinds[pick]
      }));
      const state = lifecycleStateFromEvents([...events].reverse());
      const set = [state.issue, state.paused, state.ended].filter(Boolean).length;
      const last = picks.at(-1);
      if (set > 1) return false;
      if (last === 0) return set === 0;
      if (last === 3) return Boolean(state.paused);
      if (last === 4) return Boolean(state.ended);
      return Boolean(state.issue);
    })
  );
});

test("property: each dunning follow-up fires on exactly one cron window, and renewal notices sit 25-35 days out", () => {
  fc.assert(
    fc.property(fc.integer({ min: 0, max: 20 * 24 }), (hoursAgo) => {
      const now = new Date("2026-12-05T12:00:00Z");
      const since = new Date(now.getTime() - hoursAgo * 3_600_000).toISOString();
      const day = dunningFollowUpDay(since, now);
      const days = hoursAgo / 24;
      if (day === 0) return !(days >= 3 && days < 6) && !(days >= 7 && days < 10);
      return days >= day && days < day + 3;
    })
  );
  fc.assert(
    fc.property(fc.integer({ min: -400, max: 400 }), (daysOut) => {
      const now = new Date("2026-12-05T12:00:00Z");
      const key = renewalNoticeKey({
        interval: "year",
        periodEnd: new Date(now.getTime() + daysOut * DAY).toISOString(),
        now
      });
      return Boolean(key) === (daysOut >= 25 && daysOut <= 35);
    })
  );
});

test("regional plan products keep their interval and switch to the yearly product of the same price tier", async () => {
  const { intervalForProduct, matchingProductId } = await import("../worker/lib/retention.js");
  const env = {
    ...DODO,
    DODO_SEOFIXKIT_PRODUCT_MONITORING_T1_ID: "pdt_pro_t1",
    DODO_SEOFIXKIT_PRODUCT_MONITORING_ANNUAL_T1_ID: "pdt_pro_year_t1"
  };
  assert.equal(intervalForProduct(env, "proof_monitoring", "pdt_pro_year_t1"), "year");
  assert.equal(intervalForProduct(env, "proof_monitoring", "pdt_pro_t1"), "month");
  assert.equal(matchingProductId(env, "proof_monitoring", "year", "pdt_pro_t1"), "pdt_pro_year_t1");
  assert.equal(matchingProductId(env, "proof_monitoring", "year", "pdt_pro"), "pdt_pro_year");
  assert.equal(matchingProductId({}, "proof_monitoring", "year", "pdt_pro"), "");
});

test("an Agency subscription switched to Pro in Dodo ends Agency access and starts Pro on the same subscription", async () => {
  const { createHmac, randomBytes: bytes } = await import("node:crypto");
  const secret = `whsec_${bytes(24).toString("base64")}`;
  const db = createTestD1();
  const env = {
    WAITLIST_DB: db,
    ...DODO,
    DODO_SEOFIXKIT_PRODUCT_AGENCY_ID: "pdt_agency",
    DODO_SEOFIXKIT_WEBHOOK_SECRET: secret
  };
  const webhook = (id, type, productId) => {
    const body = JSON.stringify({
      type,
      data: {
        subscription_id: "sub_a1",
        status: "active",
        customer: { email: "agency@acme.dev" },
        product_cart: [{ product_id: productId, quantity: 1 }],
        current_period_end: iso(-30),
        metadata: {
          product_key: "seofixkit_agency_workspace",
          offer_key: "agency_workspace",
          owner_email: "agency@acme.dev"
        }
      }
    });
    const timestamp = String(Math.floor(Date.now() / 1000));
    const key = Buffer.from(secret.replace(/^whsec_/, ""), "base64");
    const signature = `v1,${createHmac("sha256", key).update(`${id}.${timestamp}.${body}`).digest("base64")}`;
    return app.fetch(
      new Request(`${ORIGIN}/api/webhooks/dodo`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "webhook-id": id,
          "webhook-timestamp": timestamp,
          "webhook-signature": signature
        },
        body
      }),
      env,
      ctx
    );
  };
  assert.equal((await webhook("wh_a1", "subscription.active", "pdt_agency")).status, 200);
  assert.equal((await webhook("wh_a2", "subscription.plan_changed", "pdt_pro")).status, 200);
  const rows = db.rows(
    "SELECT offer_key, status, revoked_at IS NOT NULL AS revoked FROM offer_entitlements ORDER BY created_at, offer_key"
  );
  assert.deepEqual(rows, [
    { offer_key: "agency_workspace", status: "plan_changed", revoked: 1 },
    { offer_key: "proof_monitoring", status: "active", revoked: 0 }
  ]);
  assert.equal((await webhook("wh_a3", "subscription.renewed", "pdt_pro")).status, 200);
  assert.equal(
    db.rows("SELECT COUNT(*) AS n FROM offer_entitlements WHERE revoked_at IS NULL")[0].n,
    1,
    "one live plan per subscription"
  );
});

test("an Agency customer who says it costs too much is offered Pro, switched at the next renewal", async () => {
  const db = createTestD1();
  db.insert("offer_entitlements", {
    id: "ag1",
    owner_email: "agency@acme.dev",
    offer_key: "agency_workspace",
    status: "active",
    source: "dodo_subscription",
    provider: "dodo",
    product_id: "pdt_agency",
    subscription_id: "sub_ag1",
    current_period_end: iso(-12),
    created_at: iso(40),
    updated_at: iso(40)
  });
  const session = signIn(db, "agency@acme.dev");
  const env = { ...DODO, DODO_SEOFIXKIT_PRODUCT_AGENCY_ID: "pdt_agency" };
  const dodo = stubFetch(({ method }) =>
    method === "GET"
      ? {
          status: "active",
          next_billing_date: iso(-12),
          scheduled_change: { product_id: "pdt_pro", effective_at: iso(-12) }
        }
      : {}
  );
  try {
    const state = await (await call(db, "/api/billing/lifecycle?live=1", session, env)).json();
    assert.deepEqual(state.saveOffers.price, { kind: "downgrade" });
    const saved = await call(db, "/api/billing/save", session, env, {
      method: "POST",
      body: JSON.stringify({ offer: "downgrade", reason: "price" })
    });
    assert.equal(saved.status, 200);
    const change = dodo.calls.find((c) => c.url.endsWith("/change-plan"));
    assert.equal(change.body.product_id, "pdt_pro");
    assert.equal(change.body.effective_at, "next_billing_date");
    const after = await (await call(db, "/api/billing/lifecycle?live=1", session, env)).json();
    assert.equal(after.plan.scheduledChange.name, "Pro");
  } finally {
    dodo.restore();
  }
});

const UPGRADE_ENV = {
  ...DODO,
  DODO_SEOFIXKIT_PRODUCT_AGENCY_ID: "pdt_agency",
  DODO_SEOFIXKIT_BRAND_ID: "brand-1",
  DODO_SEOFIXKIT_WEBHOOK_SECRET: "whsec_dGVzdA=="
};

const upgradePreview = (call) =>
  call.url.endsWith("/change-plan/preview")
    ? {
        immediate_charge: { summary: { total_amount: 1850, currency: "USD" } },
        new_plan: { recurring_pre_tax_amount: 9900, currency: "USD", next_billing_date: "2027-01-06T00:00:00Z" }
      }
    : {};

const upgrade = (db, session, confirm) =>
  call(db, "/api/beta/agency-checkout", session, UPGRADE_ENV, {
    method: "POST",
    body: JSON.stringify(confirm ? { confirm: true } : {})
  });

test("a Pro customer sees the prorated amount, confirms, and is switched on the same subscription", async () => {
  const db = createTestD1();
  plan(db, { id: "pro-up", owner: "pro@acme.dev", productId: "pdt_pro" });
  const session = signIn(db, "pro@acme.dev");
  const dodo = stubFetch(upgradePreview);
  try {
    const preview = await (await upgrade(db, session, false)).json();
    assert.equal(preview.mode, "upgrade_preview", JSON.stringify(preview));
    assert.deepEqual(preview.upgrade, {
      trial: false,
      dueToday: "$18.50",
      nextAmount: "$99.00",
      nextBillingDate: "2027-01-06T00:00:00Z"
    });
    assert.ok(!dodo.calls.some((c) => c.url.endsWith("/change-plan")), "nothing changes before the customer confirms");

    const response = await upgrade(db, session, true);
    const body = await response.json();
    assert.equal(response.status, 200, JSON.stringify(body));
    assert.equal(body.mode, "upgraded");
    const change = dodo.calls.find((c) => c.url.endsWith("/subscriptions/sub_pro-up/change-plan"));
    assert.deepEqual(change?.body, {
      product_id: "pdt_agency",
      quantity: 1,
      proration_billing_mode: "prorated_immediately",
      effective_at: "immediately",
      on_payment_failure: "prevent_change"
    });
    assert.ok(!dodo.calls.some((c) => c.url.endsWith("/checkouts")), "no second subscription is opened");
    assert.ok(!dodo.calls.some((c) => c.body?.status === "cancelled"), "Pro is not cancelled outright");
  } finally {
    dodo.restore();
  }
});

test("a Pro trial upgrades to Agency without a charge today and keeps its trial end", async () => {
  const db = createTestD1();
  const trialEnd = iso(-5);
  plan(db, { id: "pro-trial", owner: "trial@acme.dev", productId: "pdt_pro", periodEnd: trialEnd });
  db.sqlite.prepare("UPDATE offer_entitlements SET trial_ends_at = ? WHERE id = 'pro-trial'").run(trialEnd);
  const session = signIn(db, "trial@acme.dev");
  const dodo = stubFetch(upgradePreview);
  try {
    const preview = await (await upgrade(db, session, false)).json();
    assert.equal(preview.upgrade.trial, true);
    assert.equal(preview.upgrade.dueToday, "$0.00");
    assert.equal(preview.upgrade.nextBillingDate, trialEnd);
    assert.equal((await upgrade(db, session, true)).status, 200);
    const change = dodo.calls.find((c) => c.url.endsWith("/change-plan"));
    assert.equal(change.body.proration_billing_mode, "do_not_bill");
    assert.equal(change.body.on_payment_failure, "prevent_change");
  } finally {
    dodo.restore();
  }
});

test("a declined upgrade payment leaves Pro on and tells the customer", async () => {
  const db = createTestD1();
  plan(db, { id: "pro-dec", owner: "declined@acme.dev", productId: "pdt_pro" });
  const session = signIn(db, "declined@acme.dev");
  const dodo = stubFetch(upgradePreview);
  try {
    assert.equal((await upgrade(db, session, true)).status, 200);
  } finally {
    dodo.restore();
  }
  const { createHmac } = await import("node:crypto");
  const body = JSON.stringify({
    type: "payment.failed",
    data: { payment_id: "pay_dec", subscription_id: "sub_pro-dec", status: "failed", customer: {} }
  });
  const timestamp = String(Math.floor(Date.now() / 1000));
  const key = Buffer.from("dGVzdA==", "base64");
  const signature = `v1,${createHmac("sha256", key).update(`wh_dec.${timestamp}.${body}`).digest("base64")}`;
  const hook = await app.fetch(
    new Request(`${ORIGIN}/api/webhooks/dodo`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "webhook-id": "wh_dec",
        "webhook-timestamp": timestamp,
        "webhook-signature": signature
      },
      body
    }),
    { ...UPGRADE_ENV, WAITLIST_DB: db },
    ctx
  );
  assert.equal(hook.status, 200, await hook.clone().text());
  const summary = await (await call(db, "/api/billing/summary", session, UPGRADE_ENV)).json();
  assert.ok(summary.monitoring.upgradeFailedAt, JSON.stringify(summary.monitoring));
  assert.equal(summary.monitoring.status, "active");
});

async function sendDodoWebhook(env, id, type, data) {
  const { createHmac } = await import("node:crypto");
  const body = JSON.stringify({ type, data });
  const timestamp = String(Math.floor(Date.now() / 1000));
  const key = Buffer.from(env.DODO_SEOFIXKIT_WEBHOOK_SECRET.replace(/^whsec_/, ""), "base64");
  const signature = `v1,${createHmac("sha256", key).update(`${id}.${timestamp}.${body}`).digest("base64")}`;
  return app.fetch(
    new Request(`${ORIGIN}/api/webhooks/dodo`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "webhook-id": id,
        "webhook-timestamp": timestamp,
        "webhook-signature": signature
      },
      body
    }),
    env,
    ctx
  );
}

test("deleting an account cancels a Pro plan that Dodo's webhooks put on hold or paused", async () => {
  const { deleteAccount } = await import("../worker/lib/account-deletion.js");
  for (const status of ["on_hold", "paused"]) {
    const db = createTestD1();
    const owner = `${status}@acme.dev`;
    const env = { WAITLIST_DB: db, ...DODO, DODO_SEOFIXKIT_WEBHOOK_SECRET: "whsec_dGVzdA==" };
    const subscription = (subStatus) => ({
      subscription_id: `sub_${status}`,
      status: subStatus,
      customer: { email: owner },
      product_cart: [{ product_id: "pdt_pro", quantity: 1 }],
      current_period_end: iso(-20),
      metadata: { product_key: "seofixkit_proof_monitoring", offer_key: "proof_monitoring", owner_email: owner }
    });
    assert.equal(
      (await sendDodoWebhook(env, `wh_${status}_1`, "subscription.active", subscription("active"))).status,
      200
    );
    assert.equal(
      (await sendDodoWebhook(env, `wh_${status}_2`, `subscription.${status}`, subscription(status))).status,
      200
    );
    assert.deepEqual(db.rows("SELECT status, revoked_at IS NOT NULL AS revoked FROM offer_entitlements"), [
      { status, revoked: 1 }
    ]);
    const dodo = stubFetch(() => ({}));
    try {
      const result = await deleteAccount(env, owner);
      assert.equal(result.ok, true, JSON.stringify(result));
      const cancel = dodo.calls.find((c) => c.method === "PATCH");
      assert.equal(cancel?.url.endsWith(`/subscriptions/sub_${status}`), true, JSON.stringify(dodo.calls));
      assert.equal(cancel.body.status, "cancelled");
    } finally {
      dodo.restore();
    }
  }
});
