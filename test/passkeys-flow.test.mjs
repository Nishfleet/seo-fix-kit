import assert from "node:assert/strict";
import test from "node:test";
import fc from "fast-check";
import worker from "../worker/index.js";
import { bytesToB64url, derToRawEcdsa } from "../worker/lib/passkeys.js";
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

test("a passkey added after an email sign-in signs the owner in, once per challenge", async () => {
  const { env, db, sent } = makeEnv();
  const cookie = await signInByEmail(env, sent);
  const key = await makeAuthenticator();

  const added = await addPasskey(env, cookie, key);
  assert.equal(added.status, 200, JSON.stringify(added.json));
  assert.equal(added.json.passkey.name, "Laptop");

  const options = await call(env, "/api/passkeys/login/options", { method: "POST", body: {} });
  const assertion = await key.assert(options.json.options.challenge);
  const signedIn = await call(env, "/api/passkeys/login", { method: "POST", body: assertion });
  assert.equal(signedIn.status, 200, JSON.stringify(signedIn.json));
  assert.equal(signedIn.json.ownerEmail, OWNER);
  assert.ok(signedIn.cookie);

  const replay = await call(env, "/api/passkeys/login", { method: "POST", body: assertion });
  assert.equal(replay.status, 400);
  assert.equal(replay.cookie, "");

  const security = await call(env, "/api/account/security", { cookie: signedIn.cookie });
  assert.equal(security.json.passkeys.length, 1);
  const current = security.json.sessions.find((session) => session.current);
  assert.deepEqual(
    { method: current.method, country: current.country, device: current.device },
    { method: "passkey", country: "DE", device: "Safari on macOS" }
  );
  assert.equal(db.rows("SELECT sign_count FROM passkeys")[0].sign_count, 1);
});

test("passkey sign-in refuses other sites, forged signatures and cloned counters", async () => {
  const { env, sent } = makeEnv();
  const cookie = await signInByEmail(env, sent);
  const key = await makeAuthenticator();
  await addPasskey(env, cookie, key);

  assert.equal((await passkeySignIn(env, key, { origin: "https://evil.test" })).status, 401);
  assert.equal((await passkeySignIn(env, key, { rpId: "evil.test" })).status, 401);
  assert.equal((await passkeySignIn(env, await makeAuthenticator())).status, 401);
  assert.equal((await passkeySignIn(env, key, { count: 5 })).status, 200);
  const cloned = await passkeySignIn(env, key, { count: 5 });
  assert.equal(cloned.status, 401);
  assert.match(cloned.json.error, /copied/);

  const options = await call(env, "/api/passkeys/login/options", { method: "POST", body: {} });
  const forged = await key.assert(options.json.options.challenge, { count: 9 });
  const tampered = Uint8Array.from(atob(forged.authenticatorData.replace(/-/g, "+").replace(/_/g, "/")), (c) =>
    c.charCodeAt(0)
  );
  tampered[36] ^= 1;
  const result = await call(env, "/api/passkeys/login", {
    method: "POST",
    body: { ...forged, authenticatorData: bytesToB64url(tampered) }
  });
  assert.equal(result.status, 401);
});

test("registration rejects a response for another site, and owners only manage their own passkeys", async () => {
  const { env, sent } = makeEnv();
  const cookie = await signInByEmail(env, sent);
  const key = await makeAuthenticator();
  const options = await call(env, "/api/passkeys/register/options", { method: "POST", body: {}, cookie });
  const wrongSite = await call(env, "/api/passkeys/register", {
    method: "POST",
    body: await key.attest(options.json.options.challenge, { rpId: "evil.test" }),
    cookie
  });
  assert.equal(wrongSite.status, 400);
  assert.equal((await addPasskey(env, cookie, key)).status, 200);

  const intruder = await signInByEmail(env, sent, "intruder@example.com");
  const id = encodeURIComponent(key.id);
  assert.equal((await call(env, `/api/passkeys/${id}`, { method: "DELETE", cookie: intruder })).status, 404);
  assert.equal(
    (await call(env, `/api/passkeys/${id}`, { method: "PATCH", body: { name: "Mine" }, cookie: intruder })).status,
    404
  );
  assert.equal(
    (await call(env, `/api/passkeys/${id}`, { method: "PATCH", body: { name: "Phone" }, cookie })).status,
    200
  );
  assert.equal((await call(env, `/api/passkeys/${id}`, { method: "DELETE", cookie })).status, 200);
  assert.equal((await passkeySignIn(env, key)).status, 401);
});

async function extraSession(db, email = OWNER) {
  const token = bytesToB64url(crypto.getRandomValues(new Uint8Array(24)));
  const tokenHash = [...(await sha256(encoder.encode(token)))].map((b) => b.toString(16).padStart(2, "0")).join("");
  const now = new Date().toISOString();
  db.insert("beta_sessions", {
    token_hash: tokenHash,
    owner_email: email,
    access_mode: "self-serve",
    created_at: now,
    last_seen_at: now,
    expires_at: new Date(Date.now() + 3_600_000).toISOString()
  });
  return `__Host-sfk_session=${token}`;
}

test("sign out everywhere ends every session, or every other one", async () => {
  const { env, db, sent } = makeEnv();
  const first = await signInByEmail(env, sent);
  const second = await extraSession(db);
  const third = await extraSession(db);
  const stranger = await extraSession(db, "someone@example.com");

  const others = await call(env, "/api/account/sessions/revoke-all", {
    method: "POST",
    body: { includeThisDevice: false },
    cookie: first
  });
  assert.equal(others.json.revoked, 2);
  assert.equal(others.cleared, false);
  assert.equal((await call(env, "/api/beta/session", { cookie: second })).status, 401);
  assert.equal((await call(env, "/api/beta/session", { cookie: first })).status, 200);

  const fourth = await extraSession(db);
  const list = await call(env, "/api/account/security", { cookie: first });
  assert.equal(list.json.sessions.length, 2);
  const other = list.json.sessions.find((session) => !session.current);
  const revoked = await call(env, "/api/account/sessions/revoke", {
    method: "POST",
    body: { id: other.id },
    cookie: first
  });
  assert.equal(revoked.json.signedOut, false);
  assert.equal((await call(env, "/api/beta/session", { cookie: fourth })).status, 401);

  const everywhere = await call(env, "/api/account/sessions/revoke-all", { method: "POST", body: {}, cookie: first });
  assert.equal(everywhere.cleared, true);
  for (const cookie of [first, third]) assert.equal((await call(env, "/api/beta/session", { cookie })).status, 401);
  assert.equal((await call(env, "/api/beta/session", { cookie: stranger })).status, 200);
});

test("deleting the account removes its passkeys", async () => {
  const { env, db, sent } = makeEnv();
  const cookie = await signInByEmail(env, sent);
  await addPasskey(env, cookie, await makeAuthenticator());
  const deleted = await call(env, "/api/account/delete", { method: "POST", body: { confirmEmail: OWNER }, cookie });
  assert.equal(deleted.status, 200, JSON.stringify(deleted.json));
  assert.equal(db.rows("SELECT * FROM passkeys").length, 0);
});

test("property: DER ECDSA signatures convert to the 64-byte form WebCrypto verifies", () => {
  fc.assert(
    fc.property(fc.uint8Array({ minLength: 64, maxLength: 64 }), (raw) => {
      const back = derToRawEcdsa(rawToDer(raw));
      return back.length === 64 && back.every((byte, index) => byte === raw[index]);
    })
  );
});
