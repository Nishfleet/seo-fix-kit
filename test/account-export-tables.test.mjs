import assert from "node:assert/strict";
import test from "node:test";
import { exportAccountData } from "../worker/lib/account-export.js";
import { createTestD1 } from "./support/d1.mjs";

const OWNER = "owner@site.example";
const iso = (ms) => new Date(ms).toISOString();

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
