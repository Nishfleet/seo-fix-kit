import assert from "node:assert/strict";
import test from "node:test";
import { createTestD1 } from "./support/d1.mjs";

const DAY = 86_400_000;
const iso = (daysAgo) => new Date(Date.now() - daysAgo * DAY).toISOString();

test("a failed renewal and a cancellation each get one email, and the digest counts subscribers and MRR", async () => {
  const { sendLifecycleEmails } = await import("../worker/lib/lifecycle-emails.js");
  const { subscriptionSummary } = await import("../worker/lib/attribution.js");
  const db = createTestD1();
  const sent = [];
  const env = {
    WAITLIST_DB: db,
    SEOFIXKIT_EMAIL_FROM: "hello@seofixkit.com",
    EMAIL: { send: async (message) => sent.push(message) }
  };
  const event = (id, owner, offer, eventType, from = "active") =>
    db.insert("offer_entitlement_events", {
      id,
      entitlement_id: `ent-${id}`,
      owner_email: owner,
      offer_key: offer,
      event: "subscription_inactive",
      from_status: from,
      to_status: "inactive",
      detail_json: JSON.stringify({ eventType, webhookId: `wh-${id}` }),
      created_at: iso(0)
    });
  event("e1", "card@acme.dev", "proof_monitoring", "subscription.on_hold");
  db.insert("dodo_webhook_events", {
    webhook_id: "wh-e1",
    event_type: "subscription.on_hold",
    status: "processed",
    payload_json: JSON.stringify({ data: { recurring_pre_tax_amount: 9900, currency: "USD" } }),
    first_received_at: iso(0),
    last_received_at: iso(0),
    created_at: iso(0),
    updated_at: iso(0)
  });
  event("e2", "bye@acme.dev", "agency_workspace", "subscription.cancelled");
  event("e3", "again@acme.dev", "proof_monitoring", "subscription.cancelled", "inactive");
  for (const [id, owner, offer] of [
    ["p1", "a@acme.dev", "proof_monitoring"],
    ["p2", "b@acme.dev", "proof_monitoring"],
    ["g1", "c@acme.dev", "agency_workspace"]
  ]) {
    db.insert("offer_entitlements", {
      id,
      owner_email: owner,
      offer_key: offer,
      status: "active",
      source: "dodo-webhook",
      provider: "dodo",
      created_at: iso(30),
      updated_at: iso(30)
    });
  }

  await sendLifecycleEmails(env);
  await sendLifecycleEmails(env);
  const subjects = Object.fromEntries(sent.map((m) => [m.to, m.subject]));
  assert.equal(subjects["card@acme.dev"], "Your Pro payment didn't go through");
  assert.equal(subjects["bye@acme.dev"], "Your Agency Workspace plan is cancelled");
  assert.equal(subjects["again@acme.dev"], undefined, "only a real active-to-inactive change emails");
  assert.equal(sent.filter((m) => m.to === "card@acme.dev").length, 1);
  assert.match(
    sent.find((m) => m.to === "card@acme.dev").text,
    /^Amount: \$99\.00\nFailed on: \d{1,2} [A-Z][a-z]{2} \d{4}$/m,
    "the failed-payment email says how much and when"
  );
  assert.match(sent.find((m) => m.to === "bye@acme.dev").text, /what made you cancel/);

  assert.deepEqual(
    await subscriptionSummary(env, iso(7)),
    {
      pro: 2,
      agency: 1,
      yearly: 0,
      mrrUsd: 447,
      endedLast7Days: 2
    },
    "two Pro at $99 and one Agency Workspace at $249, the live list prices"
  );
});

