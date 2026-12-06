import assert from "node:assert/strict";
import test from "node:test";
import worker from "../worker/index.js";
import { createTestD1 } from "./support/d1.mjs";

const ORIGIN = "https://seofixkit.test";
const FOUNDER_PASSWORD = "founder-override-pass-123";
const ADMIN_TOKEN = "admin-export-token-for-tests";

function makeEnv(overrides = {}) {
  const sent = [];
  const db = createTestD1();
  const env = {
    WAITLIST_DB: db,
    SEOFIXKIT_APP_HOSTS: "seofixkit.test",
    SEOFIXKIT_EMAIL_FROM: "SEO Fix Kit <support@seofixkit.com>",
    BETA_ACCESS_PASSWORD: FOUNDER_PASSWORD,
    ADMIN_EXPORT_TOKEN: ADMIN_TOKEN,
    EMAIL: {
      async send(message) {
        sent.push(message);
        return { messageId: `message-${sent.length}` };
      }
    },
    ...overrides
  };
  return { env, db, sent };
}

function fakeCtx() {
  return { waitUntil() {}, passThroughOnException() {} };
}

async function call(env, path, { method = "GET", body, cookie, ip = "203.0.113.10", headers = {} } = {}) {
  const init = {
    method,
    headers: {
      "cf-connecting-ip": ip,
      "user-agent": "auth-flow-test",
      ...(body === undefined ? {} : { "content-type": "application/json" }),
      ...(cookie ? { cookie } : {}),
      ...headers
    }
  };
  if (body !== undefined) init.body = JSON.stringify(body);
  const response = await worker.fetch(new Request(`${ORIGIN}${path}`, init), env, fakeCtx());
  const text = await response.text();
  let json;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = null;
  }
  return { status: response.status, headers: response.headers, json, text };
}

function setCookies(response) {
  return response.headers.getSetCookie();
}

function sessionCookieFrom(response) {
  const raw = setCookies(response).find(
    (cookie) => cookie.startsWith("__Host-sfk_session=") && !/Max-Age=0/i.test(cookie)
  );
  if (!raw) return null;
  return raw.split(";")[0];
}

function accessTokenFromEmail(message) {
  const match = String(message.text).match(/[?&]access=([A-Za-z0-9_-]+)/);
  assert.ok(match, "access email should contain an access link");
  return match[1];
}

test("access link request emails a one-use link that unlocks a self-serve session", async () => {
  const { env, db, sent } = makeEnv();

  const requested = await call(env, "/api/access/request", {
    method: "POST",
    body: { email: "Owner@Example.com" }
  });
  assert.equal(requested.status, 200, requested.text);
  assert.equal(requested.json.ok, true);
  assert.equal(requested.json.status, "sent");
  assert.ok(Date.parse(requested.json.expiresAt) > Date.now());
  assert.equal(sessionCookieFrom(requested), null, "requesting a link must not log anyone in");

  assert.equal(sent.length, 1);
  assert.equal(sent[0].to, "owner@example.com");
  assert.match(sent[0].text, new RegExp(`^${ORIGIN}/beta\\?access=`, "m"));
  const token = accessTokenFromEmail(sent[0]);

  const tokens = db.rows("SELECT token_hash, owner_email, used_at, expires_at FROM access_tokens");
  assert.equal(tokens.length, 1);
  assert.notEqual(tokens[0].token_hash, token);
  assert.equal(tokens[0].owner_email, "owner@example.com");
  assert.equal(tokens[0].used_at, null);

  assert.deepEqual(db.rows("SELECT email FROM waitlist_leads"), [{ email: "owner@example.com" }]);

  const verified = await call(env, "/api/access/verify", { method: "POST", body: { token } });
  assert.equal(verified.status, 200, verified.text);
  assert.equal(verified.json.status, "unlocked");
  assert.equal(verified.json.ownerEmail, "owner@example.com");
  assert.equal(verified.json.accessMode, "self-serve");

  const cookie = sessionCookieFrom(verified);
  assert.ok(cookie, "verify should set a session cookie");
  const rawCookie = setCookies(verified).find((value) => value.startsWith("__Host-sfk_session="));
  assert.match(rawCookie, /Path=\//);
  assert.doesNotMatch(rawCookie, /Domain=/i);
  assert.match(rawCookie, /HttpOnly/i);
  assert.match(rawCookie, /Secure/i);
  assert.match(rawCookie, /SameSite=Strict/i);

  const session = await call(env, "/api/beta/session", { cookie });
  assert.equal(session.status, 200);
  assert.equal(session.json.status, "active");
  assert.equal(session.json.ownerEmail, "owner@example.com");
  assert.equal(session.json.accessMode, "self-serve");

  assert.notEqual(db.rows("SELECT used_at FROM access_tokens")[0].used_at, null);
});

test("an access link cannot be used twice", async () => {
  const { env, db, sent } = makeEnv();

  await call(env, "/api/access/request", { method: "POST", body: { email: "owner@example.com" } });
  const token = accessTokenFromEmail(sent[0]);

  const first = await call(env, "/api/access/verify", { method: "POST", body: { token } });
  assert.equal(first.status, 200);

  const replay = await call(env, "/api/access/verify", { method: "POST", body: { token } });
  assert.equal(replay.status, 401);
  assert.match(replay.json.error, /expired or was already used/i);
  assert.equal(sessionCookieFrom(replay), null);

  assert.equal(db.rows("SELECT * FROM beta_sessions").length, 1);
});

test("private routes reject requests without a valid session", async () => {
  const { env } = makeEnv();
  const privateRoutes = [
    ["GET", "/api/account/summary"],
    ["GET", "/api/sites"],
    ["POST", "/api/sites/claim"],
    ["POST", "/api/sites/verify"],
    ["GET", "/api/billing/summary"],
    ["GET", "/api/audit/schedules"],
    ["POST", "/api/audit/schedules"],
    ["GET", "/api/team"],
    ["GET", "/api/developer"]
  ];

  for (const [method, path] of privateRoutes) {
    const body = method === "POST" ? {} : undefined;
    const anonymous = await call(env, path, { method, body });
    assert.equal(anonymous.status, 401, `${method} ${path} without a session`);

    const forged = await call(env, path, { method, body, cookie: `sfk_beta_session=${"f".repeat(64)}` });
    assert.equal(forged.status, 401, `${method} ${path} with an unknown session`);
  }
});
