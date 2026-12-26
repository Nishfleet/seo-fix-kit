import assert from "node:assert/strict";
import test from "node:test";
import { sendLifecycleEmails, claimAndSend } from "../worker/lib/lifecycle-emails.js";
import { sendFirstAuditNudges } from "../worker/lib/activation-emails.js";
import { sendFeedbackAsks } from "../worker/routes/feedback.js";
import { sendUrgentOpsAlerts } from "../worker/routes/admin.js";
import {
  CLAIM_LEASE_MS,
  claimEmail,
  MAX_SEND_ATTEMPTS,
  deliverOnce,
  recordEmailFailure,
  releaseExpiredEmailClaims,
  retryDelayMs
} from "../worker/lib/email-claims.js";
import { canRetryNow, emailErrorCode, sendFailureIsRetryable, suppressRecipient } from "../worker/lib/email-guard.js";
import { createTestD1 } from "./support/d1.mjs";

const HOUR = 3_600_000;
const NOW = new Date("2026-12-21T12:00:00Z");
const at = (ms) => new Date(NOW.getTime() + ms);
const providerError = (code) => Object.assign(new Error(`${code}: provider refused`), { code });

function world({ fail = () => null } = {}) {
  const db = createTestD1();
  const sent = [];
  let calls = 0;
  const env = {
    WAITLIST_DB: db,
    SEOFIXKIT_EMAIL_FROM: "hello@seofixkit.com",
    SEOFIXKIT_ADMIN_EMAIL: "founder@acme.dev",
    EMAIL: {
      send: async (message) => {
        calls += 1;
        const error = message.to === "founder@acme.dev" ? null : fail(message, calls);
        if (error) throw error;
        sent.push(message);
        return { messageId: `m-${calls}` };
      }
    }
  };
  return { db, env, sent, calls: () => calls };
}

function trialEnding(db, owner = "trial@acme.dev") {
  db.insert("offer_entitlements", {
    id: `ent-${owner}`,
    owner_email: owner,
    offer_key: "proof_monitoring",
    status: "active",
    source: "dodo_subscription",
    provider: "dodo",
    product_id: "pdt_pro",
    subscription_id: "",
    trial_ends_at: at(24 * HOUR).toISOString(),
    created_at: at(-6 * 24 * HOUR).toISOString(),
    updated_at: at(-6 * 24 * HOUR).toISOString()
  });
}

const row = (db, kind) =>
  db.rows("SELECT status, attempts, last_error, next_attempt_at FROM lifecycle_emails WHERE kind = ?", kind)[0];
const trialKind = "trial-ending:ent-trial@acme.dev";
const trialNotices = (sent) => sent.filter((message) => message.headers?.["X-SEOFIXKIT-Tag"] === "trial-ending");

test("a trial-ending notice whose send hits the daily limit is retried on a later tick and marked sent once", async () => {
  let refuse = true;
  const { db, env, sent } = world({ fail: () => (refuse ? providerError("E_DAILY_LIMIT_EXCEEDED") : null) });
  trialEnding(db);

  await assert.rejects(sendLifecycleEmails(env, { now: NOW }), /Lifecycle emails: 1 failed.*trial-ending/);
  assert.equal(trialNotices(sent).length, 0);
  assert.equal(row(db, trialKind).status, "retry");
  assert.equal(row(db, trialKind).attempts, 1);
  assert.match(row(db, trialKind).last_error, /E_DAILY_LIMIT_EXCEEDED/);
  assert.equal(row(db, trialKind).next_attempt_at, at(retryDelayMs(1)).toISOString());

  refuse = false;
  await sendLifecycleEmails(env, { now: at(60_000) });
  assert.equal(trialNotices(sent).length, 0, "nothing is resent before the backoff ends");

  await sendLifecycleEmails(env, { now: at(retryDelayMs(1)) });
  await sendLifecycleEmails(env, { now: at(retryDelayMs(1) + HOUR) });
  assert.deepEqual(
    trialNotices(sent).map((message) => message.to),
    ["trial@acme.dev"]
  );
  assert.equal(row(db, trialKind).status, "sent");
  assert.equal(row(db, trialKind).attempts, 2);
  assert.equal(row(db, trialKind).last_error, null);
});

