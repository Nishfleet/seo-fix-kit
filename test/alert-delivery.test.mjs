import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import test from "node:test";
import fc from "fast-check";
import { retryQueuedAlerts } from "../worker/lib/alert-delivery.js";
import { b64urlEncode, deliverPushToUser } from "../worker/lib/web-push.js";
import { runUptimeChecks } from "../worker/lib/uptime.js";
import { sendVisibilityAlerts } from "../worker/lib/ai-visibility-alerts.js";
import { deliverRankAlerts } from "../worker/lib/rank-alerts.js";
import { createTestD1 } from "./support/d1.mjs";

const OWNER = "owner@example.com";
const HOUR = 3_600_000;
const transient = fc.constantFrom("E_INTERNAL_SERVER_ERROR", "E_RATE_LIMIT_EXCEEDED", "E_DAILY_LIMIT_EXCEEDED", "");
const permanent = fc.constantFrom("E_RECIPIENT_SUPPRESSED", "E_VALIDATION_ERROR", "E_SENDER_NOT_VERIFIED");

function mailbox(failures, code) {
  const db = createTestD1();
  const sent = [];
  const state = { left: failures, attempts: 0 };
  const env = {
    WAITLIST_DB: db,
    SEOFIXKIT_EMAIL_FROM: "alerts@seofixkit.com",
    EMAIL: {
      send: async (message) => {
        state.attempts += 1;
        if (state.left > 0) {
          state.left -= 1;
          throw Object.assign(new Error("send failed"), code ? { code } : {});
        }
        sent.push(message);
        return { messageId: "m" };
      }
    }
  };
  return { db, env, sent, state };
}

const queued = (db) => db.prepare("SELECT COUNT(*) AS n FROM alert_outbox").first();

async function retryFor(env, hours) {
  const start = Date.now();
  for (let hour = 1; hour <= hours; hour += 1) await retryQueuedAlerts(env, { now: start + hour * HOUR });
}

const drop = { mentionDrop: true, now: 10, before: 60, overtakenBy: [], share: { now: 5 } };

const alerts = {
  "rank change": (env) =>
    deliverRankAlerts(env, OWNER, {
      drops: [{ keyword: "cafe", from: 3, to: 12 }],
      threshold: 3,
      email: { site: "example.com", reportUrl: "https://seofixkit.com/beta" }
    }),
  "AI visibility drop": (env) =>
    sendVisibilityAlerts(env, { id: "r", owner_email: OWNER, site_id: "s" }, { brand: { host: "example.com" } }, drop)
};

test("an alert whose send fails for a passing reason reaches the owner on a later run, exactly once", async () => {
  await fc.assert(
    fc.asyncProperty(
      fc.constantFrom(...Object.keys(alerts)),
      transient,
      fc.integer({ min: 1, max: 4 }),
      async (name, code, failures) => {
        const { env, db, sent } = mailbox(failures, code);
        await alerts[name](env);
        await retryFor(env, 71);
        assert.equal(sent.length, 1);
        assert.equal((await queued(db)).n, 0);
        assert.equal(sent[0].to, OWNER);
        assert.ok(!JSON.stringify(sent[0]).includes(".invalid"));
      }
    ),
    { numRuns: 24 }
  );
});

test("an alert refused for good is never tried again", async () => {
  await fc.assert(
    fc.asyncProperty(permanent, async (code) => {
      const { env, db, state } = mailbox(100, code);
      await alerts["rank change"](env);
      const first = state.attempts;
      await retryFor(env, 30);
      assert.equal(state.attempts, first);
      assert.equal((await queued(db)).n, 0);
    }),
    { numRuns: 6 }
  );
});

test("an alert that keeps failing is given up on after a bounded number of tries", async () => {
  const { env, db, sent, state } = mailbox(1000, "E_DELIVERY_FAILED");
  await alerts["rank change"](env);
  await retryFor(env, 200);
  const attempts = state.attempts;
  await retryFor(env, 400);
  assert.equal(sent.length, 0);
  assert.equal(state.attempts, attempts);
  assert.ok(attempts < 40);
  assert.equal((await queued(db)).n, 0);
});

test("a waiting alert is dropped when the owner turns emails off before the retry", async () => {
  const { env, db, sent } = mailbox(1, "");
  await alerts["rank change"](env);
  await db.prepare("UPDATE email_preferences SET audit_emails = 'off' WHERE owner_email = ?").bind(OWNER).run();
  await retryFor(env, 30);
  assert.equal(sent.length, 0);
  assert.equal((await queued(db)).n, 0);
});

test("a retried alert email does not fire the webhook a second time", async () => {
  const { env, db, sent } = mailbox(2, "");
  env.SEOFIXKIT_API_WEBHOOK_SECRET = "secret";
  db.insert("api_webhooks", {
    id: "w1",
    owner_email: OWNER,
    url: "http://not-https.example.com/hook",
    events_json: JSON.stringify(["rank.dropped"]),
    events_mode: "chosen",
    status: "active",
    created_at: "2026-01-01T00:00:00Z",
    updated_at: "2026-01-01T00:00:00Z"
  });
  await alerts["rank change"](env);
  await retryFor(env, 30);
  const events = await db.prepare("SELECT COUNT(*) AS n FROM api_webhook_events").first();
  assert.equal(sent.length, 1);
  assert.equal(events.n, 1);
});

