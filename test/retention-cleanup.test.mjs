import assert from "node:assert/strict";
import test from "node:test";
import { cleanupExpiredRows } from "../worker/lib/db.js";
import { createTestD1 } from "./support/d1.mjs";

const OWNER = "owner@site.example";
const DAY = 86_400_000;
const iso = (ms) => new Date(ms).toISOString();

test("old call rows are pruned and old outreach mail loses its body and address", async () => {
  const db = createTestD1();
  const now = Date.now();
  for (const [day, calls] of [
    [iso(now - 900 * DAY).slice(0, 10), 3],
    [iso(now - 10 * DAY).slice(0, 10), 4]
  ])
    db.insert("callrail_daily_calls", {
      owner_email: OWNER,
      target_host: "site.example",
      day,
      landing_path: "/",
      source: "organic",
      calls
    });
  const message = (id, status, at) =>
    db.insert("outreach_messages", {
      id,
      owner_email: OWNER,
      site_domain: "site.example",
      prospect_domain: "blog.net",
      to_email: "ed@blog.net",
      subject: "Hi",
      body: "Hello Ed",
      step: 0,
      provider: "google",
      status,
      send_at: at,
      sent_at: status === "sent" ? at : null,
      created_at: at
    });
  message("old", "sent", iso(now - 400 * DAY));
  message("new", "sent", iso(now - 10 * DAY));
  await cleanupExpiredRows({ WAITLIST_DB: db });
  assert.deepEqual(
    db.rows("SELECT calls FROM callrail_daily_calls").map((row) => row.calls),
    [4]
  );
  assert.deepEqual(db.rows("SELECT id, to_email, body FROM outreach_messages ORDER BY id"), [
    { id: "new", to_email: "ed@blog.net", body: "Hello Ed" },
    { id: "old", to_email: "", body: "" }
  ]);
});

test("webhook deliveries are kept 30 days once settled, and a removed webhook's events go after a day", async () => {
  const db = createTestD1();
  const now = Date.now();
  const hook = (id, status, revokedAt = null) =>
    db.insert("api_webhooks", {
      id,
      owner_email: OWNER,
      url: `https://hooks.example/${id}`,
      status,
      created_at: iso(now - 90 * DAY),
      updated_at: iso(now - 90 * DAY),
      revoked_at: revokedAt
    });
  hook("live", "active");
  hook("gone", "revoked", iso(now - 5 * DAY));
  const event = (id, webhookId, status, ageDays) =>
    db.insert("api_webhook_events", {
      id,
      webhook_id: webhookId,
      owner_email: OWNER,
      event_type: "audit.completed",
      status,
      payload_json: "{}",
      created_at: iso(now - ageDays * DAY)
    });
  event("old-delivered", "live", "delivered", 31);
  event("old-failed", "live", "failed", 31);
  event("old-retrying", "live", "retrying", 31);
  event("recent-delivered", "live", "delivered", 29);
  event("gone-recent", "gone", "retrying", 2);
  event("gone-today", "gone", "delivered", 0);
  await cleanupExpiredRows({ WAITLIST_DB: db });
  assert.deepEqual(
    db.rows("SELECT id FROM api_webhook_events ORDER BY id").map((row) => row.id),
    ["gone-today", "old-retrying", "recent-delivered"]
  );
});

test("daily Google token refresh counts are kept 90 days", async () => {
  const db = createTestD1();
  const now = Date.now();
  db.insert("google_token_outcomes", { day: iso(now - 120 * DAY).slice(0, 10), outcome: "ok", count: 5 });
  db.insert("google_token_outcomes", { day: iso(now - 10 * DAY).slice(0, 10), outcome: "ok", count: 7 });
  await cleanupExpiredRows({ WAITLIST_DB: db });
  assert.deepEqual(
    db.rows("SELECT count FROM google_token_outcomes").map((row) => row.count),
    [7]
  );
});