test("a permanent provider refusal marks the email failed, is not retried and raises an ops alert", async () => {
  const { db, env, sent } = world({ fail: () => providerError("E_SENDER_NOT_VERIFIED") });
  trialEnding(db);

  await assert.rejects(sendLifecycleEmails(env, { now: NOW }), /failed, E_SENDER_NOT_VERIFIED/);
  assert.equal(row(db, trialKind).status, "failed");
  await sendLifecycleEmails(env, { now: at(24 * HOUR - 60_000) });
  assert.equal(row(db, trialKind).attempts, 1, "a failed email is never claimed again");

  db.sqlite.prepare("UPDATE lifecycle_emails SET updated_at = ?").run(new Date().toISOString());
  await sendUrgentOpsAlerts(env);
  assert.ok(sent.some((message) => /1 customer email\(s\).*failed for good/.test(message.subject)));
});

test("retryable failures stop after the capped number of attempts", async () => {
  const { db, env, calls } = world({ fail: () => providerError("E_RATE_LIMIT_EXCEEDED") });
  const options = {
    ownerEmail: "owner@acme.dev",
    kind: "renewal-notice:capped:1",
    appOrigin: "https://seofixkit.com",
    marketing: false,
    build: () => ({ subject: "Renews soon", html: "<p>Renews</p>", text: "Renews", tag: "renewal-notice" })
  };
  let now = NOW;
  for (let tick = 1; tick <= MAX_SEND_ATTEMPTS + 2; tick += 1) {
    await claimAndSend(env, { ...options, now });
    now = new Date(now.getTime() + 13 * HOUR);
  }
  assert.equal(calls(), MAX_SEND_ATTEMPTS);
  assert.equal(row(db, options.kind).status, "failed");
  assert.equal(row(db, options.kind).attempts, MAX_SEND_ATTEMPTS);
});

test("overlapping runs send one email, and a claim cut off midway is never sent again", async () => {
  const { db, env, calls } = world();
  const options = {
    ownerEmail: "owner@acme.dev",
    kind: "renewal-notice:x:1",
    now: NOW,
    appOrigin: "https://seofixkit.com",
    marketing: false,
    build: () => ({ subject: "Renews soon", html: "<p>Renews</p>", text: "Renews", tag: "renewal-notice" })
  };
  const results = await Promise.all([claimAndSend(env, options), claimAndSend(env, options)]);
  assert.deepEqual(results.map((result) => result.status).sort(), ["held", "sent"]);
  assert.equal(calls(), 1);

  db.insert("lifecycle_emails", {
    owner_email: "owner@acme.dev",
    kind: "renewal-notice:x:2",
    sent_at: NOW.toISOString(),
    status: "sending",
    attempts: 1,
    claim_id: "dead-worker",
    lease_until: at(CLAIM_LEASE_MS).toISOString()
  });
  const stale = { ...options, kind: "renewal-notice:x:2" };
  assert.equal((await claimAndSend(env, { ...stale, now: at(CLAIM_LEASE_MS - 1) })).status, "held");
  assert.equal((await claimAndSend(env, { ...stale, now: at(CLAIM_LEASE_MS) })).status, "held");
  await releaseExpiredEmailClaims(db, at(CLAIM_LEASE_MS));
  assert.equal(row(db, "renewal-notice:x:2").status, "failed");
  assert.equal((await claimAndSend(env, { ...stale, now: at(24 * HOUR) })).status, "held");
  assert.equal(calls(), 1);
});

test("a marketing email to an owner who turned marketing off is recorded as skipped, not sent", async () => {
  const { db, env, sent } = world();
  db.insert("email_preferences", {
    owner_email: "quiet@acme.dev",
    audit_emails: "on",
    marketing_emails: "off",
    unsubscribe_token: "b".repeat(48),
    created_at: NOW.toISOString(),
    updated_at: NOW.toISOString()
  });
  const { status } = await claimAndSend(env, {
    ownerEmail: "quiet@acme.dev",
    kind: "pro-upsell",
    now: NOW,
    appOrigin: "https://seofixkit.com",
    build: () => ({ subject: "Upsell", html: "", text: "", tag: "pro-upsell" })
  });
  assert.equal(status, "skipped");
  assert.equal(sent.length, 0);
  assert.deepEqual(
    { ...row(db, "pro-upsell") },
    { status: "skipped", attempts: 1, last_error: "unsubscribed", next_attempt_at: null }
  );
});

