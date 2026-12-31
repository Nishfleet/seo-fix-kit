import assert from "node:assert/strict";
import test from "node:test";
import { app } from "../worker/index.js";
import { createTestD1 } from "./support/d1.mjs";
import { call, ORIGIN, OWNER, signedInWorld } from "./support/oauth-connect.mjs";

function world() {
  const sent = [];
  const env = {
    WAITLIST_DB: createTestD1(),
    EMAIL: { send: async (message) => sent.push(message) },
    SEOFIXKIT_EMAIL_FROM: "SEO Fix Kit <hello@seofixkit.com>"
  };
  const ctx = { waitUntil() {}, passThroughOnException() {} };
  const post = (body, ip = "203.0.113.9") =>
    app.fetch(
      new Request("https://seofixkit.com/api/support/messages", {
        method: "POST",
        headers: { "content-type": "application/json", "cf-connecting-ip": ip, origin: "https://seofixkit.com" },
        body: JSON.stringify(body)
      }),
      env,
      ctx
    );
  return { env, sent, post };
}

const message = {
  email: "visitor@example.com",
  message: "Do you check Shopify stores?",
  pagePath: "/pricing",
  timeToSubmitMs: 9000
};

test("a chat message is stored and emailed to support with the visitor as reply-to", async () => {
  const { env, sent, post } = world();
  const response = await post(message);
  assert.equal(response.status, 200);
  const row = await env.WAITLIST_DB.prepare("SELECT email, message, page_path FROM support_messages").first();
  assert.deepEqual(row, {
    email: "visitor@example.com",
    message: "Do you check Shopify stores?",
    page_path: "/pricing"
  });
  assert.equal(sent.length, 1);
  assert.equal(sent[0].to, "support@seofixkit.com");
  assert.equal(sent[0].replyTo, "visitor@example.com");
  assert.match(sent[0].text, /Page: \/pricing/);
});

test("bots and floods are turned away without sending email", async () => {
  const { env, sent, post } = world();
  assert.equal((await post({ ...message, company: "Acme" })).status, 200);
  const quick = await post({ ...message, timeToSubmitMs: 300 });
  assert.equal(quick.status, 400, "a quick send is asked to try again, never told it was sent");
  assert.equal((await quick.json()).code, "too_quick");
  assert.equal((await post({ ...message, email: "nope" })).status, 400);
  assert.equal(sent.length, 0);
  for (let index = 0; index < 5; index += 1) assert.equal((await post(message, "198.51.100.4")).status, 200);
  assert.equal((await post(message, "198.51.100.4")).status, 429);
  const { count } = await env.WAITLIST_DB.prepare("SELECT COUNT(*) AS count FROM support_messages").first();
  assert.equal(count, 5);
});

test("instant answers are public and cacheable", async () => {
  const { env } = world();
  const response = await app.fetch(new Request("https://seofixkit.com/api/support/answers"), env, {});
  assert.equal(response.status, 200);
  assert.match(response.headers.get("cache-control"), /public/);
  const { answers } = await response.json();
  assert.ok(
    answers.every((entry) => entry.question && entry.answer && entry.link.startsWith("/") && entry.keywords.length)
  );
});

test("a chat message keeps its line breaks in the stored message and the support email", async () => {
  const { env, sent, post } = world();
  const typed = "Hi,\r\n\r\n\r\nMy report shows:\n  - no title\n\tand a slow page\u0007.";
  assert.equal((await post({ ...message, message: typed })).status, 200);
  const row = await env.WAITLIST_DB.prepare("SELECT message FROM support_messages").first();
  assert.equal(row.message, "Hi,\n\nMy report shows:\n- no title\nand a slow page .");
  assert.equal(sent.length, 1);
  assert.match(sent[0].text, /^Hi,\n\nMy report shows:\n- no title\n/);
  assert.match(sent[0].html, /Hi,<br \/><br \/>My report shows:<br \/>- no title<br \/>and a slow page/);
  assert.equal(sent[0].subject, "Chat: Hi, My report shows: - no title and a slow page .");
  assert.doesNotMatch(sent[0].subject, /\n/);
});

test("a chat message that leaves out how long the form took is asked to send again, not silently dropped", async () => {
  const { env, sent, post } = world();
  const { timeToSubmitMs, ...withoutTiming } = message;
  assert.equal(timeToSubmitMs, 9000);
  for (const body of [withoutTiming, { ...message, timeToSubmitMs: 0 }, { ...message, timeToSubmitMs: -5 }]) {
    const response = await post(body);
    assert.equal(response.status, 400);
    assert.deepEqual(await response.json(), {
      error: "That was quick. Check your message, then press Send again.",
      code: "too_quick"
    });
  }
  const { count } = await env.WAITLIST_DB.prepare("SELECT COUNT(*) AS count FROM support_messages").first();
  assert.equal(count, 0);
  assert.equal(sent.length, 0);
});
test("past the daily support email cap a chat message is still saved, support gets no email and one flood alert", async () => {
  const { env, sent, post } = world();
  const day = new Date().toISOString().slice(0, 10);
  await env.WAITLIST_DB.prepare("INSERT INTO audit_usage (bucket, count, window_start, updated_at) VALUES (?, ?, ?, ?)")
    .bind(`support:all-day:${day}`, 200, day, new Date().toISOString())
    .run();
  for (const ip of ["198.51.100.21", "198.51.100.22", "198.51.100.23"]) {
    assert.equal((await post(message, ip)).status, 200);
  }
  const { count } = await env.WAITLIST_DB.prepare("SELECT COUNT(*) AS count FROM support_messages").first();
  assert.equal(count, 3);
  assert.equal(sent.filter((mail) => mail.subject.startsWith("Chat:")).length, 0);
  const alerts = sent.filter((mail) => /Support chat flood/.test(mail.subject));
  assert.equal(alerts.length, 1);
  assert.equal(alerts[0].to, "support@seofixkit.com");
  assert.match(alerts[0].subject, /more than 200 messages/);
});

test("the sender is told which address the reply goes to, and support sees a free sender as Free", async () => {
  const { sent, post } = world();
  const response = await post(message);
  assert.equal((await response.json()).replyTo, "visitor@example.com");
  assert.match(sent[0].text, /Plan: Free/);
  assert.match(sent[0].subject, /^Chat: /);
});

test("a message from a paying customer is marked with their plan so support answers it the same business day", async () => {
  const { db, env, session } = signedInWorld();
  const sent = [];
  env.EMAIL = { send: async (mail) => sent.push(mail) };
  env.SEOFIXKIT_EMAIL_FROM = "SEO Fix Kit <hello@seofixkit.com>";
  const now = new Date().toISOString();
  db.insert("offer_entitlements", {
    id: "ent-1",
    owner_email: OWNER,
    offer_key: "proof_monitoring",
    status: "active",
    created_at: now,
    updated_at: now
  });
  const response = await call(env, "/api/support/messages", {
    method: "POST",
    cookie: session,
    headers: { origin: ORIGIN },
    body: { message: "My weekly check didn't run.", pagePath: "/app", timeToSubmitMs: 9000 }
  });
  assert.equal(response.status, 200);
  assert.equal((await response.json()).replyTo, OWNER);
  assert.match(sent[0].subject, /^\[Pro\] Chat: /);
  assert.match(sent[0].text, /Plan: Pro/);
});

test("a refused chat message names the field that was wrong", async () => {
  const { post } = world();
  assert.equal((await (await post({ ...message, email: "a@b" })).json()).field, "email");
  assert.equal((await (await post({ ...message, message: " " })).json()).field, "message");
});
