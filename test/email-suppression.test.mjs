import assert from "node:assert/strict";
import test from "node:test";
import worker, { app } from "../worker/index.js";
import { sendWorkerEmail, sendWorkerEmailWithRetry } from "../worker/lib/email.js";
import { emailHealth, recipientHash } from "../worker/lib/email-guard.js";
import { createTestD1 } from "./support/d1.mjs";

const ORIGIN = "https://seofixkit.com";
const ctx = { waitUntil() {}, passThroughOnException() {} };

function world(extra = {}) {
  const db = createTestD1();
  const sent = [];
  const provider = { fail: null };
  const env = {
    WAITLIST_DB: db,
    SEOFIXKIT_EMAIL_FROM: "hello@seofixkit.com",
    EMAIL: {
      send: async (message) => {
        if (provider.fail) throw provider.fail;
        sent.push(message);
        return { messageId: `msg-${sent.length}` };
      }
    },
    ...extra
  };
  const mail = (to, tag) => sendWorkerEmail(env, { to, subject: `About ${tag}`, text: "Hello", tag });
  const event = (type, payload) =>
    new Promise((resolve) => {
      const message = { body: { type, payload }, ack: () => resolve("ack"), retry: () => resolve("retry") };
      worker.queue({ queue: "seofixkit-email-events", messages: [message] }, env);
    });
  return { db, env, sent, provider, mail, event };
}

const codeOf = async (promise) => {
  try {
    await promise;
    return "sent";
  } catch (error) {
    return error.code;
  }
};

test("a hard bounce stops marketing mail to that address, but sign-in and payment emails are still sent", async () => {
  const { sent, mail, event } = world();
  await mail("gone@acme.dev", "win-back");
  assert.equal(
    await event("cf.email.sending.message.bounced", {
      messageId: "msg-1",
      recipient: "Gone@Acme.dev",
      bounce: { type: "hard" }
    }),
    "ack"
  );

  assert.equal(await codeOf(mail("gone@acme.dev", "win-back")), "E_RECIPIENT_SUPPRESSED");
  assert.equal(await codeOf(mail("gone@acme.dev", "traffic-drop")), "E_RECIPIENT_SUPPRESSED");
  assert.equal(await codeOf(mail("gone@acme.dev", "access-link")), "sent", "a sign-in link is always attempted");
  assert.equal(await codeOf(mail("gone@acme.dev", "fix-pack-payment")), "sent", "so is a receipt");
  assert.deepEqual(
    sent.map((message) => message.headers["X-SEOFIXKIT-Tag"]),
    ["win-back", "access-link", "fix-pack-payment"]
  );
});

test("a complaint suppresses the address, a soft bounce does not", async () => {
  const { db, mail, event } = world();
  await event("cf.email.sending.message.bounced", { recipient: "busy@acme.dev", bounce: { type: "soft" } });
  await event("cf.email.sending.message.complained", { recipient: "angry@acme.dev" });
  assert.equal(await codeOf(mail("busy@acme.dev", "weekly-tasks")), "sent");
  assert.equal(await codeOf(mail("angry@acme.dev", "weekly-tasks")), "E_RECIPIENT_SUPPRESSED");
  const reasons = db.rows("SELECT reason, source FROM email_suppressions");
  assert.deepEqual(reasons, [{ reason: "complaint", source: "cloudflare_event" }]);
});

test("a message to several people drops only the suppressed one", async () => {
  const { sent, mail, event } = world();
  await event("cf.email.sending.message.complained", { recipient: "angry@acme.dev" });
  await mail(["angry@acme.dev", "fine@acme.dev"], "client-report");
  assert.deepEqual(sent.at(-1).to, ["fine@acme.dev"]);
});

test("bulk mail stops at the daily cap, and sign-in and receipts keep sending past it", async () => {
  const { sent, mail } = world({ SEOFIXKIT_BULK_EMAIL_DAILY_CAP: "2" });
  assert.equal(await codeOf(mail("a@acme.dev", "launch-announcement")), "sent");
  assert.equal(await codeOf(mail("b@acme.dev", "pro-upsell")), "sent");
  assert.equal(await codeOf(mail("c@acme.dev", "launch-announcement")), "E_BULK_QUOTA_RESERVED");
  assert.equal(await codeOf(mail("c@acme.dev", "access-link")), "sent");
  assert.equal(await codeOf(mail("c@acme.dev", "renewal-notice")), "sent");
  assert.equal(sent.length, 4);
});

test("a known daily limit keeps 40% of it for everything that isn't bulk", async () => {
  const { mail } = world({ SEOFIXKIT_EMAIL_DAILY_LIMIT: "5", SEOFIXKIT_BULK_EMAIL_DAILY_CAP: "100" });
  const results = [];
  for (const name of ["a", "b", "c", "d"]) results.push(await codeOf(mail(`${name}@acme.dev`, "launch-announcement")));
  assert.deepEqual(results, ["sent", "sent", "sent", "E_BULK_QUOTA_RESERVED"]);
});

test("once the provider says the daily limit is hit, bulk mail waits for tomorrow and sign-in is still tried", async () => {
  const { provider, sent, mail } = world();
  provider.fail = Object.assign(new Error("E_DAILY_LIMIT_EXCEEDED: daily sending limit"), {});
  assert.equal(await codeOf(mail("a@acme.dev", "weekly-tasks")), undefined);
  provider.fail = null;
  assert.equal(await codeOf(mail("b@acme.dev", "launch-announcement")), "E_BULK_QUOTA_RESERVED");
  assert.equal(await codeOf(mail("b@acme.dev", "access-link")), "sent");
  assert.equal(sent.length, 1);
});