test("a first-audit nudge and a feedback ask whose send fails are retried, and the task reports the failure", async () => {
  let refuse = true;
  const { db, env, sent } = world({ fail: () => (refuse ? providerError("E_RATE_LIMIT_EXCEEDED") : null) });
  db.insert("beta_sessions", {
    token_hash: "hash-1",
    owner_email: "new@acme.dev",
    created_at: at(-24 * HOUR).toISOString(),
    last_seen_at: at(-24 * HOUR).toISOString(),
    expires_at: at(24 * HOUR).toISOString()
  });
  for (const [id, score, hoursAgo] of [
    ["r1", 50, 40],
    ["r2", 70, 2]
  ])
    db.insert("audit_reports", {
      id,
      url: "https://gain.dev/",
      origin: "https://gain.dev",
      score,
      summary_json: "{}",
      report_json: "{}",
      owner_email: "gain@acme.dev",
      target_host: "gain.dev",
      created_at: at(-hoursAgo * HOUR).toISOString(),
      updated_at: at(-hoursAgo * HOUR).toISOString()
    });

  await assert.rejects(sendFirstAuditNudges(env, { now: NOW }), /First-audit nudges: 1 failed/);
  await assert.rejects(sendFeedbackAsks(env, { now: NOW }), /Feedback asks: 1 failed/);
  assert.equal(row(db, "first-audit-nudge").status, "retry");

  refuse = false;
  const later = at(retryDelayMs(1));
  assert.deepEqual(await sendFirstAuditNudges(env, { now: later }), ["new@acme.dev"]);
  assert.deepEqual(await sendFeedbackAsks(env, { now: later }), ["gain@acme.dev"]);
  assert.equal(sent.length, 2);
  assert.match(sent[0].headers["List-Unsubscribe"], /\/email\/unsubscribe\/[a-f0-9]{48}\/marketing>$/);
  assert.equal(db.rows("SELECT token FROM customer_feedback").length, 1, "the retry reuses the feedback page");
});

test("a failed-payment style notice whose send gets no clear answer is never sent again", async () => {
  const { db, env, calls } = world({ fail: () => new TypeError("fetch failed") });
  trialEnding(db);
  await assert.rejects(sendLifecycleEmails(env, { now: NOW }), /1 failed/);
  await sendLifecycleEmails(env, { now: at(13 * HOUR) });
  assert.equal(calls(), 1);
  assert.equal(row(db, trialKind).status, "failed");
  assert.match(row(db, trialKind).last_error, /^Unconfirmed, not resent/);
});

test("provider errors are classed as retryable or permanent", () => {
  assert.equal(emailErrorCode(new Error("send failed: E_DAILY_LIMIT_EXCEEDED")), "E_DAILY_LIMIT_EXCEEDED");
  for (const retryable of [
    providerError("E_RATE_LIMIT_EXCEEDED"),
    providerError("E_INTERNAL_SERVER_ERROR"),
    Object.assign(new Error("busy"), { status: 429 }),
    Object.assign(new Error("down"), { status: 503 }),
    new TypeError("fetch failed")
  ])
    assert.equal(sendFailureIsRetryable(retryable), true, String(retryable.message));
  for (const permanent of [
    providerError("E_RECIPIENT_SUPPRESSED"),
    providerError("E_SENDER_NOT_VERIFIED"),
    Object.assign(new Error("bad"), { status: 400 })
  ])
    assert.equal(sendFailureIsRetryable(permanent), false, String(permanent.message));
});

test("another table can use the same claim, retry and lease rules with its own key", async () => {
  const db = createTestD1();
  await db
    .prepare(
      `CREATE TABLE report_sends (schedule_id TEXT, report_id TEXT, recipient TEXT, sent_at TEXT, status TEXT,
        attempts INTEGER, claim_id TEXT, lease_until TEXT, next_attempt_at TEXT, last_error TEXT, updated_at TEXT,
        PRIMARY KEY (schedule_id, report_id, recipient))`
    )
    .run();
  const store = {
    table: "report_sends",
    keyColumns: ["schedule_id", "report_id", "recipient"],
    keyOf: (send) => [send.scheduleId, send.reportId, send.recipient]
  };
  const key = { scheduleId: "s1", reportId: "r1", recipient: "client@acme.dev" };
  let sends = 0;
  const failOnce = async () => {
    sends += 1;
    if (sends === 1) throw providerError("daily_quota_exceeded");
  };

  assert.equal((await deliverOnce(db, { ...key, now: NOW, send: failOnce }, store)).status, "retry");
  assert.equal((await deliverOnce(db, { ...key, now: at(1000), send: failOnce }, store)).status, "held");
  assert.equal((await deliverOnce(db, { ...key, now: at(retryDelayMs(1)), send: failOnce }, store)).status, "sent");
  assert.equal((await deliverOnce(db, { ...key, now: at(2 * HOUR), send: failOnce }, store)).status, "held");
  assert.equal(
    (await deliverOnce(db, { ...key, recipient: "other@acme.dev", now: NOW, send: async () => {} }, store)).status,
    "sent"
  );
  assert.equal(sends, 2);
  assert.equal(await releaseExpiredEmailClaims(db, at(3 * HOUR), store), 0);
  const lifecycle = await db.prepare("SELECT COUNT(*) AS n FROM lifecycle_emails").first();
  assert.equal(lifecycle.n, 0);
});

