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
      detail_json: JSON.stringify({ eventType }),
      created_at: iso(0)
    });
  event("e1", "card@acme.dev", "proof_monitoring", "subscription.on_hold");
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
  assert.match(sent.find((m) => m.to === "bye@acme.dev").text, /what made you cancel/);

  assert.deepEqual(await subscriptionSummary(env, iso(7)), { pro: 2, agency: 1, mrrUsd: 447, endedLast7Days: 2 });
});
