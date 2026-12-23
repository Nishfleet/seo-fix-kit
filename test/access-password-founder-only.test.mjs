import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import test from "node:test";
import worker from "../worker/index.js";
import { sha256Hex } from "../worker/lib/security.js";
import { createTestD1 } from "./support/d1.mjs";

const ORIGIN = "https://seofixkit.test";
const ACCESS_PASSWORD = "shared-access-password-123";
const ADMIN_TOKEN = "admin-export-token-for-tests";
const FOUNDER = "founder@example.com";
const CUSTOMER = "customer@example.com";

function makeEnv() {
  const sent = [];
  const db = createTestD1();
  const env = {
    WAITLIST_DB: db,
    SEOFIXKIT_APP_HOSTS: "seofixkit.test",
    SEOFIXKIT_EMAIL_FROM: "SEO Fix Kit <support@seofixkit.com>",
    BETA_ACCESS_PASSWORD: ACCESS_PASSWORD,
    ADMIN_EXPORT_TOKEN: ADMIN_TOKEN,
    FOUNDER_EMAIL_HASHES: createHash("sha256").update(FOUNDER).digest("hex"),
    EMAIL: { send: async (message) => sent.push(message) }
  };
  return { env, db, sent };
}

async function call(env, path, { method = "GET", body, cookie, headers = {}, ip = "203.0.113.10" } = {}) {
  const init = {
    method,
    headers: {
      "cf-connecting-ip": ip,
      ...(body === undefined ? {} : { "content-type": "application/json" }),
      ...(cookie ? { cookie } : {}),
      ...headers
    }
  };
  if (body !== undefined) init.body = JSON.stringify(body);
  const response = await worker.fetch(new Request(`${ORIGIN}${path}`, init), env, {
    waitUntil() {},
    passThroughOnException() {}
  });
  const text = await response.text();
  let json;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = null;
  }
  return { status: response.status, headers: response.headers, json, text };
}

const sessionCookie = (response) =>
  response.headers
    .getSetCookie()
    .find((cookie) => cookie.startsWith("__Host-sfk_session=") && !/Max-Age=0/i.test(cookie))
    ?.split(";")[0] || null;

async function insertSession(db, ownerEmail, fields) {
  const token = randomBytes(24).toString("hex");
  const now = new Date().toISOString();
  db.insert("beta_sessions", {
    token_hash: await sha256Hex(token),
    owner_email: ownerEmail,
    created_at: now,
    last_seen_at: now,
    expires_at: new Date(Date.now() + 3_600_000).toISOString(),
    ...fields
  });
  return `__Host-sfk_session=${token}`;
}

test("the access password signs in a founder email and records the sign-in", async () => {
  const { env, db } = makeEnv();
  const login = await call(env, "/api/beta/login", {
    method: "POST",
    body: { email: FOUNDER, inviteCode: ACCESS_PASSWORD }
  });
  assert.equal(login.status, 200, login.text);
  assert.equal(login.json.accessMode, "founder-override");
  const session = await call(env, "/api/beta/session", { cookie: sessionCookie(login) });
  assert.equal(session.status, 200, session.text);
  assert.equal(session.json.ownerEmail, FOUNDER);

  const logged = db.rows("SELECT action, success, actor_email, detail FROM admin_audit_log");
  assert.deepEqual(logged, [{ action: "access-password-sign-in", success: 1, actor_email: FOUNDER, detail: "" }]);
  const activity = db.rows("SELECT owner_email, action FROM workspace_audit_log");
  assert.deepEqual(activity, [{ owner_email: FOUNDER, action: "session.access_password" }]);
});

test("the access password with any other email answers like an unknown invite code and opens no session", async () => {
  const { env, db } = makeEnv();
  const unknown = await call(env, "/api/beta/login", {
    method: "POST",
    body: { email: CUSTOMER, inviteCode: "not-a-real-code-12345" },
    ip: "203.0.113.11"
  });
  const refused = await call(env, "/api/beta/login", {
    method: "POST",
    body: { email: CUSTOMER, inviteCode: ACCESS_PASSWORD },
    ip: "203.0.113.12"
  });
  assert.equal(refused.status, 401);
  assert.equal(refused.status, unknown.status);
  assert.deepEqual(refused.json, unknown.json);
  assert.equal(sessionCookie(refused), null);
  assert.equal(db.rows("SELECT token_hash FROM beta_sessions").length, 0);
  assert.deepEqual(db.rows("SELECT action, success, actor_email, detail FROM admin_audit_log"), [
    { action: "access-password-sign-in", success: 0, actor_email: CUSTOMER, detail: "refused" }
  ]);
});