test("payment reminders and the recovered email show the amount and date from the stored webhook", async () => {
  const { sendLifecycleEmails } = await import("../worker/lib/lifecycle-emails.js");
  const db = createTestD1();
  const sent = [];
  const env = {
    WAITLIST_DB: db,
    SEOFIXKIT_EMAIL_FROM: "hello@seofixkit.com",
    EMAIL: { send: async (message) => sent.push(message) }
  };
  const event = (id, owner, kind, eventType, daysAgo, amount) => {
    db.insert("offer_entitlement_events", {
      id,
      entitlement_id: `ent-${id}`,
      owner_email: owner,
      offer_key: "proof_monitoring",
      event: kind,
      from_status: kind === "subscription_active" ? "on_hold" : "active",
      to_status: kind === "subscription_active" ? "active" : "on_hold",
      detail_json: JSON.stringify({ eventType, webhookId: `wh-${id}` }),
      created_at: iso(daysAgo)
    });
    db.insert("dodo_webhook_events", {
      webhook_id: `wh-${id}`,
      event_type: eventType,
      status: "processed",
      payload_json: JSON.stringify({ data: { recurring_pre_tax_amount: amount, currency: "USD" } }),
      first_received_at: iso(daysAgo),
      last_received_at: iso(daysAgo),
      created_at: iso(daysAgo),
      updated_at: iso(daysAgo)
    });
  };
  event("d1", "late@acme.dev", "subscription_inactive", "subscription.on_hold", 3.5, 9900);
  event("r0", "back@acme.dev", "subscription_inactive", "subscription.on_hold", 1, 4900);
  event("r1", "back@acme.dev", "subscription_active", "subscription.active", 0, 4900);

  await sendLifecycleEmails(env);
  const reminder = sent.find((m) => m.to === "late@acme.dev");
  assert.equal(reminder.subject, "Your Pro payment still needs a new card");
  assert.match(reminder.text, /^Amount: \$99\.00\nFailed on: \d{1,2} [A-Z][a-z]{2} \d{4}$/m);
  const recovered = sent.find((m) => m.to === "back@acme.dev" && /back on/.test(m.subject));
  assert.match(recovered.text, /^Amount: \$49\.00\nPaid on: \d{1,2} [A-Z][a-z]{2} \d{4}$/m);
  assert.match(recovered.html, />Paid on<\/td>/);
});

test("a delivered Fix Pack earns one Pro email, a lapsed subscriber one win-back, and an unused plan one nudge a month", async () => {
  const { sendLifecycleEmails } = await import("../worker/lib/lifecycle-emails.js");
  const db = createTestD1();
  const sent = [];
  const env = {
    WAITLIST_DB: db,
    SEOFIXKIT_EMAIL_FROM: "hello@seofixkit.com",
    EMAIL: { send: async (message) => sent.push(message) }
  };
  const plan = (id, owner, createdDaysAgo, status = "active") =>
    db.insert("offer_entitlements", {
      id,
      owner_email: owner,
      offer_key: "proof_monitoring",
      status,
      source: "dodo-webhook",
      provider: "dodo",
      created_at: iso(createdDaysAgo),
      updated_at: iso(createdDaysAgo)
    });
  const delivered = (id, owner) =>
    db.insert("fix_requests", {
      id,
      report_id: `r-${id}`,
      owner_email: owner,
      target_url: "https://acme.dev/",
      target_host: "acme.dev",
      status: "delivered",
      is_test: 0,
      delivered_at: iso(1),
      created_at: iso(5),
      updated_at: iso(1)
    });
  delivered("f1", "fixpack@acme.dev");
  delivered("f2", "already-pro@acme.dev");
  delivered("f3", "chargeback@acme.dev");
  db.sqlite.exec("UPDATE fix_requests SET dispute_event = 'dispute.lost' WHERE id = 'f3'");
  plan("p0", "already-pro@acme.dev", 2);
  db.insert("offer_entitlement_events", {
    id: "gone",
    entitlement_id: "x",
    owner_email: "lapsed@acme.dev",
    offer_key: "proof_monitoring",
    event: "subscription_inactive",
    from_status: "active",
    to_status: "cancelled",
    detail_json: "{}",
    created_at: iso(31)
  });
  plan("p1", "idle@acme.dev", 40);
  plan("p2", "busy@acme.dev", 40);
  db.insert("audit_jobs", {
    id: "j1",
    owner_email: "busy@acme.dev",
    target_url: "https://busy.dev/",
    target_host: "busy.dev",
    status: "completed",
    created_at: iso(3),
    updated_at: iso(3)
  });

  await sendLifecycleEmails(env);
  await sendLifecycleEmails(env);
  const to = (tag) => sent.filter((m) => m.headers?.["X-SEOFIXKIT-Tag"] === tag).map((m) => m.to);
  assert.deepEqual(to("pro-upsell"), ["fixpack@acme.dev"]);
  assert.deepEqual(to("win-back"), ["lapsed@acme.dev"]);
  assert.deepEqual(to("inactive-nudge"), ["idle@acme.dev"]);
});
