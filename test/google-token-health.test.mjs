import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import test from "node:test";
import { sendUrgentOpsAlerts } from "../worker/routes/admin.js";
import { createTestD1 } from "./support/d1.mjs";

const OWNER = "owner@example.com";

async function world() {
  const { saveGoogleConnection } = await import("../worker/lib/google.js");
  const sent = [];
  const env = {
    WAITLIST_DB: createTestD1(),
    GOOGLE_OAUTH_CLIENT_ID: "client",
    GOOGLE_OAUTH_CLIENT_SECRET: "secret",
    GOOGLE_TOKEN_KEY: randomBytes(32).toString("base64url"),
    SEOFIXKIT_ADMIN_EMAIL: "founder@example.com",
    SEOFIXKIT_EMAIL_FROM: "hello@example.com",
    EMAIL: { send: async (message) => sent.push(message) }
  };
  await saveGoogleConnection(env, OWNER, {
    refreshToken: "refresh",
    scope: "https://www.googleapis.com/auth/webmasters.readonly",
    googleEmail: "owner@gmail.example"
  });
  const connection = () => env.WAITLIST_DB.rows("SELECT * FROM google_connections")[0];
  const alerts = () =>
    sent.map((message) => message.subject).filter((subject) => /Google|GOOGLE_TOKEN_KEY/.test(subject));
  return { env, sent, connection, alerts };
}

async function withGoogle(handler, run) {
  const realFetch = globalThis.fetch;
  globalThis.fetch = handler;
  try {
    return await run();
  } finally {
    globalThis.fetch = realFetch;
  }
}

test("a changed token key marks no connection broken and raises one ops alert", async () => {
  const { accessTokenFor } = await import("../worker/lib/google.js");
  const { env, connection, alerts } = await world();
  env.GOOGLE_TOKEN_KEY = randomBytes(32).toString("base64url");
  await assert.rejects(accessTokenFor(env, connection()), { code: "sealing_key_changed" });
  assert.equal(connection().status, "active", "the customer's connection isn't blamed for our key");
  await sendUrgentOpsAlerts(env);
  await sendUrgentOpsAlerts(env);
  assert.equal(alerts().filter((subject) => /GOOGLE_TOKEN_KEY/.test(subject)).length, 1);
});

test("invalid_client from Google raises an ops alert and marks no connection broken", async () => {
  const { accessTokenFor } = await import("../worker/lib/google.js");
  const { env, connection, alerts } = await world();
  const google = async () =>
    Response.json({ error: "invalid_client", error_description: "The OAuth client was not found." }, { status: 401 });
  await withGoogle(google, () => assert.rejects(accessTokenFor(env, connection()), { code: "invalid_client" }));
  assert.equal(connection().status, "active");
  await sendUrgentOpsAlerts(env);
  assert.equal(alerts().filter((subject) => /invalid_client/.test(subject)).length, 1);
});

test("a revoked grant still marks only that connection for reconnecting, with no ops alert", async () => {
  const { accessTokenFor } = await import("../worker/lib/google.js");
  const { env, connection, alerts } = await world();
  const google = async () => Response.json({ error: "invalid_grant" }, { status: 400 });
  await withGoogle(google, () => assert.rejects(accessTokenFor(env, connection()), { code: "needs_reconnect" }));
  assert.equal(connection().status, "needs_reconnect");
  await sendUrgentOpsAlerts(env);
  assert.deepEqual(alerts(), []);
});