test("a downtime email still waiting is replaced by the back-up email rather than sent after it", async () => {
  const { env, db, sent, state } = mailbox(1, "");
  db.insert("offer_entitlements", {
    id: "e",
    owner_email: OWNER,
    offer_key: "proof_monitoring",
    status: "active",
    source: "dodo_subscription",
    provider: "dodo",
    created_at: "2026-01-01T00:00:00Z",
    updated_at: "2026-01-01T00:00:00Z"
  });
  db.insert("audit_schedules", {
    id: "s1",
    owner_email: OWNER,
    target_url: "https://example.com/",
    target_host: "example.com",
    status: "active",
    uptime_status: "down",
    uptime_fail_count: 2,
    uptime_checked_at: new Date(Date.now() - HOUR).toISOString(),
    uptime_down_since: new Date().toISOString(),
    interval_days: 7,
    next_run_at: "2027-01-01T00:00:00Z",
    created_at: "2026-01-01T00:00:00Z",
    updated_at: "2026-01-01T00:00:00Z"
  });
  const realFetch = globalThis.fetch;
  let up = false;
  globalThis.fetch = async (url) =>
    String(url).includes("dns-query")
      ? Response.json({ Status: 0, Answer: [{ type: 1, data: "93.184.216.34" }] })
      : new Response("ok", { status: up ? 200 : 500 });
  try {
    await runUptimeChecks(env);
    assert.equal(state.attempts, 1);
    up = true;
    await db
      .prepare("UPDATE audit_schedules SET uptime_checked_at = ? WHERE id = 's1'")
      .bind(new Date(Date.now() - HOUR).toISOString())
      .run();
    await runUptimeChecks(env);
    await retryFor(env, 30);
  } finally {
    globalThis.fetch = realFetch;
  }
  assert.equal(sent.length, 1);
  assert.match(sent[0].subject, /back|up/i);
});

test("a push alert the push service could not take is sent once on a later run", async () => {
  const { env, db } = mailbox(0, "");
  const subtle = globalThis.crypto.subtle;
  const signing = await subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
  const device = await subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]);
  env.VAPID_PUBLIC_KEY = b64urlEncode(new Uint8Array(await subtle.exportKey("raw", signing.publicKey)));
  env.VAPID_PRIVATE_KEY = (await subtle.exportKey("jwk", signing.privateKey)).d;
  db.insert("push_subscriptions", {
    id: "p1",
    user_email: OWNER,
    endpoint: "https://fcm.googleapis.com/fcm/send/abc",
    p256dh: b64urlEncode(new Uint8Array(await subtle.exportKey("raw", device.publicKey))),
    auth: b64urlEncode(new Uint8Array(16)),
    kinds_json: JSON.stringify(["comment.mentioned"]),
    created_at: "2026-01-01T00:00:00Z",
    updated_at: "2026-01-01T00:00:00Z"
  });
  const answers = [503, 503];
  let calls = 0;
  const fetcher = async () => {
    calls += 1;
    return new Response(null, { status: answers.shift() || 201 });
  };
  await deliverPushToUser(env, OWNER, "comment.mentioned", { title: "You were mentioned" }, { fetcher });
  const start = Date.now();
  for (let hour = 1; hour <= 20; hour += 1) await retryQueuedAlerts(env, { now: start + hour * HOUR, fetcher });
  assert.equal(calls, 3);
  assert.equal((await queued(db)).n, 0);
});

const SENDERS = /\b(sendWorkerEmail|sendWorkerEmailWithRetry|sendTeamEmail|sendPush)\(|\bEMAIL\??\.send\(/g;

const SHARED = ["lib/alert-delivery.js"];

const ALLOWED = {
  "lib/email.js": 4,
  "lib/web-push.js": 2,
  "routes/push.js": 1,
  "lib/lifecycle-emails.js": 1,
  "lib/activation-emails.js": 1,
  "routes/feedback.js": 1,
  "lib/client-reports.js": 2,
  "lib/report-grant-email.js": 1,
  "lib/account-recovery.js": 1,
  "lib/account-deletion.js": 1,
  "lib/email-change.js": 1,
  "lib/team-emails.js": 2,
  "lib/spend-budget.js": 2,
  "routes/admin/ops-alerts.js": 1,
  "routes/admin/ops-digest.js": 1,
  "routes/admin/sessions.js": 1,
  "routes/access/sign-in-links.js": 1,
  "routes/agency-onboarding.js": 1,
  "routes/agency/portal.js": 1,
  "routes/agency/portal-users.js": 1,
  "routes/billing/fix-request-notifications.js": 2,
  "routes/packaging.js": 2,
  "routes/passkeys.js": 1,
  "routes/reports/team.js": 1,
  "routes/support.js": 2
};

test("every email or push send outside the shared alert path is a listed transactional or self-retrying one", () => {
  const root = new URL("../worker/", import.meta.url);
  const found = {};
  for (const file of readdirSync(root, { recursive: true })) {
    if (!file.endsWith(".js") || SHARED.includes(file)) continue;
    const count = readFileSync(new URL(file, root), "utf8").match(SENDERS)?.length || 0;
    if (count) found[file] = count;
  }
  assert.deepEqual(found, ALLOWED);
});
