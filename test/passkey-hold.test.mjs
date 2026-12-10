import assert from "node:assert/strict";
import test from "node:test";
import worker from "../worker/index.js";
import { bytesToB64url } from "../worker/lib/passkeys.js";
import { createTestD1 } from "./support/d1.mjs";

const ORIGIN = "https://seofixkit.test";
const RP_ID = "seofixkit.test";
const OWNER = "owner@example.com";

const encoder = new TextEncoder();
const sha256 = async (bytes) => new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
const concat = (...parts) => {
  const out = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
};
const uint32 = (value) => new Uint8Array([value >>> 24, (value >>> 16) & 255, (value >>> 8) & 255, value & 255]);

function rawToDer(raw) {
  const integer = (bytes) => {
    let start = 0;
    while (start < bytes.length - 1 && bytes[start] === 0) start += 1;
    const trimmed = bytes.slice(start);
    const body = trimmed[0] & 0x80 ? concat(new Uint8Array([0]), trimmed) : trimmed;
    return concat(new Uint8Array([0x02, body.length]), body);
  };
  const sequence = concat(integer(raw.slice(0, 32)), integer(raw.slice(32)));
  return concat(new Uint8Array([0x30, sequence.length]), sequence);
}

async function makeAuthenticator() {
  const keys = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
  const credentialId = crypto.getRandomValues(new Uint8Array(32));
  const spki = new Uint8Array(await crypto.subtle.exportKey("spki", keys.publicKey));
  let counter = 0;
  return {
    id: bytesToB64url(credentialId),
    async attest(challenge, { origin = ORIGIN, rpId = RP_ID } = {}) {
      const clientDataJSON = encoder.encode(JSON.stringify({ type: "webauthn.create", challenge, origin }));
      const authenticatorData = concat(
        await sha256(encoder.encode(rpId)),
        new Uint8Array([0x45]),
        uint32(0),
        new Uint8Array(16),
        new Uint8Array([0, credentialId.length]),
        credentialId,
        new Uint8Array([0xa0])
      );
      return {
        id: bytesToB64url(credentialId),
        rawId: bytesToB64url(credentialId),
        clientDataJSON: bytesToB64url(clientDataJSON),
        authenticatorData: bytesToB64url(authenticatorData),
        publicKey: bytesToB64url(spki),
        publicKeyAlgorithm: -7,
        transports: ["internal", "hybrid"],
        name: "Laptop"
      };
    },
    async assert(challenge, { origin = ORIGIN, rpId = RP_ID, count } = {}) {
      counter = count ?? counter + 1;
      const clientDataJSON = encoder.encode(JSON.stringify({ type: "webauthn.get", challenge, origin }));
      const authenticatorData = concat(await sha256(encoder.encode(rpId)), new Uint8Array([0x05]), uint32(counter));
      const signed = concat(authenticatorData, await sha256(clientDataJSON));
      const raw = new Uint8Array(await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, keys.privateKey, signed));
      return {
        id: bytesToB64url(credentialId),
        clientDataJSON: bytesToB64url(clientDataJSON),
        authenticatorData: bytesToB64url(authenticatorData),
        signature: bytesToB64url(rawToDer(raw))
      };
    }
  };
}

function makeEnv() {
  const sent = [];
  const env = {
    WAITLIST_DB: createTestD1(),
    SEOFIXKIT_EMAIL_FROM: "SEO Fix Kit <support@seofixkit.com>",
    EMAIL: { send: async (message) => sent.push(message) }
  };
  return { env, db: env.WAITLIST_DB, sent };
}

