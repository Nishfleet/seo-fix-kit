import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import { test } from "node:test";
import { app } from "../worker/index.js";
import { sha256Hex } from "../worker/lib/security.js";
import { sendLifecycleEmails } from "../worker/lib/lifecycle-emails.js";
import { createTestD1 } from "./support/d1.mjs";

const ctx = { waitUntil() {}, passThroughOnException() {} };
const OWNER = "keys@acme.dev";
const days = (n) => new Date(Date.now() + n * 86_400_000).toISOString();

function seedKey(db, expiresAt, label = "agent") {
  const secret = `sfk_live_${randomBytes(24).toString("hex")}`;
  const at = new Date().toISOString();
  db.insert("api_tokens", {
    id: crypto.randomUUID(),
    owner_email: OWNER,
    token_hash: createHash("sha256").update(secret).digest("hex"),
    token_prefix: secret.slice(0, 12),
    label,
    scopes_json: "[]",
    status: "active",
    expires_at: expiresAt,
    created_at: at,
    updated_at: at
  });
  return secret;
}

const fetchWith = (env, path, init = {}) => app.fetch(new Request(`https://seofixkit.com${path}`, init), env, ctx);

test("an expired key gets a 401 with API_KEY_EXPIRED, a live one shows its expiry in /v1/usage", async () => {
  const db = createTestD1();
  const env = { WAITLIST_DB: db };
  const old = seedKey(db, days(-1));
  const denied = await fetchWith(env, "/v1/usage", { headers: { authorization: `Bearer ${old}` } });
  assert.equal(denied.status, 401);
  const body = await denied.json();
  assert.equal(body.code, "API_KEY_EXPIRED");
  assert.match(body.error, /expired on \d{4}-\d{2}-\d{2}/);

  const soon = days(30);
  const live = seedKey(db, soon);
  const usage = await fetchWith(env, "/v1/usage", { headers: { authorization: `Bearer ${live}` } });
  assert.equal(usage.status, 200);
  assert.equal((await usage.json()).key.expires_at, soon);
});

test("keys are created with a chosen expiry, and expired keys don't count toward the five-key limit", async () => {
  const db = createTestD1();
  const env = { WAITLIST_DB: db };
  const token = `session-${randomBytes(16).toString("hex")}`;
  const now = new Date().toISOString();
  db.insert("beta_sessions", {
    token_hash: await sha256Hex(token),
    owner_email: OWNER,
    access_mode: "self-serve",
    created_at: now,
    last_seen_at: now,
    expires_at: days(1)
  });
  for (let index = 0; index < 5; index += 1) seedKey(db, days(-2), `old ${index}`);
  const create = (body) =>
    fetchWith(env, "/api/developer/tokens", {
      method: "POST",
      headers: { "content-type": "application/json", "x-beta-session": token },
      body: JSON.stringify(body)
    });
  const made = await create({ label: "CI", expires_in_days: 90 });
  assert.equal(made.status, 200);
  const created = (await made.json()).token;
  const ms = Date.parse(created.expiresAt) - Date.now();
  assert.ok(ms > 89 * 86_400_000 && ms <= 90 * 86_400_000);
  assert.equal((await create({ label: "odd", expires_in_days: 7 })).status, 400, "only 30, 90 or 365 days");
  const forever = await create({ label: "never" });
  assert.equal((await forever.json()).token.expiresAt, "");
});

test("the owner gets one email a week before a key expires", async () => {
  const db = createTestD1();
  seedKey(db, days(5), "Zapier");
  seedKey(db, days(20), "later");
  const sent = [];
  const env = {
    WAITLIST_DB: db,
    SEOFIXKIT_EMAIL_FROM: "hello@seofixkit.com",
    EMAIL: { send: async (message) => sent.push(message) }
  };
  await sendLifecycleEmails(env);
  await sendLifecycleEmails(env);
  const expiring = sent.filter((m) => m.headers?.["X-SEOFIXKIT-Tag"] === "api-key-expiring");
  assert.equal(expiring.length, 1);
  assert.match(expiring[0].subject, /“Zapier” expires on/);
});
