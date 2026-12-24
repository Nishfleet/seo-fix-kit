import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import test from "node:test";
import { app } from "../worker/index.js";
import { createTestD1 } from "./support/d1.mjs";

const OWNER = "agency@example.com";
const OTHER = "someone@example.com";
const sha256 = (value) => createHash("sha256").update(String(value)).digest("hex");

function world() {
  const db = createTestD1();
  const now = new Date().toISOString();
  const keyFor = (owner) => {
    const secret = `sfk_live_${randomBytes(24).toString("hex")}`;
    db.insert("api_tokens", {
      id: crypto.randomUUID(),
      owner_email: owner,
      token_hash: sha256(secret),
      token_prefix: secret.slice(0, 12),
      label: owner,
      scopes_json: "[]",
      status: "active",
      created_at: now,
      updated_at: now
    });
    return secret;
  };
  const webhook = (url, owner = OWNER) => {
    const id = crypto.randomUUID();
    db.insert("api_webhooks", {
      id,
      owner_email: owner,
      url,
      events_json: JSON.stringify(["audit.completed"]),
      status: "active",
      created_at: now,
      updated_at: now
    });
    return id;
  };
  return {
    db,
    env: { WAITLIST_DB: db, SEOFIXKIT_API_WEBHOOK_SECRET: "test-secret" },
    key: keyFor(OWNER),
    otherKey: keyFor(OTHER),
    webhook
  };
}

const sent = [];
let answer = 200;
const realFetch = globalThis.fetch;
test.beforeEach(() => {
  sent.length = 0;
  answer = 200;
  globalThis.fetch = async (input, init = {}) => {
    const url = String(input instanceof Request ? input.url : input);
    if (url.startsWith("https://cloudflare-dns.com/"))
      return Response.json({
        Status: 0,
        Answer: url.includes("type=A&") || url.endsWith("type=A") ? [{ type: 1, data: "93.184.216.34" }] : []
      });
    sent.push({ url, headers: new Headers(init.headers), body: String(init.body || "") });
    return new Response(null, { status: answer });
  };
});
test.afterEach(() => {
  globalThis.fetch = realFetch;
});

async function call(w, path, { method = "GET", bearer = w.key } = {}) {
  const response = await app.fetch(
    new Request(`https://seofixkit.com${path}`, {
      method,
      headers: { authorization: `Bearer ${bearer}`, "cf-connecting-ip": "203.0.113.9" }
    }),
    w.env,
    { waitUntil() {}, passThroughOnException() {} }
  );
  return { status: response.status, headers: response.headers, body: await response.json() };
}

test("a test event is signed, logged as a delivery and listed newest first", async () => {
  const w = world();
  const id = w.webhook("https://hooks.example.com/seo");
  const result = await call(w, `/v1/webhooks/${id}/test`, { method: "POST" });
  assert.equal(result.status, 200, JSON.stringify(result.body));
  assert.equal(result.body.ok, true);
  assert.equal(result.body.delivery.status, "delivered");
  assert.equal(sent.length, 1);
  const body = JSON.parse(sent[0].body);
  assert.equal(body.event, "webhook.test");
  assert.equal(body.id, result.body.delivery.event_id);
  assert.equal(sent[0].headers.get("x-seofixkit-event"), "webhook.test");
  const [, timestamp, signature] = /^t=(\d+),v1=([0-9a-f]+)$/.exec(sent[0].headers.get("x-seofixkit-signature")) || [];
  assert.ok(timestamp && signature, "signed like every other event");

  answer = 500;
  const failed = await call(w, `/v1/webhooks/${id}/test`, { method: "POST" });
  assert.equal(failed.body.ok, false);
  assert.equal(failed.body.delivery.http_status, 500);

  const list = await call(w, `/v1/webhooks/${id}/deliveries`);
  assert.equal(list.status, 200);
  assert.equal(list.body.deliveries.length, 2);
  assert.equal(list.body.has_more, false);
  const statuses = list.body.deliveries.map((row) => row.status).sort();
  assert.deepEqual(statuses, ["delivered", "failed"], "a failed manual send isn't left retrying");
  const onlyFailed = await call(w, `/v1/webhooks/${id}/deliveries?status=failed`);
  assert.equal(onlyFailed.body.deliveries.length, 1);
  assert.equal(onlyFailed.body.deliveries[0].http_status, 500);
  assert.equal((await call(w, `/v1/webhooks/${id}/deliveries?status=lost`)).status, 400);
});

