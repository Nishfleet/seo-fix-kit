import assert from "node:assert/strict";
import test from "node:test";
import { app } from "../worker/index.js";
import { sendUrgentOpsAlerts } from "../worker/routes/admin.js";
import { createTestD1 } from "./support/d1.mjs";

const ADMIN = { authorization: "Bearer admin-token" };

/** @description An env whose one alert condition is an audit stuck in the queue, with email to `adminEmail` and the given extras. */
function stuckQueueEnv(extra = {}) {
  const db = createTestD1();
  db.insert("audit_jobs", {
    id: "job-stuck",
    owner_email: "owner@example.com",
    target_url: "https://example.com/",
    target_host: "example.com",
    status: "queued",
    created_at: new Date(Date.now() - 45 * 60_000).toISOString(),
    updated_at: new Date(Date.now() - 45 * 60_000).toISOString()
  });
  const sent = [];
  return {
    sent,
    env: {
      WAITLIST_DB: db,
      ADMIN_EXPORT_TOKEN: "admin-token",
      SEOFIXKIT_EMAIL_FROM: "SEO Fix Kit <support@seofixkit.com>",
      EMAIL: { send: async (message) => sent.push(message) },
      ...extra
    }
  };
}

const alertRows = (env) =>
  env.WAITLIST_DB.sqlite
    .prepare(
      "SELECT digest_key, status, error FROM ops_digest_runs WHERE digest_key LIKE 'alert:%' ORDER BY digest_key"
    )
    .all();

async function withFetch(answer, run) {
  const realFetch = globalThis.fetch;
  globalThis.fetch = async () => answer();
  try {
    return await run();
  } finally {
    globalThis.fetch = realFetch;
  }
}

test("an ops alert to our own inbox is emailed, not dropped as internal mail", async () => {
  const { env, sent } = stuckQueueEnv({
    SEOFIXKIT_ADMIN_EMAIL: "support@seofixkit.com",
    INTERNAL_EMAIL_TOKEN: "internal-token",
    INTERNAL_EMAIL_DOMAINS: "seofixkit.com"
  });
  await sendUrgentOpsAlerts(env);
  assert.equal(sent.length, 1, "the alert email went out");
  assert.equal(sent[0].to, "support@seofixkit.com");
  assert.deepEqual(
    alertRows(env).map((row) => row.status),
    ["sent"]
  );
});

test("an alert nothing carried is recorded as failed, says why, and is tried again on the next run", async () => {
  const { env, sent } = stuckQueueEnv({ ALERT_NTFY_URL: "https://ntfy.sh/sfk-test-topic" });
  await withFetch(
    () => new Response("down", { status: 500 }),
    () => sendUrgentOpsAlerts(env)
  );
  const [failed] = alertRows(env);
  assert.equal(failed.status, "error", "never recorded as sent or skipped");
  assert.match(
    failed.error,
    /Not delivered: no push target answered \(ntfy\), and the email was not sent \(no_admin_email\)/
  );
  assert.equal(sent.length, 0);

  await withFetch(
    () => new Response("ok"),
    () => sendUrgentOpsAlerts(env)
  );
  assert.equal(alertRows(env)[0].status, "sent", "the next run delivered it");
  await withFetch(
    () => new Response("ok"),
    () => sendUrgentOpsAlerts(env)
  );
  assert.equal(alertRows(env).length, 1, "a delivered alert is not sent again while the condition lasts");
});

test("the admin page's test alert says what carried it, and shows it with the other alerts", async () => {
  const { env, sent } = stuckQueueEnv({ SEOFIXKIT_ADMIN_EMAIL: "founder@example.com" });
  const call = (method, path, headers = ADMIN) =>
    app.fetch(new Request(`https://seofixkit.com${path}`, { method, headers }), env, {
      waitUntil() {},
      passThroughOnException() {}
    });
  assert.equal((await call("POST", "/admin/ops/test-alert", {})).status, 401);

  const response = await call("POST", "/admin/ops/test-alert");
  const body = await response.json();
  assert.equal(response.status, 200);
  assert.deepEqual(
    { delivered: body.delivered, emailed: body.emailed, pushed: body.pushed, pushTargets: body.pushTargets },
    { delivered: true, emailed: true, pushed: 0, pushTargets: [] }
  );
  assert.match(sent[0].subject, /Test alert sent/);

  const summary = await (await call("GET", "/admin/summary")).json();
  assert.deepEqual(summary.alertDelivery.pushTargets, []);
  assert.equal(summary.alertDelivery.emailReady, true);
  assert.equal(summary.alertDelivery.emailDomain, "example.com");
  assert.equal(summary.alertDelivery.recent[0].status, "sent");
  assert.match(summary.alertDelivery.recent[0].key, /^test:/);
});

test("a test alert nothing can carry answers 503 with the reason, and is listed as failed", async () => {
  const { env } = stuckQueueEnv();
  const response = await app.fetch(
    new Request("https://seofixkit.com/admin/ops/test-alert", { method: "POST", headers: ADMIN }),
    env,
    { waitUntil() {}, passThroughOnException() {} }
  );
  const body = await response.json();
  assert.equal(response.status, 503);
  assert.equal(body.delivered, false);
  assert.match(body.error, /Not delivered: no push target is set, and the email was not sent \(no_admin_email\)/);
  assert.equal(alertRows(env)[0].status, "error");
});
