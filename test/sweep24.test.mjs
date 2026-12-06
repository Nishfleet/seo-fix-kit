import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import test from "node:test";
import { app } from "../worker/index.js";
import { exportAccountData } from "../worker/lib/account-export.js";
import { CALLRAIL_PLAN_ERROR, syncDueCallRail } from "../worker/lib/callrail.js";
import { cleanupExpiredRows } from "../worker/lib/db.js";
import { PLAN_REASON, runOutreachMail, saveMailConnection } from "../worker/lib/outreach-mail.js";
import { createTestD1 } from "./support/d1.mjs";

const OWNER = "owner@site.example";
const DAY = 86_400_000;
const iso = (ms) => new Date(ms).toISOString();

test("follow-ups stop sending when the owner's subscription has ended", async () => {
  const db = createTestD1();
  const env = {
    WAITLIST_DB: db,
    GOOGLE_TOKEN_KEY: randomBytes(32).toString("base64url"),
    GOOGLE_OAUTH_CLIENT_ID: "id",
    GOOGLE_OAUTH_CLIENT_SECRET: "secret"
  };
  const now = Date.parse("2026-12-10T10:00:00.000Z");
  await saveMailConnection(env, OWNER, "google", { refreshToken: "r", email: OWNER, canRead: true });
  db.insert("outreach_messages", {
    id: "m1",
    owner_email: OWNER,
    site_domain: "site.example",
    prospect_domain: "blog.net",
    to_email: "ed@blog.net",
    subject: "Hi",
    body: "Bump",
    step: 1,
    provider: "google",
    thread_id: "t1",
    status: "scheduled",
    send_at: iso(now - 1000),
    created_at: iso(now - 3 * DAY)
  });
  const sent = [];
  const fetcher = async (url) => {
    sent.push(String(url));
    return Response.json({ access_token: "token", id: "x", threadId: "t1", messages: [] });
  };
  const result = await runOutreachMail(env, { fetcher, now });
  assert.equal(result.sent, 0);
  assert.ok(!sent.some((url) => url.includes("/messages/send")));
  assert.deepEqual(db.rows("SELECT status, error FROM outreach_messages"), [
    { status: "scheduled", error: PLAN_REASON }
  ]);
});

test("a hosted agent desk goes dark once its owner has no subscription", async () => {
  const db = createTestD1();
  db.insert("agent_desks", {
    target_host: "cafe.example",
    owner_email: OWNER,
    enabled: 1,
    index_json: JSON.stringify({ pages: [] }),
    indexed_at: iso(Date.now()),
    created_at: iso(Date.now()),
    updated_at: iso(Date.now())
  });
  const response = await app.fetch(
    new Request("https://seofixkit.com/agent-desk/cafe.example/ask?query=menu", {
      headers: { "cf-connecting-ip": "203.0.113.7" }
    }),
    { WAITLIST_DB: db },
    { waitUntil() {}, passThroughOnException() {} }
  );
  assert.equal(response.status, 404);
});

test("CallRail sync pauses without a paid plan", async () => {
  const db = createTestD1();
  db.insert("callrail_connections", {
    owner_email: OWNER,
    config_sealed: "{}",
    created_at: iso(Date.now())
  });
  let calls = 0;
  const results = await syncDueCallRail(
    { WAITLIST_DB: db, FIX_APPLY_ENCRYPTION_KEY: randomBytes(32).toString("base64url") },
    {
      fetcher: async () => {
        calls += 1;
        return Response.json({});
      }
    }
  );
  assert.equal(calls, 0);
  assert.deepEqual(results, [{ ok: false, skipped: "plan" }]);
  assert.equal(db.rows("SELECT last_error FROM callrail_connections")[0].last_error, CALLRAIL_PLAN_ERROR);
});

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

test("a data export includes teammate, push and agent desk rows", async () => {
  const db = createTestD1();
  db.insert("push_subscriptions", {
    id: "p1",
    user_email: OWNER,
    endpoint: "https://push.example/1",
    p256dh: "k",
    auth: "a",
    created_at: iso(Date.now()),
    updated_at: iso(Date.now())
  });
  db.insert("agent_desks", {
    target_host: "cafe.example",
    owner_email: OWNER,
    enabled: 1,
    created_at: iso(Date.now()),
    updated_at: iso(Date.now())
  });
  db.insert("agent_desk_questions", {
    target_host: "cafe.example",
    channel: "ask",
    agent: "Claude",
    question: "Is there parking?",
    created_at: iso(Date.now())
  });
  const data = await exportAccountData({ WAITLIST_DB: db }, OWNER);
  assert.equal(data.tables.push_subscriptions.length, 1);
  assert.equal(data.tables.push_subscriptions[0].auth, "[withheld]");
  assert.equal(data.tables.agent_desk_questions[0].question, "Is there parking?");
});
