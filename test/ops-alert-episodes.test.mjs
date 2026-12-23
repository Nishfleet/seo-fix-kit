import assert from "node:assert/strict";
import test from "node:test";
import { sendUrgentOpsAlerts } from "../worker/routes/admin.js";
import { ALERT_MAX_ATTEMPTS, syncAlertEpisodes } from "../worker/lib/ops-alerts.js";
import { createTestD1 } from "./support/d1.mjs";

const MINUTE = 60_000;
const START = Date.parse("2026-12-20T09:00:00Z");
const tick = (index) => START + index * 15 * MINUTE;
const OUTAGE = { key: "webhook-errors", line: "2 Dodo webhook event(s) errored in the last 24 hours." };

/** @param {Array<"ok" | "throw" | "nobody">} script */
function scriptedDelivery(script) {
  const lines = [];
  let call = 0;
  const deliver = async (/** @type {string} */ line) => {
    const outcome = script[call] || "ok";
    call += 1;
    lines.push(line);
    if (outcome === "throw") throw new Error("ntfy answered 502");
    if (outcome === "nobody")
      return {
        delivered: false,
        error: "Not delivered: no push target is set, and the email was not sent (push_only)."
      };
    return { delivered: true };
  };
  return { deliver, lines };
}

test("an alert that failed to send is retried on the next run, and a cleared condition sends resolved once", async () => {
  const db = createTestD1();
  const env = { WAITLIST_DB: db };
  const { deliver, lines } = scriptedDelivery(["throw", "ok", "ok"]);
  await syncAlertEpisodes(env, [OUTAGE], deliver, tick(0));
  assert.deepEqual(
    db.rows("SELECT status, attempts FROM ops_digest_runs").map((row) => [row.status, row.attempts]),
    [["error", 1]]
  );
  await syncAlertEpisodes(env, [OUTAGE], deliver, tick(1));
  await syncAlertEpisodes(env, [OUTAGE], deliver, tick(2));
  assert.deepEqual(lines, [OUTAGE.line, OUTAGE.line], "retried once, then quiet while the condition holds");

  await syncAlertEpisodes(env, [], deliver, tick(3));
  await syncAlertEpisodes(env, [], deliver, tick(4));
  assert.deepEqual(lines.slice(2), [`Resolved: ${OUTAGE.line}`]);
  assert.deepEqual(
    db
      .rows("SELECT alert_kind, status, closed_at FROM ops_digest_runs ORDER BY alert_kind")
      .map((row) => [row.alert_kind, row.status, Boolean(row.closed_at)]),
    [
      ["open", "sent", true],
      ["resolved", "sent", true]
    ]
  );

  await syncAlertEpisodes(env, [OUTAGE], deliver, tick(5));
  assert.equal(lines.length, 4, "the same condition later the same day is a new episode and alerts again");
});

test("a condition that holds for days alerts once, not every day", async () => {
  const db = createTestD1();
  const { deliver, lines } = scriptedDelivery([]);
  for (let index = 0; index < 3 * 96; index += 1) {
    await syncAlertEpisodes({ WAITLIST_DB: db }, [OUTAGE], deliver, tick(index));
  }
  assert.equal(lines.length, 1);
});

test("retries stop after the attempt limit, and an episode nobody heard about closes without a resolved line", async () => {
  const db = createTestD1();
  const env = { WAITLIST_DB: db };
  const { deliver, lines } = scriptedDelivery(Array(10).fill("nobody"));
  for (let index = 0; index < ALERT_MAX_ATTEMPTS + 3; index += 1) {
    await syncAlertEpisodes(env, [OUTAGE], deliver, tick(index));
  }
  assert.equal(lines.length, ALERT_MAX_ATTEMPTS);
  assert.equal(db.rows("SELECT status FROM ops_digest_runs")[0].status, "error");
  await syncAlertEpisodes(env, [], deliver, tick(20));
  assert.equal(lines.length, ALERT_MAX_ATTEMPTS);
});

test("a resolved line that failed to send is retried on the next run", async () => {
  const db = createTestD1();
  const env = { WAITLIST_DB: db };
  const { deliver, lines } = scriptedDelivery(["ok", "throw", "ok"]);
  await syncAlertEpisodes(env, [OUTAGE], deliver, tick(0));
  await syncAlertEpisodes(env, [], deliver, tick(1));
  await syncAlertEpisodes(env, [], deliver, tick(2));
  await syncAlertEpisodes(env, [], deliver, tick(3));
  assert.deepEqual(lines, [OUTAGE.line, `Resolved: ${OUTAGE.line}`, `Resolved: ${OUTAGE.line}`]);
});

test("an old customer email error alerts once through the cron path, then stays quiet until it clears", async () => {
  const db = createTestD1();
  await db
    .prepare(
      `INSERT INTO fix_requests (id, report_id, owner_email, target_url, target_host, status, paid_at, created_at,
        updated_at, notification_error) VALUES ('fr1', 'r1', 'buyer@example.com', 'https://shop.example.com/',
        'shop.example.com', 'delivered', ?, ?, ?, 'mailbox full')`
    )
    .bind("2026-10-01T10:00:00.000Z", "2026-10-01T10:00:00.000Z", "2026-10-01T10:00:00.000Z")
    .run();
  const pushed = [];
  const env = { WAITLIST_DB: db, ALERT_NTFY_URL: "https://ntfy.sh/sfk-test-topic" };
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (_url, init) => {
    pushed.push(String(init?.body || ""));
    return new Response("ok");
  };
  try {
    await sendUrgentOpsAlerts(env);
    await sendUrgentOpsAlerts(env);
    const emailAlerts = () => pushed.filter((body) => /customer email notification errors/.test(body));
    assert.equal(emailAlerts().length, 1);
    await db.prepare(`UPDATE fix_requests SET notification_error = '' WHERE id = 'fr1'`).run();
    await sendUrgentOpsAlerts(env);
    await sendUrgentOpsAlerts(env);
    assert.equal(emailAlerts().length, 2);
    assert.match(emailAlerts()[1], /Resolved: /);
  } finally {
    globalThis.fetch = realFetch;
  }
});