test("a claim store with a table or column name that isn't a plain SQL name is refused", async () => {
  const db = createTestD1();
  const store = { table: "report_sends; DROP TABLE users", keyColumns: ["id"], keyOf: () => ["x"] };
  await assert.rejects(deliverOnce(db, { now: NOW, send: async () => {} }, store), /unsafe table or column name/);
});

test("a daily limit is retried on a later run but never straight away, and a permanent refusal is never retried", async () => {
  assert.equal(canRetryNow(providerError("E_DAILY_LIMIT_EXCEEDED")), false);
  assert.equal(sendFailureIsRetryable(providerError("E_DAILY_LIMIT_EXCEEDED")), true);
  assert.equal(canRetryNow(providerError("E_RATE_LIMIT_EXCEEDED")), true);
  assert.equal(canRetryNow(providerError("E_RECIPIENT_SUPPRESSED")), false);
  assert.equal(canRetryNow(new TypeError("fetch failed")), true);
});

const winBack = {
  ownerEmail: "gone@acme.dev",
  kind: "win-back:gone",
  appOrigin: "https://seofixkit.com",
  build: (unsubscribeUrl) => ({
    subject: "Come back",
    html: "<p>Back</p>",
    text: "Back",
    tag: "win-back",
    unsubscribeUrl
  })
};

test("a lifecycle email to a suppressed recipient is marked failed and never retried", async () => {
  const { db, env, calls } = world();
  await suppressRecipient(env, { email: winBack.ownerEmail, reason: "hard_bounce", source: "test", now: NOW });

  assert.equal((await claimAndSend(env, { ...winBack, now: NOW })).status, "failed");
  assert.equal(row(db, winBack.kind).status, "failed");
  assert.equal(row(db, winBack.kind).attempts, 1);
  assert.match(row(db, winBack.kind).last_error, /E_RECIPIENT_SUPPRESSED/);
  assert.equal(row(db, winBack.kind).next_attempt_at, null);

  assert.equal((await claimAndSend(env, { ...winBack, now: at(2 * 24 * HOUR) })).status, "held");
  assert.equal(calls(), 0, "the provider is never asked");
});

test("a bulk email held back by the reserved quota is marked retry and claimed again on the next run", async () => {
  const { db, env, sent } = world();
  env.SEOFIXKIT_BULK_EMAIL_DAILY_CAP = "0";

  assert.equal((await claimAndSend(env, { ...winBack, now: NOW })).status, "retry");
  assert.equal(row(db, winBack.kind).status, "retry");
  assert.match(row(db, winBack.kind).last_error, /E_BULK_QUOTA_RESERVED/);
  assert.equal(row(db, winBack.kind).next_attempt_at, at(retryDelayMs(1)).toISOString());
  assert.equal((await claimAndSend(env, { ...winBack, now: at(60_000) })).status, "held");

  env.SEOFIXKIT_BULK_EMAIL_DAILY_CAP = "10";
  assert.equal((await claimAndSend(env, { ...winBack, now: at(retryDelayMs(1)) })).status, "sent");
  assert.equal(row(db, winBack.kind).status, "sent");
  assert.equal(row(db, winBack.kind).attempts, 2);
  assert.equal(sent.length, 1);
});

test("quota refusals wait for a following run: never retried now, but retryable", async () => {
  for (const code of ["E_DAILY_LIMIT_EXCEEDED", "E_BULK_QUOTA_RESERVED"]) {
    assert.equal(canRetryNow(providerError(code)), false, code);
    assert.equal(canRetryNow(new Error(`${code}: paused`)), false, `${code} in the message only`);
    assert.equal(sendFailureIsRetryable(providerError(code)), true, code);
  }
  assert.equal(sendFailureIsRetryable(providerError("E_RECIPIENT_SUPPRESSED")), false);
});

