import test from "node:test";
import assert from "node:assert/strict";
import { connectionBrokenMessage, BROKEN_CONNECTIONS, runConnectionAlerts } from "../worker/lib/connection-alerts.js";
import { createTestD1 } from "./support/d1.mjs";
import { slackMessage } from "../worker/lib/slack.js";

test("a broken connection explains what stops and links to reconnect", () => {
  const message = connectionBrokenMessage(BROKEN_CONNECTIONS[0], "Google access was revoked or expired. Reconnect.", {
    appOrigin: "https://seofixkit.com",
    unsubscribeUrl: "https://seofixkit.com/email/unsubscribe/t"
  });
  assert.equal(message.subject, "Google disconnected from SEO Fix Kit");
  assert.match(message.text, /scheduled client reports/);
  assert.match(message.html, /Reconnect Google/);
  const slack = slackMessage("connection.broken", { connection: { service: "Bing Webmaster Tools" } });
  assert.match(JSON.stringify(slack), /Bing Webmaster Tools disconnected/);
});

test("a broken connection alerts a paying owner once per break", async () => {
  const db = createTestD1();
  const sent = [];
  const env = {
    WAITLIST_DB: db,
    SEOFIXKIT_EMAIL_FROM: "alerts@seofixkit.com",
    EMAIL: { send: async (message) => sent.push(message) }
  };
  const at = "2026-12-05T10:00:00.000Z";
  for (const owner of ["paid@example.com", "free@example.com"])
    db.insert("google_connections", {
      owner_email: owner,
      refresh_token_enc: "x",
      status: "needs_reconnect",
      last_error: "Google access was revoked or expired. Reconnect.",
      created_at: at,
      updated_at: at
    });
  db.insert("offer_entitlements", {
    id: "e1",
    owner_email: "paid@example.com",
    offer_key: "proof_monitoring",
    provider: "dodo",
    status: "active",
    created_at: at,
    updated_at: at
  });
  const first = await runConnectionAlerts(env, Date.parse("2026-12-05T11:00:00Z"));
  assert.deepEqual(first.map((row) => row.outcome).sort(), ["alerted", "skipped"]);
  assert.deepEqual(await runConnectionAlerts(env, Date.parse("2026-12-05T12:00:00Z")), []);
  await db
    .prepare("UPDATE google_connections SET updated_at = ? WHERE owner_email = ?")
    .bind("2026-12-06T09:00:00.000Z", "paid@example.com")
    .run();
  const again = await runConnectionAlerts(env, Date.parse("2026-12-06T10:00:00Z"));
  assert.deepEqual(again, [{ service: "Google", outcome: "alerted" }]);
});

test("retrying a broken Google connection five times sends one email and stops asking Google", async () => {
  const { accessTokenFor, loadGoogleConnection } = await import("../worker/lib/google.js");
  const db = createTestD1();
  const sent = [];
  const env = {
    WAITLIST_DB: db,
    SEOFIXKIT_EMAIL_FROM: "alerts@seofixkit.com",
    EMAIL: { send: async (message) => sent.push(message) }
  };
  const at = "2026-12-05T10:00:00.000Z";
  db.insert("google_connections", {
    owner_email: "paid@example.com",
    refresh_token_enc: "unreadable",
    status: "active",
    created_at: at,
    updated_at: at
  });
  db.insert("offer_entitlements", {
    id: "e1",
    owner_email: "paid@example.com",
    offer_key: "proof_monitoring",
    provider: "dodo",
    status: "active",
    created_at: at,
    updated_at: at
  });
  const outcomes = [];
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const connection = await loadGoogleConnection(env, "paid@example.com");
    await assert.rejects(accessTokenFor(env, connection), { code: "needs_reconnect" });
    outcomes.push(...(await runConnectionAlerts(env, Date.now() + attempt * 15 * 60_000)));
  }
  assert.deepEqual(outcomes, [{ service: "Google", outcome: "alerted" }]);
  assert.equal(sent.length, 1);
});
