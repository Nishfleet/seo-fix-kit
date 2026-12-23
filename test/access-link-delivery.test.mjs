import assert from "node:assert/strict";
import test from "node:test";
import worker from "../worker/index.js";
import { serviceStatus } from "../worker/routes/status.js";
import { createTestD1 } from "./support/d1.mjs";

const ORIGIN = "https://seofixkit.test";
const FRIENDLY = "We couldn't send the email. Try again in a minute, or sign in with Google.";
const PROVIDER_ERROR = "smtp 550: relay mailbox quota exceeded for tenant 42";

function makeEnv({ failures = Infinity } = {}) {
  const db = createTestD1();
  const attempts = [];
  const env = {
    WAITLIST_DB: db,
    SEOFIXKIT_APP_HOSTS: "seofixkit.test",
    SEOFIXKIT_EMAIL_FROM: "SEO Fix Kit <support@seofixkit.com>",
    EMAIL: {
      async send(message) {
        attempts.push(message);
        if (attempts.length <= failures) throw new Error(PROVIDER_ERROR);
        return { messageId: `message-${attempts.length}` };
      }
    }
  };
  return { env, db, attempts };
}

const fakeCtx = () => ({ waitUntil() {}, passThroughOnException() {} });

async function post(env, path, body, { ip = "203.0.113.20", contentType = "application/json" } = {}) {
  const response = await worker.fetch(
    new Request(`${ORIGIN}${path}`, {
      method: "POST",
      headers: { "cf-connecting-ip": ip, "user-agent": "access-link-delivery-test", "content-type": contentType },
      body: JSON.stringify(body)
    }),
    env,
    fakeCtx()
  );
  const text = await response.text();
  return { status: response.status, text, json: text ? JSON.parse(text) : null };
}

async function withCapturedErrors(run) {
  const original = console.error;
  const logged = [];
  console.error = (...args) => logged.push(args.map(String).join(" "));
  try {
    return { result: await run(), logged };
  } finally {
    console.error = original;
  }
}

const requestLink = (env, email = "owner@example.com") => post(env, "/api/access/request", { email });

const events = (db, step) => db.rows("SELECT owner_email FROM access_events WHERE step = ?", step);

const quotaCounts = (db) =>
  Object.fromEntries(
    db
      .rows("SELECT bucket, count FROM audit_usage WHERE bucket LIKE 'access:%'")
      .map((row) => [row.bucket.split(":")[1], Number(row.count)])
  );

test("a sign-in email that fails once is retried and still delivered", async () => {
  const { env, db, attempts } = makeEnv({ failures: 1 });
  const response = await requestLink(env);
  assert.equal(response.status, 200, response.text);
  assert.equal(response.json.status, "sent");
  assert.equal(attempts.length, 2);
  assert.equal(events(db, "access_link_sent").length, 1);
  assert.equal(events(db, "access_link_failed").length, 0);
});

test("a sign-in email that keeps failing shows fixed copy without the provider's error", async () => {
  const { env, attempts } = makeEnv();
  const { result: response } = await withCapturedErrors(() => requestLink(env));
  assert.equal(response.status, 503);
  assert.equal(response.json.error, FRIENDLY);
  assert.equal(response.json.code, "EMAIL_SEND_FAILED");
  assert.doesNotMatch(response.text, /smtp|quota exceeded|tenant/i);
  assert.equal(attempts.length, 3, "the first send and two retries");
});

test("a sign-in email that keeps failing is logged and recorded as access_link_failed", async () => {
  const { env, db } = makeEnv();
  const { logged } = await withCapturedErrors(() => requestLink(env));
  assert.ok(
    logged.some((line) => line.includes("access-link") && line.includes(PROVIDER_ERROR)),
    `expected a tagged error log, got ${JSON.stringify(logged)}`
  );
  assert.deepEqual(events(db, "access_link_failed"), [{ owner_email: "owner@example.com" }]);
  assert.equal(events(db, "access_link_sent").length, 0);
  assert.equal(db.rows("SELECT token_hash FROM access_tokens").length, 0, "the unsendable link is removed");
});

test("a sign-in email that keeps failing gives back its rate-limit slots", async () => {
  const { env, db } = makeEnv();
  await withCapturedErrors(() => requestLink(env));
  assert.deepEqual(quotaCounts(db), { ip: 0, email: 0 });
});

test("the status page shows sign-in emails as not working when recent sends failed and none succeeded", async () => {
  const { env, db } = makeEnv();
  const recent = new Date(Date.now() - 10 * 60_000).toISOString();
  db.insert("access_events", {
    step: "access_link_failed",
    funnel_key: "",
    owner_email: "a@example.com",
    created_at: recent
  });
  const status = await serviceStatus(env);
  const signIn = status.components.find((component) => component.key === "sign-in");
  assert.equal(signIn.status, "down");
  assert.match(signIn.detail, /failed to send in the last hour/);
  assert.equal(status.status, "degraded");
});

test("the status page keeps sign-in emails working when a recent send succeeded", async () => {
  const { env, db } = makeEnv();
  const recent = new Date(Date.now() - 10 * 60_000).toISOString();
  db.insert("access_events", {
    step: "access_link_failed",
    funnel_key: "",
    owner_email: "a@example.com",
    created_at: recent
  });
  db.insert("access_events", {
    step: "access_link_sent",
    funnel_key: "",
    owner_email: "b@example.com",
    created_at: recent
  });
  const signIn = (await serviceStatus(env)).components.find((component) => component.key === "sign-in");
  assert.equal(signIn.status, "operational");
});

test("the status page ignores sign-in email failures older than an hour", async () => {
  const { env, db } = makeEnv();
  const old = new Date(Date.now() - 2 * 60 * 60_000).toISOString();
  db.insert("access_events", {
    step: "access_link_failed",
    funnel_key: "",
    owner_email: "a@example.com",
    created_at: old
  });
  const signIn = (await serviceStatus(env)).components.find((component) => component.key === "sign-in");
  assert.equal(signIn.status, "operational");
});

test("the funnel beacon records the page steps the browser sends", async () => {
  const { env, db } = makeEnv();
  for (const step of ["beta_view", "beta_input"]) {
    const response = await post(env, "/api/access/track", { step, funnelKey: "page1" }, { contentType: "text/plain" });
    assert.equal(response.status, 204, step);
  }
  assert.deepEqual(
    db.rows("SELECT step FROM access_events ORDER BY id").map((row) => row.step),
    ["beta_view", "beta_input"]
  );
});

test("the funnel beacon refuses server-only steps and stores nothing", async () => {
  const { env, db } = makeEnv();
  for (const step of [
    "beta_submit",
    "access_requested",
    "access_link_sent",
    "access_link_failed",
    "access_link_verified",
    "session_created",
    "audit_started",
    "made_up"
  ]) {
    const response = await post(
      env,
      "/api/access/track",
      { step, funnelKey: "server1", email: "someone@example.com" },
      { contentType: "text/plain" }
    );
    assert.equal(response.status, 400, step);
  }
  assert.equal(db.rows("SELECT id FROM access_events").length, 0);
});
