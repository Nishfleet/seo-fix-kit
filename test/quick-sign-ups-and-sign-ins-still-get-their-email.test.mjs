import assert from "node:assert/strict";
import test from "node:test";
import worker from "../worker/index.js";
import { createTestD1 } from "./support/d1.mjs";

function world() {
  const sent = [];
  const env = {
    WAITLIST_DB: createTestD1(),
    SEOFIXKIT_APP_HOSTS: "seofixkit.test",
    SEOFIXKIT_EMAIL_FROM: "SEO Fix Kit <support@seofixkit.com>",
    EMAIL: { send: async (message) => (sent.push(message), { messageId: `m-${sent.length}` }) }
  };
  const post = async (path, body) => {
    const response = await worker.fetch(
      new Request(`https://seofixkit.test${path}`, {
        method: "POST",
        headers: { "cf-connecting-ip": "203.0.113.31", "content-type": "application/json" },
        body: JSON.stringify(body)
      }),
      env,
      { waitUntil() {}, passThroughOnException() {} }
    );
    return { status: response.status, json: await response.json() };
  };
  return { env, sent, post };
}

test("a sign-in asked for within a second, as autofill does, still sends the link", async () => {
  const { sent, post } = world();
  const response = await post("/api/access/request", { email: "quick@agency.example", timeToSubmitMs: 400 });
  assert.equal(response.status, 200);
  assert.equal(response.json.status, "sent");
  assert.equal(sent.length, 1, "the link is sent, not silently dropped");
  assert.deepEqual([].concat(sent[0].to), ["quick@agency.example"]);
});

test("joining within a second is stored as a lead like any other", async () => {
  const { env, post } = world();
  const response = await post("/api/waitlist", { email: "fast@agency.example", timeToSubmitMs: 300 });
  assert.equal(response.status, 200);
  const row = await env.WAITLIST_DB.prepare("SELECT email, submit_ms FROM waitlist_leads").first();
  assert.deepEqual({ ...row }, { email: "fast@agency.example", submit_ms: 300 });
});

test("the hidden-field trap still answers as if it worked and sends nothing", async () => {
  const { env, sent, post } = world();
  const link = await post("/api/access/request", { email: "bot@spam.example", company: "Acme", timeToSubmitMs: 9000 });
  assert.equal(link.json.status, "requested");
  const join = await post("/api/waitlist", { email: "bot@spam.example", company: "Acme", timeToSubmitMs: 9000 });
  assert.equal(join.json.status, "joined");
  assert.equal(sent.length, 0);
  const { count } = await env.WAITLIST_DB.prepare("SELECT COUNT(*) AS count FROM waitlist_leads").first();
  assert.equal(count, 0);
});