test("a send the provider refuses as suppressed adds the address to our list", async () => {
  const { provider, mail } = world();
  provider.fail = Object.assign(new Error("Recipient is suppressed"), { code: "E_RECIPIENT_SUPPRESSED" });
  await codeOf(mail("blocked@acme.dev", "access-link"));
  provider.fail = null;
  assert.equal(await codeOf(mail("blocked@acme.dev", "weekly-tasks")), "E_RECIPIENT_SUPPRESSED");
});

test("suppressed and over-quota sends are not retried", async () => {
  const { event, env } = world({ SEOFIXKIT_BULK_EMAIL_DAILY_CAP: "0" });
  await event("cf.email.sending.message.complained", { recipient: "angry@acme.dev" });
  const waits = [];
  const wait = async (ms) => waits.push(ms);
  for (const [to, tag] of [
    ["angry@acme.dev", "weekly-tasks"],
    ["new@acme.dev", "launch-announcement"]
  ]) {
    await assert.rejects(sendWorkerEmailWithRetry(env, { to, subject: "x", text: "x", tag }, { wait }));
  }
  assert.deepEqual(waits, []);
});

test("the send log keeps hashes, never addresses, and the admin can see counts and lift a suppression", async () => {
  const { db, env, mail, event } = world({ ADMIN_EXPORT_TOKEN: "admin-token" });
  await mail("one@acme.dev", "weekly-tasks");
  await event("cf.email.sending.message.bounced", {
    messageId: "msg-1",
    recipient: "one@acme.dev",
    bounce: { type: "hard" }
  });
  const rows = db.rows("SELECT * FROM email_sends");
  assert.ok(!JSON.stringify(rows).includes("acme.dev"));
  assert.equal(rows[0].recipient_hash, await recipientHash("ONE@acme.dev "));
  assert.equal(rows[0].status, "bounced");

  const admin = (path, body) =>
    app.fetch(
      new Request(`${ORIGIN}${path}`, {
        method: body ? "POST" : "GET",
        headers: { authorization: "Bearer admin-token", "content-type": "application/json" },
        ...(body ? { body: JSON.stringify(body) } : {})
      }),
      env,
      ctx
    );
  const health = await (await admin("/admin/email-health")).json();
  assert.deepEqual(health.suppressions, { hard_bounce: 1 });
  assert.equal(health.last24h.other_bounced, 1);
  assert.equal(health.bulkRoomToday, 150);

  const lifted = await (
    await admin("/admin/email-suppressions", { email: "one@acme.dev", action: "unsuppress" })
  ).json();
  assert.equal(lifted.changed, true);
  assert.equal(await codeOf(mail("one@acme.dev", "weekly-tasks")), "sent");
  assert.equal((await admin("/admin/email-suppressions", { email: "x", action: "suppress" })).status, 400);
  assert.deepEqual((await emailHealth(env)).suppressions, {});
});

test("the launch email sends only as many as today's bulk room allows", async () => {
  const { sendLifecycleEmails } = await import("../worker/lib/lifecycle-emails.js");
  const { db, sent, env } = world({
    SEOFIXKIT_LAUNCH_EMAIL: "true",
    SEOFIXKIT_LAUNCH_DATE: "2026-01-01",
    SEOFIXKIT_BULK_EMAIL_DAILY_CAP: "3"
  });
  for (const name of ["a", "b", "c", "d", "e"]) {
    db.insert("waitlist_leads", {
      email: `${name}@acme.dev`,
      source: "locked-homepage",
      created_at: `2025-12-0${["a", "b", "c", "d", "e"].indexOf(name) + 1}T00:00:00Z`,
      updated_at: "2025-12-01T00:00:00Z"
    });
  }
  await sendLifecycleEmails(env);
  await sendLifecycleEmails(env);
  assert.deepEqual(
    sent.filter((message) => /is live/.test(message.subject)).map((message) => message.to),
    ["a@acme.dev", "b@acme.dev", "c@acme.dev"]
  );
  assert.equal(db.rows("SELECT * FROM lifecycle_emails WHERE kind = 'launch-announcement'").length, 3);
});

test("an agency sender address the provider refuses falls back to our own address with the agency's name", async () => {
  const { db, env } = world({ SEOFIXKIT_EMAIL_FROM: "SEO Fix Kit <hello@seofixkit.com>" });
  const froms = [];
  env.EMAIL = {
    send: async (message) => {
      froms.push(message.from);
      if (typeof message.from === "object" && message.from.email === "reports@agency.example")
        throw Object.assign(new Error("Sender not verified"), { code: "E_SENDER_NOT_VERIFIED" });
      return { messageId: "ok-1" };
    }
  };
  const sender = {
    from: { name: "Acme Agency", email: "reports@agency.example" },
    custom: true,
    brandName: "Acme Agency"
  };
  const wait = async () => {};
  await sendWorkerEmailWithRetry(
    env,
    { to: "client@client.example", subject: "x", text: "x", tag: "client-report", sender, owner: "agency@example.com" },
    { wait }
  );
  assert.deepEqual(froms, [
    { name: "Acme Agency", email: "reports@agency.example" },
    { name: "Acme Agency", email: "hello@seofixkit.com" }
  ]);
  assert.deepEqual(
    db.rows("SELECT status, error FROM email_sends ORDER BY id").map((row) => `${row.status}:${row.error}`),
    ["failed:E_SENDER_NOT_VERIFIED", "sent:"],
    "the refused sender stays on record"
  );
  const ownerHash = await recipientHash("agency@example.com");
  assert.ok(db.rows("SELECT owner_hash FROM email_sends").every((row) => row.owner_hash === ownerHash));
});