test("a suppressed address or a bulk email held for the reserved quota is recorded but doesn't fail the task", async () => {
  const { deliveryReport } = await import("../worker/lib/email-claims.js");
  const report = deliveryReport("lifecycle");
  report.record("a", { status: "failed", error: "E_RECIPIENT_SUPPRESSED: suppressed", code: "E_RECIPIENT_SUPPRESSED" });
  report.record("b", { status: "retry", error: "E_BULK_QUOTA_RESERVED: held", code: "E_BULK_QUOTA_RESERVED" });
  assert.doesNotThrow(() => report.throwIfFailed());
  report.record("c", { status: "failed", error: "E_SENDER_NOT_VERIFIED", code: "E_SENDER_NOT_VERIFIED" });
  assert.throws(() => report.throwIfFailed(), /1 failed/);
});

test("an email refused because the address is suppressed doesn't raise the failed-email alert", async () => {
  const { db, env, sent } = world({ fail: () => providerError("E_RECIPIENT_SUPPRESSED") });
  trialEnding(db);
  await sendLifecycleEmails(env, { now: NOW });
  assert.equal(row(db, trialKind).status, "failed");
  db.sqlite.prepare("UPDATE lifecycle_emails SET updated_at = ?").run(new Date().toISOString());
  await sendUrgentOpsAlerts(env);
  assert.ok(!sent.some((message) => /customer email\(s\).*failed for good/.test(message.subject)));
});

test("a store can write more columns on insert, and a resend by hand reclaims a settled email only from a given time", async () => {
  const db = createTestD1();
  await db
    .prepare(
      `CREATE TABLE report_sends (schedule_id TEXT, recipient TEXT, owner_email TEXT NOT NULL, sent_at TEXT,
        status TEXT, attempts INTEGER, claim_id TEXT, lease_until TEXT, next_attempt_at TEXT, last_error TEXT,
        updated_at TEXT, PRIMARY KEY (schedule_id, recipient))`
    )
    .run();
  const store = {
    table: "report_sends",
    keyColumns: ["schedule_id", "recipient"],
    keyOf: (send) => [send.scheduleId, send.recipient],
    insertColumns: ["owner_email"],
    insertOf: (send) => [send.ownerEmail]
  };
  const key = { scheduleId: "s1", recipient: "client@acme.dev", ownerEmail: "agency@acme.dev" };
  const state = () => db.rows("SELECT owner_email, status, attempts FROM report_sends")[0];
  const resendAt = (ms) => ({ now: at(ms), resendSentBefore: at(ms - 10 * 60_000).toISOString() });

  assert.equal((await deliverOnce(db, { ...key, now: NOW, send: async () => {} }, store)).status, "sent");
  assert.deepEqual({ ...state() }, { owner_email: "agency@acme.dev", status: "sent", attempts: 1 });
  assert.equal((await deliverOnce(db, { ...key, now: at(HOUR), send: async () => {} }, store)).status, "held");
  assert.equal(await claimEmail(db, { ...key, ...resendAt(5 * 60_000) }, store), "", "sent five minutes ago");
  const resent = await claimEmail(db, { ...key, ...resendAt(11 * 60_000) }, store);
  assert.ok(resent);
  assert.equal(await claimEmail(db, { ...key, ...resendAt(12 * 60_000) }, store), "", "a claim in flight is kept");
  assert.equal(
    await recordEmailFailure(
      db,
      { ...key, claimId: resent, now: at(12 * 60_000) },
      providerError("E_RECIPIENT_SUPPRESSED"),
      store
    ),
    "failed"
  );
  assert.equal(await claimEmail(db, { ...key, now: at(2 * HOUR) }, store), "", "an automatic send leaves a failure");
  assert.equal(
    await claimEmail(db, { ...key, ...resendAt(13 * 60_000) }, store),
    "",
    "a resend leaves an address that bounced or complained alone"
  );
  const chosen = await claimEmail(db, { ...key, ...resendAt(13 * 60_000), resendSuppressed: true }, store);
  assert.ok(chosen, "a person who picks that address explicitly can try it again");
  assert.deepEqual({ ...state() }, { owner_email: "agency@acme.dev", status: "sending", attempts: 1 });
  db.rows("UPDATE report_sends SET attempts = 5");
  await recordEmailFailure(
    db,
    { ...key, claimId: chosen, now: at(14 * 60_000) },
    providerError("E_DAILY_LIMIT_EXCEEDED"),
    store
  );
  assert.equal(state().status, "failed", "out of attempts");
  assert.ok(await claimEmail(db, { ...key, ...resendAt(15 * 60_000) }, store), "a person can try a failure again");
  assert.deepEqual({ ...state() }, { owner_email: "agency@acme.dev", status: "sending", attempts: 1 });
  await assert.rejects(
    claimEmail(db, { ...key, now: NOW }, { ...store, insertOf: undefined }),
    /insert columns but no insertOf/
  );
});
