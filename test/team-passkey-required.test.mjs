import assert from "node:assert/strict";
import test from "node:test";
import worker from "../worker/index.js";
import { sha256Hex } from "../worker/lib/security.js";
import { createTestD1 } from "./support/d1.mjs";

const ORIGIN = "https://seofixkit.test";
const OWNER = "owner@example.com";

async function session(db, email, method = "email-link") {
  const token = `session-${crypto.randomUUID()}`;
  const now = new Date().toISOString();
  db.insert("beta_sessions", {
    token_hash: await sha256Hex(token),
    owner_email: email,
    access_mode: "self-serve",
    sign_in_method: method,
    created_at: now,
    last_seen_at: now,
    expires_at: new Date(Date.now() + 3_600_000).toISOString()
  });
  return `__Host-sfk_session=${token}`;
}

async function call(env, path, { method = "GET", body, cookie } = {}) {
  const headers = { "cf-connecting-ip": "203.0.113.9" };
  if (cookie) headers.cookie = cookie;
  if (body !== undefined) headers["content-type"] = "application/json";
  const init = { method, headers, ...(body === undefined ? {} : { body: JSON.stringify(body) }) };
  const response = await worker.fetch(new Request(`${ORIGIN}${path}`, init), env, {
    waitUntil() {},
    passThroughOnException() {}
  });
  const text = await response.text();
  return { status: response.status, json: text ? JSON.parse(text) : null };
}

function addMate(db, email) {
  const now = new Date().toISOString();
  db.insert("team_members", {
    id: crypto.randomUUID(),
    owner_email: OWNER,
    member_email: email,
    role: "editor",
    status: "active",
    created_at: now,
    updated_at: now
  });
}

const enter = (env, cookie) => call(env, "/api/team/workspace", { method: "POST", body: { owner: OWNER }, cookie });

test("an owner can require teammates to sign in with a passkey or SSO before opening the workspace", async () => {
  const env = { WAITLIST_DB: createTestD1() };
  const db = env.WAITLIST_DB;
  const owner = await session(db, OWNER);
  addMate(db, "link@example.com");
  addMate(db, "key@example.com");
  addMate(db, "sso@example.com");
  db.insert("passkeys", {
    credential_id: "cred-1",
    owner_email: "key@example.com",
    public_key: "x",
    algorithm: -7,
    created_at: new Date().toISOString()
  });
  const link = await session(db, "link@example.com");
  const key = await session(db, "key@example.com", "passkey");
  const sso = await session(db, "sso@example.com", "sso");
  for (const cookie of [link, key, sso]) assert.equal((await enter(env, cookie)).status, 200);

  const before = await call(env, "/api/account/team-sign-in", { cookie: owner });
  assert.deepEqual(
    [before.status, before.json.requirePasskey, before.json.teammates, before.json.withPasskey],
    [200, false, 3, 1]
  );
  assert.deepEqual(before.json.withoutPasskey, ["link@example.com", "sso@example.com"]);

  const mateTries = await call(env, "/api/account/team-sign-in", {
    method: "PUT",
    body: { requirePasskey: true },
    cookie: key
  });
  assert.equal(mateTries.status, 403, "only the owner changes the rule");

  const on = await call(env, "/api/account/team-sign-in", {
    method: "PUT",
    body: { requirePasskey: true },
    cookie: owner
  });
  assert.deepEqual([on.status, on.json.requirePasskey], [200, true]);

  const bumped = await call(env, "/api/beta/session", { cookie: link });
  assert.equal(bumped.status, 200);
  assert.equal(bumped.json.ownerEmail, "link@example.com", "an email-link session falls back to its own workspace");
  const list = await call(env, "/api/team/workspaces", { cookie: link });
  assert.equal(list.json.passkeyRequiredBy, undefined, "the fallback was already recorded on the session");
  assert.equal(list.json.workspaces.find((item) => item.owner === OWNER).needsPasskey, true);
  const back = await enter(env, link);
  assert.deepEqual([back.status, back.json.code], [403, "PASSKEY_REQUIRED"]);
  assert.match(back.json.error, /passkey/);
  assert.equal(
    (await call(env, "/api/passkeys/register/options", { method: "POST", body: {}, cookie: link })).status,
    200,
    "the teammate can still add a passkey on their own account"
  );

  for (const cookie of [key, sso]) {
    const kept = await call(env, "/api/beta/session", { cookie });
    assert.equal(kept.json.ownerEmail, OWNER, "passkey and SSO sessions keep the workspace");
    const mine = await call(env, "/api/team/workspaces", { cookie });
    assert.equal(mine.json.workspaces.find((item) => item.owner === OWNER).needsPasskey, undefined);
  }
  assert.equal(
    (await call(env, "/api/beta/session", { cookie: owner })).json.ownerEmail,
    OWNER,
    "the owner is never locked out"
  );

  const off = await call(env, "/api/account/team-sign-in", {
    method: "PUT",
    body: { requirePasskey: false },
    cookie: owner
  });
  assert.equal(off.json.requirePasskey, false);
  assert.equal((await enter(env, link)).status, 200);

  const log = await call(env, "/api/account/audit-log", { cookie: owner });
  const changes = log.json.events.filter((event) => event.action === "team_sign_in.changed");
  assert.equal(changes.length, 2);
});