async function call(env, path, { method = "GET", body, cookie } = {}) {
  const headers = {
    "cf-connecting-ip": "203.0.113.7",
    "cf-ipcountry": "DE",
    "user-agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) AppleWebKit/605.1.15 Version/18.0 Safari/605.1.15"
  };
  if (body !== undefined) headers["content-type"] = "application/json";
  if (cookie) headers.cookie = cookie;
  const response = await worker.fetch(
    new Request(`${ORIGIN}${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) }),
    env,
    { waitUntil() {}, passThroughOnException() {} }
  );
  const text = await response.text();
  const cookieHeader = response.headers
    .getSetCookie()
    .find((value) => value.startsWith("__Host-sfk_session=") && !/Max-Age=0/i.test(value));
  return {
    status: response.status,
    json: text ? JSON.parse(text) : null,
    cookie: cookieHeader?.split(";")[0] || "",
    cleared: response.headers.getSetCookie().some((value) => /Max-Age=0/i.test(value))
  };
}

async function signInByEmail(env, sent, email = OWNER) {
  await call(env, "/api/access/request", { method: "POST", body: { email } });
  const token = String(sent.at(-1).text).match(/[?&]access=([A-Za-z0-9_-]+)/)[1];
  return (await call(env, "/api/access/verify", { method: "POST", body: { token } })).cookie;
}

async function addPasskey(env, cookie, authenticator) {
  const options = await call(env, "/api/passkeys/register/options", { method: "POST", body: {}, cookie });
  assert.equal(options.status, 200);
  assert.equal(options.json.options.rp.id, RP_ID);
  return call(env, "/api/passkeys/register", {
    method: "POST",
    body: await authenticator.attest(options.json.options.challenge),
    cookie
  });
}

async function passkeySignIn(env, authenticator, overrides) {
  const options = await call(env, "/api/passkeys/login/options", { method: "POST", body: {} });
  return call(env, "/api/passkeys/login", {
    method: "POST",
    body: await authenticator.assert(options.json.options.challenge, overrides)
  });
}

function grantPlan(db, email) {
  const now = new Date().toISOString();
  db.insert("offer_entitlements", {
    id: `ent-${email}`,
    owner_email: email,
    offer_key: "agency_workspace",
    status: "active",
    source: "dodo_subscription",
    provider: "dodo",
    created_at: now,
    updated_at: now
  });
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
async function requireOn(env, sent) {
  const owner = await signInByEmail(env, sent, OWNER);
  const on = await call(env, "/api/account/team-sign-in", {
    method: "PUT",
    body: { requirePasskey: true },
    cookie: owner
  });
  assert.equal(on.json.requirePasskey, true);
  return owner;
}

const enter = async (env, cookie) => {
  const switched = await call(env, "/api/team/workspace", { method: "POST", body: { owner: OWNER }, cookie });
  const me = await call(env, "/api/beta/session", { cookie });
  return { status: switched.status, code: switched.json?.code, inside: me.json?.ownerEmail };
};

const remove = (env, cookie, id) => call(env, `/api/passkeys/${encodeURIComponent(id)}`, { method: "DELETE", cookie });

test("a passkey added after an email-link sign-in waits for the owner before it opens the workspace", async () => {
  const { env, db, sent } = makeEnv();
  grantPlan(db, OWNER);
  addMate(db, "mate@example.com");
  const real = await makeAuthenticator();
  const first = await signInByEmail(env, sent, "mate@example.com");
  await call(env, "/api/team/workspace", { method: "POST", body: { owner: "" }, cookie: first });
  assert.equal((await addPasskey(env, first, real)).status, 200);
  const owner = await requireOn(env, sent);

  const link = await signInByEmail(env, sent, "mate@example.com");
  const before = sent.length;
  const old = (await call(env, "/api/account/security", { cookie: link })).json.passkeys[0].id;
  assert.equal((await remove(env, link, old)).status, 200, "a lost passkey can still be removed");
  const fresh = await makeAuthenticator();
  const added = await addPasskey(env, link, fresh);
  assert.equal(added.status, 200);
  assert.ok(added.json.passkey.heldUntil, "the new passkey is held");
  const toOwner = sent
    .slice(before)
    .filter((mail) => mail.to === OWNER)
    .map((mail) => mail.subject);
  assert.deepEqual(toOwner, ["mate@example.com removed a passkey", "mate@example.com added a passkey"]);

  const signedIn = (await passkeySignIn(env, fresh)).cookie;
  const held = await enter(env, signedIn);
  assert.deepEqual([held.status, held.code, held.inside], [403, "PASSKEY_REQUIRED", "mate@example.com"]);
  const list = await call(env, "/api/team/workspaces", { cookie: signedIn });
  assert.equal(list.json.passkeyHeld, true);
  const more = await call(env, "/api/passkeys/register/options", { method: "POST", body: {}, cookie: signedIn });
  assert.equal(more.json.code, "PASSKEY_STEP_UP", "a held passkey can't vouch for another one");

  const panel = await call(env, "/api/account/team-sign-in", { cookie: owner });
  assert.equal(panel.json.withPasskey, 0, "a held passkey doesn't count yet");
  assert.deepEqual(
    panel.json.heldPasskeys.map((item) => item.email),
    ["mate@example.com"]
  );
  const mateTries = await call(env, `/api/account/team-sign-in/passkeys/${encodeURIComponent(fresh.id)}`, {
    method: "POST",
    body: { decision: "approve" },
    cookie: signedIn
  });
  assert.notEqual(mateTries.status, 200, "a teammate can't approve their own passkey");
  const approved = await call(env, `/api/account/team-sign-in/passkeys/${encodeURIComponent(fresh.id)}`, {
    method: "POST",
    body: { decision: "approve" },
    cookie: owner
  });
  assert.deepEqual([approved.status, approved.json.heldPasskeys.length, approved.json.withPasskey], [200, 0, 1]);
  assert.equal((await enter(env, signedIn)).inside, OWNER);
  const log = await call(env, "/api/account/audit-log", { cookie: owner });
  assert.ok(log.json.events.some((event) => event.action === "passkey.approved"));
});

test("an owner can block a held passkey, and the hold ends by itself after 24 hours", async () => {
  const { env, db, sent } = makeEnv();
  grantPlan(db, OWNER);
  addMate(db, "mate@example.com");
  const owner = await requireOn(env, sent);
  const link = await signInByEmail(env, sent, "mate@example.com");
  const key = await makeAuthenticator();
  assert.ok((await addPasskey(env, link, key)).json.passkey.heldUntil);
  const session = (await passkeySignIn(env, key)).cookie;
  const blocked = await call(env, `/api/account/team-sign-in/passkeys/${encodeURIComponent(key.id)}`, {
    method: "POST",
    body: { decision: "block" },
    cookie: owner
  });
  assert.equal(blocked.status, 200);
  assert.equal((await call(env, "/api/beta/session", { cookie: session })).status, 401, "its session ends");
  assert.equal((await passkeySignIn(env, key)).status, 401, "the passkey is gone");
  assert.match(sent.at(-1).subject, /passkey was removed/);

  const later = await makeAuthenticator();
  assert.ok((await addPasskey(env, link, later)).json.passkey.heldUntil);
  db.prepare(`UPDATE passkeys SET held_until = ? WHERE credential_id = ?`)
    .bind(new Date(Date.now() - 1000).toISOString(), later.id)
    .run();
  assert.equal((await enter(env, (await passkeySignIn(env, later)).cookie)).inside, OWNER);
});

test("removing a passkey signs out the sessions it started, and the alert says to sign out other sessions", async () => {
  const { env, db, sent } = makeEnv();
  grantPlan(db, OWNER);
  addMate(db, "mate@example.com");
  const link = await signInByEmail(env, sent, "mate@example.com");
  await call(env, "/api/team/workspace", { method: "POST", body: { owner: "" }, cookie: link });
  const key = await makeAuthenticator();
  assert.equal((await addPasskey(env, link, key)).status, 200);
  assert.match(sent.at(-1).text, /sign out your other sessions/);
  await requireOn(env, sent);
  const viaKey = (await passkeySignIn(env, key)).cookie;
  assert.equal((await enter(env, viaKey)).inside, OWNER);
  const real = await signInByEmail(env, sent, "mate@example.com");
  assert.equal((await remove(env, real, key.id)).status, 200);
  assert.equal((await call(env, "/api/beta/session", { cookie: viaKey })).status, 401);
  assert.equal((await call(env, "/api/beta/session", { cookie: real })).status, 200, "other sessions stay");
});
