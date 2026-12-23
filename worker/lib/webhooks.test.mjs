import assert from "node:assert/strict";
import test from "node:test";
import fc from "fast-check";
import { createTestD1 } from "../../test/support/d1.mjs";
import { hmacSha256Hex } from "./security.js";
import {
  WEBHOOK_RETRY_DELAYS_MINUTES,
  deliverApiWebhooks,
  retryDueWebhookDeliveries,
  webhookRetryPlan
} from "./webhooks.js";

const OWNER = "owner@example.com";
const MINUTE = 60_000;

function webhookEnv(events = ["audit.completed"]) {
  const db = createTestD1();
  db.insert("api_webhooks", {
    id: "webhook-1",
    owner_email: OWNER,
    url: "https://hooks.example.com/seo",
    events_json: JSON.stringify(events),
    status: "active",
    created_at: "2026-01-01T00:00:00.000Z",
    updated_at: "2026-01-01T00:00:00.000Z"
  });
  return {
    db,
    env: {
      WAITLIST_DB: db,
      SEOFIXKIT_API_WEBHOOK_SECRET: "test-secret",
      SEOFIXKIT_WEBHOOK_MAX_ATTEMPTS: "3",
      SEOFIXKIT_WEBHOOK_TIMEOUT_MS: "1000",
      SEOFIXKIT_WEBHOOK_EVENT_BUDGET_MS: "3000"
    }
  };
}

const deliveryOptions = (fetcher) => ({ fetcher, resolvesToPrivateAddress: async () => false, sleep: async () => {} });
const event = (db) => db.rows("SELECT * FROM api_webhook_events")[0];

test("deliverApiWebhooks refuses a host whose DNS resolves privately and records the failure without delivering", async () => {
  const { db, env } = webhookEnv();
  let deliveries = 0;
  await deliverApiWebhooks(
    env,
    OWNER,
    "audit.completed",
    {},
    {
      fetcher: async () => {
        deliveries += 1;
        return new Response(null, { status: 204 });
      },
      resolvesToPrivateAddress: async () => true,
      sleep: async () => {}
    }
  );
  assert.equal(deliveries, 0);
  assert.equal(event(db).status, "failed", "a private host is never retried");
  const [webhook] = db.rows("SELECT * FROM api_webhooks");
  assert.equal(webhook.last_delivery_status, "failed");
  assert.match(webhook.last_error, /private or internal/);
});

test("deliverApiWebhooks signs each delivery with a verifiable t=,v1= HMAC header", async () => {
  const { db, env } = webhookEnv();
  const requests = [];
  await deliverApiWebhooks(
    env,
    OWNER,
    "audit.completed",
    { audit: { audit_id: "audit-1" } },
    deliveryOptions(async (_url, options = {}) => {
      requests.push(options);
      return new Response(null, { status: 204 });
    })
  );
  assert.equal(requests.length, 1);
  assert.equal(requests[0].headers["x-seofixkit-event"], "audit.completed");
  const match = /^t=(\d+),v1=([a-f0-9]{64})$/.exec(requests[0].headers["x-seofixkit-signature"]);
  assert.ok(match);
  const secret = `whsec_${(await hmacSha256Hex("test-secret", "webhook-1")).slice(0, 32)}`;
  assert.equal(match[2], await hmacSha256Hex(secret, `${match[1]}.${requests[0].body}`));
  assert.equal(event(db).status, "delivered");
  assert.equal(event(db).attempts, 1);
});

test("property: the webhook retry schedule only grows and always ends in failed", () => {
  fc.assert(
    fc.property(fc.integer({ min: 0, max: 2_000_000_000_000 }), (nowMs) => {
      let previous = nowMs;
      let attempts = 1;
      for (; attempts <= 50; attempts += 1) {
        const plan = webhookRetryPlan(attempts, nowMs);
        if (plan.status === "failed") break;
        assert.equal(plan.status, "retrying");
        const next = Date.parse(plan.nextAttemptAt);
        assert.ok(next > previous, "each retry waits longer than the one before");
        previous = next;
      }
      assert.equal(attempts, WEBHOOK_RETRY_DELAYS_MINUTES.length + 1);
      assert.equal(webhookRetryPlan(attempts + 3, nowMs).nextAttemptAt, null);
    })
  );
});