test("the founder's own email-link sign-in keeps founder access through the founder email hashes", async () => {
  const { env, sent } = makeEnv();
  const requested = await call(env, "/api/access/request", { method: "POST", body: { email: FOUNDER } });
  assert.equal(requested.status, 200, requested.text);
  const token = String(sent[0].text).match(/[?&]access=([A-Za-z0-9_-]+)/)[1];
  const verified = await call(env, "/api/access/verify", { method: "POST", body: { token } });
  assert.equal(verified.status, 200, verified.text);
  const session = await call(env, "/api/beta/session", { cookie: sessionCookie(verified) });
  assert.equal(session.json.accessMode, "founder-override");
});

test("founder-level sessions from the password or admin path end for other emails and stay for the founder", async () => {
  const { env, db } = makeEnv();
  const viaPassword = await insertSession(db, CUSTOMER, {
    access_mode: "founder-override",
    sign_in_method: "invite-code"
  });
  const viaAdmin = await insertSession(db, CUSTOMER, { access_mode: "founder-override", sign_in_method: "founder" });
  const founderOwn = await insertSession(db, FOUNDER, {
    access_mode: "founder-override",
    sign_in_method: "invite-code"
  });
  const ordinary = await insertSession(db, CUSTOMER, { access_mode: "self-serve", sign_in_method: "email-link" });

  for (const cookie of [viaPassword, viaAdmin]) {
    const answer = await call(env, "/api/beta/session", { cookie });
    assert.equal(answer.status, 401, answer.text);
  }
  assert.equal(
    db.rows("SELECT COUNT(*) AS n FROM beta_sessions WHERE owner_email = ? AND revoked_at IS NOT NULL", CUSTOMER)[0].n,
    2
  );
  const founder = await call(env, "/api/beta/session", { cookie: founderOwn });
  assert.equal(founder.status, 200, founder.text);
  assert.equal(founder.json.accessMode, "founder-override");
  const customer = await call(env, "/api/beta/session", { cookie: ordinary });
  assert.equal(customer.status, 200, customer.text);
  assert.equal(customer.json.accessMode, "self-serve");
});

test("an admin support session is short, unlocks nothing extra, is in the account's activity and emails the owner", async () => {
  const { env, db, sent } = makeEnv();
  const started = Date.now();
  const made = await call(env, "/admin/beta-session", {
    method: "POST",
    body: { ownerEmail: CUSTOMER },
    headers: { authorization: `Bearer ${ADMIN_TOKEN}` }
  });
  assert.equal(made.status, 200, made.text);
  assert.equal(made.json.accessMode, "support");
  const minutes = (Date.parse(made.json.expiresAt) - started) / 60_000;
  assert.ok(minutes > 29 && minutes <= 31, `expires in ${minutes} minutes`);
  assert.match(
    made.headers.getSetCookie().find((cookie) => cookie.startsWith("__Host-sfk_session=")),
    /Max-Age=1800/
  );

  const cookie = sessionCookie(made);
  const session = await call(env, "/api/beta/session", { cookie });
  assert.equal(session.status, 200, session.text);
  assert.equal(session.json.accessMode, "support");
  const change = await call(env, "/api/account/email", { method: "POST", cookie, body: { newEmail: "x@example.com" } });
  assert.equal(change.status, 403);

  const activity = db.rows("SELECT owner_email, action, actor FROM workspace_audit_log");
  assert.deepEqual(activity, [{ owner_email: CUSTOMER, action: "support.signed_in", actor: "bearer-admin" }]);
  assert.deepEqual(
    sent.map((message) => message.to),
    [CUSTOMER]
  );
  assert.match(sent[0].subject, /support/i);

  const forFounder = await call(env, "/admin/beta-session", {
    method: "POST",
    body: { ownerEmail: FOUNDER },
    headers: { authorization: `Bearer ${ADMIN_TOKEN}` }
  });
  assert.equal(forFounder.json.accessMode, "founder-override");
});
