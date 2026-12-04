import assert from "node:assert/strict";
import test from "node:test";
import { app } from "../worker/index.js";
import { createTestD1 } from "./support/d1.mjs";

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
  assert.equal((await post({ ...message, timeToSubmitMs: 300 })).status, 200);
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
