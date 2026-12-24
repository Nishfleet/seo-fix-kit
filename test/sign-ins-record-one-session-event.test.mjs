import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import worker from "../worker/index.js";
import { createBetaSession } from "../worker/lib/auth.js";
import { createTestD1 } from "./support/d1.mjs";

const ORIGIN = "https://seofixkit.test";
const ADMIN_TOKEN = "admin-export-token-for-tests";
const FOUNDER = "founder@example.com";

function makeEnv() {
  const sent = [];
  const db = createTestD1();
  const env = {
    WAITLIST_DB: db,
    SEOFIXKIT_APP_HOSTS: "seofixkit.test",
    SEOFIXKIT_EMAIL_FROM: "SEO Fix Kit <support@seofixkit.com>",
    BETA_ACCESS_PASSWORD: "shared-access-password-123",
    ADMIN_EXPORT_TOKEN: ADMIN_TOKEN,
    FOUNDER_EMAIL_HASHES: createHash("sha256").update(FOUNDER).digest("hex"),
    EMAIL: { send: async (message) => sent.push(message) }
  };
  return { env, db, sent };
}

const post = (env, path, body, headers = {}) =>
  worker.fetch(
    new Request(`${ORIGIN}${path}`, {
      method: "POST",
      headers: { "content-type": "application/json", "cf-connecting-ip": "203.0.113.20", ...headers },
      body: JSON.stringify(body)
    }),
    env,
    { waitUntil() {}, passThroughOnException() {} }
  );

const sessionEvents = (db) =>
  db.rows("SELECT owner_email, source FROM access_events WHERE step = 'session_created' ORDER BY id");

test("each sign-in writes one session_created event with its route's source", async () => {
  const { env, db, sent } = makeEnv();

  await post(env, "/api/access/request", { email: "link@example.com" });
  const token = String(sent[0].text).match(/[?&]access=([A-Za-z0-9_-]+)/)[1];
  assert.equal((await post(env, "/api/access/verify", { token })).status, 200);

  assert.equal(
    (await post(env, "/api/beta/login", { email: FOUNDER, inviteCode: "shared-access-password-123" })).status,
    200
  );
  assert.equal(
    (
      await post(
        env,
        "/admin/beta-session",
        { ownerEmail: "help@example.com" },
        { authorization: `Bearer ${ADMIN_TOKEN}` }
      )
    ).status,
    200
  );
  const request = new Request(`${ORIGIN}/api/passkeys/login`, { method: "POST" });
  await createBetaSession(request, env, {
    ownerEmail: "key@example.com",
    accessMode: "self-serve",
    signInMethod: "passkey"
  });

  assert.deepEqual(sessionEvents(db), [
    { owner_email: "link@example.com", source: "self-serve-access" },
    { owner_email: FOUNDER, source: "founder-override" },
    { owner_email: "help@example.com", source: "support" },
    { owner_email: "key@example.com", source: "passkey" }
  ]);
});
