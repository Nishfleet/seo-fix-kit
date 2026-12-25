import assert from "node:assert/strict";
import test from "node:test";
import { outreachWeek, sendLifecycleEmails } from "../worker/lib/lifecycle-emails.js";
import { createTestD1 } from "./support/d1.mjs";

const NOW = new Date("2026-12-14T09:00:00Z");

function prospect(db, email, domain, fields) {
  db.insert("outreach_prospects", {
    owner_email: email,
    site_domain: "acme.dev",
    prospect_domain: domain,
    status: "contacted",
    note: "",
    link_url: "",
    created_at: "2026-11-01T00:00:00Z",
    updated_at: "2026-11-01T00:00:00Z",
    ...fields
  });
}

function world(email) {
  const db = createTestD1();
  const sent = [];
  const env = {
    WAITLIST_DB: db,
    SEOFIXKIT_EMAIL_FROM: "hello@seofixkit.com",
    EMAIL: { send: async (message) => sent.push(message) }
  };
  db.insert("offer_entitlements", {
    id: `ent-${email}`,
    owner_email: email,
    offer_key: "proof_monitoring",
    status: "active",
    source: "dodo_subscription",
    provider: "dodo",
    created_at: "2026-12-01T00:00:00Z",
    updated_at: "2026-12-01T00:00:00Z"
  });
  db.insert("audit_reports", {
    id: "report-acme",
    url: "https://www.acme.dev/",
    origin: "https://www.acme.dev",
    score: 70,
    summary_json: "{}",
    report_json: JSON.stringify({
      url: "https://www.acme.dev/",
      findings: [{ title: "Missing H1", severity: "warning", fix: "Add one H1." }],
      repairPlan: [{ title: "Missing H1", severity: "warning", fix: "Add one H1.", scoreGain: 3, priority: 1 }]
    }),
    owner_email: email,
    target_host: "www.acme.dev",
    created_at: "2026-12-14T06:00:00Z",
    updated_at: "2026-12-14T06:00:00Z"
  });
  return { db, env, sent };
}

test("the week's outreach counts only this week's emails and replies, links live now, and links lost this week", async () => {
  const email = "owner@acme.dev";
  const { db, env } = world(email);
  prospect(db, email, "a.com", { contacted_at: "2026-12-10T00:00:00Z" });
  prospect(db, email, "b.com", {
    status: "replied",
    contacted_at: "2026-12-09T00:00:00Z",
    replied_at: "2026-12-12T00:00:00Z"
  });
  prospect(db, email, "c.com", { status: "won", contacted_at: "2026-11-02T00:00:00Z", link_status: "live" });
  prospect(db, email, "d.com", {
    status: "won",
    contacted_at: "2026-11-02T00:00:00Z",
    link_status: "missing",
    link_checked_at: "2026-12-13T00:00:00Z"
  });
  prospect(db, email, "e.com", {
    status: "won",
    contacted_at: "2026-10-02T00:00:00Z",
    link_status: "page-gone",
    link_checked_at: "2026-11-20T00:00:00Z"
  });
  prospect(db, "someone@else.dev", "f.com", { contacted_at: "2026-12-10T00:00:00Z" });
  assert.deepEqual(await outreachWeek(env, email, "www.acme.dev", NOW), { contacted: 2, replied: 1, live: 1, lost: 1 });
  assert.equal(await outreachWeek(env, "nobody@acme.dev", "acme.dev", NOW), null);
});

test("the Monday email adds the outreach round-up when the owner does outreach, and leaves it out when they don't", async () => {
  const email = "owner@acme.dev";
  const quiet = world(email);
  await sendLifecycleEmails(quiet.env, { now: NOW });
  const plain = quiet.sent.find((m) => m.headers?.["X-SEOFIXKIT-Tag"] === "weekly-tasks");
  assert.ok(plain, "the owner gets the weekly email");
  assert.doesNotMatch(plain.text, /Link outreach/);

  const busy = world(email);
  prospect(busy.db, email, "a.com", { contacted_at: "2026-12-10T00:00:00Z" });
  prospect(busy.db, email, "b.com", {
    status: "replied",
    contacted_at: "2026-12-09T00:00:00Z",
    replied_at: "2026-12-12T00:00:00Z"
  });
  prospect(busy.db, email, "c.com", { status: "won", link_status: "live" });
  prospect(busy.db, email, "g.com", { status: "won", link_status: "live" });
  await sendLifecycleEmails(busy.env, { now: NOW });
  const mail = busy.sent.find((m) => m.headers?.["X-SEOFIXKIT-Tag"] === "weekly-tasks");
  assert.match(mail.text, /Link outreach in the last 7 days: 2 sites contacted, 1 reply, 0 links lost\./);
  assert.match(mail.text, /2 links you won are live\./);
  assert.match(mail.text, /sort each reply and copy a suggested answer/);
  assert.match(mail.text, /Missing H1/, "the week's fixes are still there");
});
