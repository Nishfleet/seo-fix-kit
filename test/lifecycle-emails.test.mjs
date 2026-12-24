import assert from "node:assert/strict";
import test from "node:test";
import { sendLifecycleEmails } from "../worker/lib/lifecycle-emails.js";
import { createTestD1 } from "./support/d1.mjs";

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

test("the weekly email says how many problems were fixed since the last check, and stays quiet when none were", async () => {
  const { db, env, sent } = mailWorld();
  const report = (id, delta) => ({
    url: `https://${id}.dev/`,
    score: 70,
    findings: [{ title: "Missing H1", severity: "warning", fix: "Add one H1." }],
    repairPlan: [{ title: "Missing H1", severity: "warning", fix: "Add one H1.", scoreGain: 3, priority: 1 }],
    reportDelta: delta
  });
  const fixedThree = {
    status: "ready",
    previous: { scannedAt: "2026-12-07T09:00:00Z", score: 61 },
    summary: { scoreBefore: 61, scoreNow: 70, fixedIssuesCount: 7 },
    fixedProblems: [{ title: "A" }, { title: "B" }, { title: "C" }]
  };
  const noneFixed = { status: "ready", previous: { scannedAt: "2026-12-07T09:00:00Z", score: 70 }, summary: {} };
  for (const [email, id, delta] of [
    ["fixed@acme.dev", "fixed", fixedThree],
    ["none@acme.dev", "none", noneFixed],
    ["first@acme.dev", "first", { status: "first_run" }]
  ]) {
    plan(db, email, "2026-12-01T00:00:00Z");
    db.insert("audit_reports", {
      id: `report-${id}`,
      url: `https://${id}.dev/`,
      origin: `https://${id}.dev`,
      score: 70,
      summary_json: "{}",
      report_json: JSON.stringify(report(id, delta)),
      owner_email: email,
      target_host: `${id}.dev`,
      created_at: "2026-12-14T06:00:00Z",
      updated_at: "2026-12-14T06:00:00Z"
    });
  }
  await sendLifecycleEmails(env, { now: new Date("2026-12-14T09:00:00Z") });
  const weekly = (email) => sent.find((m) => m.headers?.["X-SEOFIXKIT-Tag"] === "weekly-tasks" && m.to === email);
  const fixed = weekly("fixed@acme.dev");
  assert.ok(fixed, "the owner with fixes gets the weekly email");
  assert.match(fixed.text, /You fixed 3 problems since the check on 7 Dec 2026\./, "problems, not page findings");
  assert.match(fixed.text, /Your score went from 61 to 70\./);
  for (const email of ["none@acme.dev", "first@acme.dev"]) {
    const mail = weekly(email);
    assert.ok(mail, `${email} still gets this week's fixes`);
    assert.doesNotMatch(mail.text, /You fixed|Your score went/, `${email} gets no progress line`);
  }
});