test("a redelivery sends the same body with the same event id, and pages work", async () => {
  const w = world();
  const id = w.webhook("https://hooks.example.com/seo");
  const payload = {
    id: crypto.randomUUID(),
    event: "audit.completed",
    created_at: "2026-12-01T00:00:00.000Z",
    data: { audit: { audit_id: "a1" } }
  };
  for (let index = 0; index < 3; index += 1)
    w.db.insert("api_webhook_events", {
      id: crypto.randomUUID(),
      webhook_id: id,
      owner_email: OWNER,
      event_type: "audit.completed",
      status: "failed",
      http_status: 503,
      error: "HTTP 503",
      payload_json: JSON.stringify(payload),
      created_at: `2026-12-0${index + 1}T00:00:00.000Z`,
      attempts: 5
    });
  const first = await call(w, `/v1/webhooks/${id}/deliveries?limit=2`);
  assert.equal(first.body.deliveries.length, 2);
  assert.equal(first.body.has_more, true);
  assert.equal(first.body.deliveries[0].created_at, "2026-12-03T00:00:00.000Z");
  const second = await call(
    w,
    `/v1/webhooks/${id}/deliveries?limit=2&before=${encodeURIComponent(first.body.next_before)}`
  );
  assert.equal(second.body.deliveries.length, 1);
  assert.equal(second.body.has_more, false);

  const target = second.body.deliveries[0];
  assert.equal(target.event_id, payload.id);
  const again = await call(w, `/v1/webhooks/${id}/deliveries/${target.id}/redeliver`, { method: "POST" });
  assert.equal(again.status, 200, JSON.stringify(again.body));
  assert.equal(again.body.delivery.status, "delivered");
  assert.equal(again.body.delivery.event_id, payload.id);
  assert.equal(sent.length, 1);
  assert.deepEqual(JSON.parse(sent[0].body), payload);
  assert.equal((await call(w, `/v1/webhooks/${id}/deliveries`)).body.deliveries.length, 4);
});

test("another account's webhook or delivery is not found, and manual sends are limited per hour", async () => {
  const w = world();
  const mine = w.webhook("https://hooks.example.com/seo");
  const theirs = w.webhook("https://hooks.example.com/theirs", OTHER);
  assert.equal((await call(w, `/v1/webhooks/${theirs}/deliveries`)).status, 404);
  assert.equal((await call(w, `/v1/webhooks/${theirs}/test`, { method: "POST" })).status, 404);
  const theirDelivery = crypto.randomUUID();
  w.db.insert("api_webhook_events", {
    id: theirDelivery,
    webhook_id: theirs,
    owner_email: OTHER,
    event_type: "audit.completed",
    status: "delivered",
    payload_json: JSON.stringify({ id: "e", event: "audit.completed", data: {} }),
    created_at: new Date().toISOString()
  });
  assert.equal(
    (await call(w, `/v1/webhooks/${mine}/deliveries/${theirDelivery}/redeliver`, { method: "POST" })).status,
    404,
    "a delivery from another webhook can't be sent to mine"
  );
  assert.equal(sent.length, 0);
  for (let index = 0; index < 20; index += 1)
    assert.equal((await call(w, `/v1/webhooks/${mine}/test`, { method: "POST" })).status, 200);
  const limited = await call(w, `/v1/webhooks/${mine}/test`, { method: "POST" });
  assert.equal(limited.status, 429);
  assert.equal(limited.body.code, "WEBHOOK_MANUAL_SEND_LIMIT");
  assert.ok(Number(limited.headers.get("retry-after")) > 0);
});

test("a chat webhook's test is the connected message, not a signed event", async () => {
  const w = world();
  const id = w.webhook("https://hooks.slack.com/services/T000/B000/XXXX");
  const result = await call(w, `/v1/webhooks/${id}/test`, { method: "POST" });
  assert.equal(result.status, 200, JSON.stringify(result.body));
  assert.equal(sent.length, 1);
  assert.equal(sent[0].headers.get("x-seofixkit-signature"), null);
  assert.match(sent[0].body, /connected/i);
});

test("the account page's session routes list and test the owner's webhook", async () => {
  const w = world();
  const id = w.webhook("https://hooks.example.com/seo");
  const session = randomBytes(32).toString("hex");
  const now = new Date().toISOString();
  w.db.insert("beta_sessions", {
    token_hash: sha256(session),
    owner_email: OWNER,
    created_at: now,
    expires_at: new Date(Date.now() + 86_400_000).toISOString(),
    last_seen_at: now,
    access_mode: "self-serve"
  });
  const viaSession = async (path, method = "GET") => {
    const response = await app.fetch(
      new Request(`https://seofixkit.com${path}`, {
        method,
        headers: { cookie: `sfk_beta_session=${session}`, origin: "https://seofixkit.com" }
      }),
      w.env,
      { waitUntil() {}, passThroughOnException() {} }
    );
    return { status: response.status, body: await response.json() };
  };
  const tested = await viaSession(`/api/developer/webhooks/${id}/test`, "POST");
  assert.equal(tested.status, 200, JSON.stringify(tested.body));
  const list = await viaSession(`/api/developer/webhooks/${id}/deliveries`);
  assert.equal(list.body.deliveries.length, 1);
  assert.equal(list.body.deliveries[0].event, "webhook.test");
});
