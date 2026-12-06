import assert from "node:assert/strict";
import test from "node:test";
import { hasAnyPaidPlan, hasSubscriptionPlan } from "../worker/lib/paid-features.js";
import { uptimeAlertsIncluded } from "../worker/lib/uptime.js";
import { sendLifecycleEmails } from "../worker/lib/lifecycle-emails.js";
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

function mailWorld() {
  const db = createTestD1();
  const sent = [];
  const env = {
    WAITLIST_DB: db,
    SEOFIXKIT_EMAIL_FROM: "hello@seofixkit.com",
    EMAIL: { send: async (message) => sent.push(message) }
  };
  return { db, env, sent };
}

function plan(db, email, createdAt) {
  db.insert("offer_entitlements", {
    id: `ent-${email}`,
    owner_email: email,
    offer_key: "proof_monitoring",
    status: "active",
    source: "dodo_subscription",
    provider: "dodo",
    created_at: createdAt,
    updated_at: createdAt
  });
}

test("every new subscriber gets a welcome, even past one batch", async () => {
  const { db, env, sent } = mailWorld();
  const now = new Date("2026-12-09T12:00:00Z");
  for (let i = 0; i < 40; i += 1) plan(db, `u${String(i).padStart(2, "0")}@acme.dev`, "2026-12-08T10:00:00Z");
  const welcomed = () => sent.filter((m) => m.headers?.["X-SEOFIXKIT-Tag"] === "plan-welcome").length;
  await sendLifecycleEmails(env, { now });
  assert.equal(welcomed(), 25);
  await sendLifecycleEmails(env, { now: new Date(now.getTime() + 15 * 60_000) });
  assert.equal(welcomed(), 40);
});

test("weekly tasks arrive on the owner's own Monday morning, even when UTC is still Sunday", async () => {
  const { db, env, sent } = mailWorld();
  const email = "sydney@acme.dev";
  plan(db, email, "2026-12-01T00:00:00Z");
  db.insert("workspace_settings", {
    owner_email: email,
    time_zone: "Australia/Sydney",
    created_at: "2026-12-01T00:00:00Z",
    updated_at: "2026-12-01T00:00:00Z"
  });
  const report = {
    url: "https://acme.dev/",
    findings: [{ title: "Missing H1", severity: "warning", fix: "Add one H1." }],
    repairPlan: [{ title: "Missing H1", severity: "warning", fix: "Add one H1.", scoreGain: 3, priority: 1 }]
  };
  db.insert("audit_reports", {
    id: "report-syd",
    url: "https://acme.dev/",
    origin: "https://acme.dev",
    score: 80,
    summary_json: "{}",
    report_json: JSON.stringify(report),
    owner_email: email,
    target_host: "acme.dev",
    created_at: "2026-12-05T10:00:00Z",
    updated_at: "2026-12-05T10:00:00Z"
  });
  const tasks = () => sent.filter((m) => m.headers?.["X-SEOFIXKIT-Tag"] === "weekly-tasks").length;
  await sendLifecycleEmails(env, { now: new Date("2026-12-13T21:00:00Z") });
  assert.equal(tasks(), 1, "08:00 Monday in Sydney is 21:00 Sunday UTC");
  await sendLifecycleEmails(env, { now: new Date("2026-12-14T21:00:00Z") });
  assert.equal(tasks(), 1, "once a week");
});
