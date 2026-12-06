import assert from "node:assert/strict";
import test from "node:test";
import { hasAnyPaidPlan, hasSubscriptionPlan } from "../worker/lib/paid-features.js";
import { uptimeAlertsIncluded } from "../worker/lib/uptime.js";
import { createTestD1 } from "./support/d1.mjs";

const now = new Date().toISOString();

function world() {
  const db = createTestD1();
  db.seed("fix_requests", {
    id: "fr_1",
    report_id: "rep_1",
    owner_email: "pack@example.com",
    target_url: "https://pack.com/",
    target_host: "pack.com",
    status: "paid",
    is_test: 0,
    paid_at: now
  });
  for (const [owner, key] of [
    ["pro@example.com", "proof_monitoring"],
    ["agency@example.com", "agency_workspace"],
    ["sprint@example.com", "repair_sprint"]
  ]) {
    db.seed("offer_entitlements", {
      id: `ent_${key}`,
      owner_email: owner,
      offer_key: key,
      status: "active",
      created_at: now,
      updated_at: now
    });
  }
  return { WAITLIST_DB: db };
}

test("ongoing alerts and outreach sending need Pro or Agency, not a one-time Fix Pack", async () => {
  const env = world();
  assert.equal(await hasAnyPaidPlan(env, "pack@example.com"), true);
  assert.equal(await hasSubscriptionPlan(env, "pack@example.com"), false);
  assert.equal(await uptimeAlertsIncluded(env, "pack@example.com"), false);
  assert.equal(await hasSubscriptionPlan(env, "sprint@example.com"), false);
  assert.equal(await hasSubscriptionPlan(env, "pro@example.com"), true);
  assert.equal(await uptimeAlertsIncluded(env, "agency@example.com"), true);
  assert.equal(await hasSubscriptionPlan(env, "", { accessMode: "founder-override" }), true);
  assert.equal(await hasSubscriptionPlan(env, "nobody@example.com"), false);
});
