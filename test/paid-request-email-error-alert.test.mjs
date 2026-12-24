import assert from "node:assert/strict";
import test from "node:test";
import { sendUrgentOpsAlerts } from "../worker/routes/admin.js";
import { createTestD1 } from "./support/d1.mjs";

const DAY = 86_400_000;
const iso = (ms) => new Date(ms).toISOString();

async function alertLines(rows) {
  const db = createTestD1();
  for (const row of rows) {
    db.insert("fix_requests", {
      report_id: `r-${row.id}`,
      owner_email: "owner@site.example",
      target_url: "https://site.example/",
      target_host: "site.example",
      status: "delivered",
      created_at: row.last_notification_at,
      updated_at: row.last_notification_at,
      is_test: 0,
      ...row
    });
  }
  const sent = [];
  const env = {
    WAITLIST_DB: db,
    SEOFIXKIT_ADMIN_EMAIL: "founder@example.com",
    SEOFIXKIT_EMAIL_FROM: "hello@example.com",
    EMAIL: { send: async (message) => sent.push(message) }
  };
  await sendUrgentOpsAlerts(env);
  return sent.map((message) => message.subject).filter((subject) => /customer email notification errors/.test(subject));
}

test("a paid request whose customer email failed this week raises the ops alert", async () => {
  const now = Date.now();
  const lines = await alertLines([
    {
      id: "recent",
      paid_at: iso(now - DAY),
      last_notification_at: iso(now - DAY),
      notification_error: "owner:send_failed"
    }
  ]);
  assert.equal(lines.length, 1);
  assert.match(lines[0], /: 1 paid request/);
});

test("an email error from months ago, an unpaid request or a test order raises no ops alert", async () => {
  const now = Date.now();
  const lines = await alertLines([
    {
      id: "launch-day",
      paid_at: iso(now - 200 * DAY),
      last_notification_at: iso(now - 200 * DAY),
      notification_error: "owner:missing_resend_config; admin:missing_recipient"
    },
    { id: "unpaid", paid_at: null, last_notification_at: iso(now - DAY), notification_error: "owner:send_failed" },
    {
      id: "test-order",
      paid_at: iso(now - DAY),
      last_notification_at: iso(now - DAY),
      notification_error: "owner:send_failed",
      is_test: 1
    }
  ]);
  assert.deepEqual(lines, []);
});