test("a 503 from the receiver is retried by the cron with backoff until it is delivered", async () => {
  const { db, env } = webhookEnv();
  let up = false;
  const fetcher = async () => new Response(null, { status: up ? 204 : 503 });
  await deliverApiWebhooks(env, OWNER, "audit.completed", { audit: { audit_id: "a-1" } }, deliveryOptions(fetcher));
  let row = event(db);
  assert.equal(row.status, "retrying");
  assert.equal(row.attempts, 1);
  const firstRetryAt = Date.parse(row.next_attempt_at);
  assert.deepEqual(await retryDueWebhookDeliveries(env, deliveryOptions(fetcher)), [], "not due yet");
  await retryDueWebhookDeliveries(env, { ...deliveryOptions(fetcher), nowMs: firstRetryAt + 1000 });
  row = event(db);
  assert.equal(row.status, "retrying");
  assert.equal(row.attempts, 2);
  assert.ok(Date.parse(row.next_attempt_at) - firstRetryAt >= 4 * MINUTE, "the second wait is longer");
  up = true;
  await retryDueWebhookDeliveries(env, { ...deliveryOptions(fetcher), nowMs: Date.parse(row.next_attempt_at) + 1 });
  row = event(db);
  assert.equal(row.status, "delivered");
  assert.equal(row.attempts, 3);
  assert.equal(row.next_attempt_at, null);
});

test("a delivery that never succeeds ends as failed after the last retry", async () => {
  const { db, env } = webhookEnv();
  const fetcher = async () => new Response(null, { status: 500 });
  await deliverApiWebhooks(env, OWNER, "audit.completed", {}, deliveryOptions(fetcher));
  for (let tick = 0; tick < 10 && event(db).status === "retrying"; tick += 1) {
    await retryDueWebhookDeliveries(env, { ...deliveryOptions(fetcher), nowMs: Date.parse(event(db).next_attempt_at) });
  }
  assert.equal(event(db).status, "failed");
  assert.equal(event(db).attempts, WEBHOOK_RETRY_DELAYS_MINUTES.length + 1);
});

test("a 404 is not retried, and a pending row left by a killed isolate is swept into a retry", async () => {
  const { db, env } = webhookEnv();
  await deliverApiWebhooks(
    env,
    OWNER,
    "audit.completed",
    {},
    deliveryOptions(async () => new Response(null, { status: 404 }))
  );
  assert.equal(event(db).status, "failed");

  db.sqlite.exec("DELETE FROM api_webhook_events");
  const createdAt = new Date(Date.now() - 20 * MINUTE).toISOString();
  db.insert("api_webhook_events", {
    id: "evt-stuck",
    webhook_id: "webhook-1",
    owner_email: OWNER,
    event_type: "audit.completed",
    status: "pending",
    payload_json: JSON.stringify({ id: "evt-stuck", event: "audit.completed", created_at: createdAt, data: {} }),
    created_at: createdAt,
    next_attempt_at: createdAt
  });
  const sent = [];
  await retryDueWebhookDeliveries(
    env,
    deliveryOptions(async (_url, init) => {
      sent.push(JSON.parse(init.body));
      return new Response(null, { status: 204 });
    })
  );
  assert.equal(event(db).status, "delivered");
  assert.equal(sent[0].id, "evt-stuck", "the receiver gets the same event id, so it can dedupe");
});

test("a hung push service does not hold up the webhook delivery", async () => {
  const { db, env } = webhookEnv(["page.critical_change"]);
  let releasePush;
  const pushGate = new Promise((resolve) => (releasePush = resolve));
  const realPrepare = db.prepare.bind(db);
  env.WAITLIST_DB = {
    batch: (statements) => db.batch(statements),
    prepare: (sql) => {
      const statement = realPrepare(sql);
      if (!/team_members/.test(sql)) return statement;
      return { bind: () => ({ all: async () => (await pushGate, { results: [] }) }) };
    }
  };
  env.VAPID_PUBLIC_KEY = "public";
  env.VAPID_PRIVATE_KEY = "private";
  let delivered = false;
  const running = deliverApiWebhooks(
    env,
    OWNER,
    "page.critical_change",
    { url: "https://example.com/" },
    deliveryOptions(async () => {
      delivered = true;
      return new Response(null, { status: 204 });
    })
  );
  for (let spin = 0; spin < 50 && !delivered; spin += 1) await new Promise((resolve) => setTimeout(resolve, 5));
  assert.equal(delivered, true);
  releasePush();
  await running;
  assert.equal(event(db).status, "delivered");
});

function manyWebhooksEnv(count) {
  const { db, env } = webhookEnv();
  db.sqlite.exec("DELETE FROM api_webhooks");
  for (let index = 0; index < count; index += 1)
    db.insert("api_webhooks", {
      id: `webhook-${index}`,
      owner_email: OWNER,
      url: `https://hooks${index}.example.com/seo`,
      events_json: JSON.stringify(["audit.completed"]),
      status: "active",
      created_at: "2026-01-01T00:00:00.000Z",
      updated_at: "2026-01-01T00:00:00.000Z"
    });
  env.SEOFIXKIT_WEBHOOK_MAX_ATTEMPTS = "1";
  env.SEOFIXKIT_WEBHOOK_EVENT_BUDGET_MS = "1000";
  return { db, env };
}

const hangingFetcher = (_url, init = {}) =>
  new Promise((_resolve, reject) =>
    init.signal?.addEventListener("abort", () => reject(Object.assign(new Error("aborted"), { name: "AbortError" })))
  );

test("many slow receivers are tried side by side, so one owner's event doesn't hold the caller for minutes", async () => {
  const { db, env } = manyWebhooksEnv(20);
  const started = Date.now();
  await deliverApiWebhooks(
    env,
    OWNER,
    "audit.completed",
    { audit: { audit_id: "a-1" } },
    {
      ...deliveryOptions(hangingFetcher),
      skipPush: true
    }
  );
  const took = Date.now() - started;
  assert.ok(took < 8000, `delivery held the caller for ${took}ms`);
  const rows = db.rows("SELECT * FROM api_webhook_events");
  assert.equal(rows.length, 20);
  assert.ok(rows.every((row) => row.status === "retrying" && row.attempts === 1));
});

test("receivers not reached within the time budget are queued for the retry cron with the same event", async () => {
  const { db, env } = manyWebhooksEnv(30);
  const started = Date.now();
  await deliverApiWebhooks(
    env,
    OWNER,
    "audit.completed",
    { audit: { audit_id: "a-2" } },
    {
      ...deliveryOptions(hangingFetcher),
      skipPush: true,
      fanOutBudgetMs: 1500
    }
  );
  assert.ok(Date.now() - started < 4000, "the caller is released once the budget is spent");
  let rows = db.rows("SELECT * FROM api_webhook_events");
  assert.equal(rows.length, 30, "every receiver gets an event row");
  assert.ok(rows.every((row) => row.status === "retrying"));
  const untried = rows.filter((row) => row.attempts === 0);
  assert.ok(untried.length > 0, "some receivers were left for the cron");
  const sent = new Map();
  for (let tick = 0; tick < 3; tick += 1)
    await retryDueWebhookDeliveries(env, {
      ...deliveryOptions(async (url, init) => {
        sent.set(new URL(url).hostname, JSON.parse(init.body).id);
        return new Response(null, { status: 204 });
      }),
      nowMs: Date.now() + 2 * MINUTE
    });
  rows = db.rows("SELECT * FROM api_webhook_events");
  assert.ok(rows.every((row) => row.status === "delivered"));
  for (const row of untried) {
    const webhook = db.rows("SELECT url FROM api_webhooks WHERE id = ?", row.webhook_id)[0];
    assert.equal(sent.get(new URL(webhook.url).hostname), row.id, "the retry sends the event id first stored");
  }
});
