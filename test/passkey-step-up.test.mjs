import { generateKeyPairSync, createSign } from "node:crypto";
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

test("adding a second passkey needs a passkey sign-in, and every change is emailed and logged for requiring owners", async () => {
  const { env, db, sent } = makeEnv();
  grantPlan(db, OWNER);
  addMate(db, "mate@example.com");
  addMate(db, "new@example.com");
  const real = await makeAuthenticator();
  const realCookie = await signInByEmail(env, sent, "mate@example.com");
  await call(env, "/api/team/workspace", { method: "POST", body: { owner: "" }, cookie: realCookie });
  assert.equal((await addPasskey(env, realCookie, real)).status, 200, "the first passkey needs no step-up");
  assert.match(sent.at(-1).subject, /New passkey added/);
  const owner = await requireOn(env, sent);

  const link = await signInByEmail(env, sent, "mate@example.com");
  const gated = await call(env, "/api/team/workspace", { method: "POST", body: { owner: OWNER }, cookie: link });
  assert.equal(gated.json.code, "PASSKEY_REQUIRED");
  const refused = await call(env, "/api/passkeys/register/options", { method: "POST", body: {}, cookie: link });
  assert.deepEqual([refused.status, refused.json.code], [403, "PASSKEY_STEP_UP"]);
  const intruder = await makeAuthenticator();
  const forged = await call(env, "/api/passkeys/register", {
    method: "POST",
    body: await intruder.attest("not-issued"),
    cookie: link
  });
  assert.deepEqual([forged.status, forged.json.code], [403, "PASSKEY_STEP_UP"]);

  const strong = (await passkeySignIn(env, real)).cookie;
  await call(env, "/api/team/workspace", { method: "POST", body: { owner: "" }, cookie: strong });
  const second = await makeAuthenticator();
  assert.equal((await addPasskey(env, strong, second)).status, 200, "a passkey session can add another");

  const fresh = await signInByEmail(env, sent, "new@example.com");
  const before = sent.length;
  assert.equal((await addPasskey(env, fresh, await makeAuthenticator())).status, 200);
  const mails = sent.slice(before);
  assert.deepEqual(
    mails.map((mail) => [mail.to, mail.subject]).sort(),
    [
      ["new@example.com", "New passkey added to your SEO Fix Kit account"],
      [OWNER, "new@example.com added a passkey"]
    ].sort(),
    "the teammate and the owner each get one email, sent at the same time, so in either order"
  );

  const log = await call(env, "/api/account/audit-log", { cookie: owner });
  const added = log.json.events.filter((event) => event.action === "passkey.added");
  assert.deepEqual(
    added.map((event) => event.actor).sort(),
    ["mate@example.com", "new@example.com"],
    "the owner sees passkeys their teammates add once the rule is on"
  );
  assert.match(added[0].target, /by teammate/);
});

test("only a Google sign-in from a verified company domain counts as single sign-on", async () => {
  const { env, db, sent } = makeEnv();
  Object.assign(env, SSO_ENV);
  grantPlan(db, OWNER);
  addMate(db, "freelancer@gmail.com");
  addMate(db, "staff@agency.example");
  const now = new Date().toISOString();
  db.insert("sso_domains", {
    domain: "agency.example",
    owner_email: OWNER,
    require_sso: 0,
    verify_token: "t",
    verified_at: now,
    created_at: now,
    updated_at: now
  });
  await requireOn(env, sent);
  const googleSignIn = async (email, hd) => {
    const start = await call2(env, "/api/sso/google/start?returnTo=/beta");
    const location = new URL(start.headers.get("location"));
    const state = location.searchParams.get("state");
    const nonce = location.searchParams.get("nonce");
    const stateCookie = start.headers.getSetCookie()[0].split(";")[0];
    const done = await withProvider(
      () => {
        const at = Math.floor(Date.now() / 1000);
        return idToken({
          iss: "https://accounts.google.com",
          aud: "google-client",
          exp: at + 600,
          iat: at,
          nonce,
          email,
          email_verified: true,
          ...(hd ? { hd } : {})
        });
      },
      () => call2(env, `/api/sso/google/callback?code=c1&state=${state}`, { cookie: stateCookie })
    );
    return done.headers
      .getSetCookie()
      .find((c) => c.startsWith("__Host-sfk_session="))
      ?.split(";")[0];
  };
  const gmail = await googleSignIn("freelancer@gmail.com");
  const refused = await call(env, "/api/team/workspace", { method: "POST", body: { owner: OWNER }, cookie: gmail });
  assert.deepEqual([refused.status, refused.json.code], [403, "PASSKEY_REQUIRED"]);
  const sessions = await call(env, "/api/account/security", { cookie: gmail });
  assert.equal(sessions.json.sessions[0].method, "google");

  const staff = await googleSignIn("staff@agency.example", "agency.example");
  assert.equal(
    (await call(env, "/api/team/workspace", { method: "POST", body: { owner: OWNER }, cookie: staff })).status,
    200
  );
  assert.equal((await call(env, "/api/beta/session", { cookie: staff })).json.ownerEmail, OWNER);
});

async function call2(env, path, { method = "GET", cookie } = {}) {
  const headers = { "cf-connecting-ip": "203.0.113.20" };
  if (cookie) headers.cookie = cookie;
  return worker.fetch(new Request(`${ORIGIN}${path}`, { method, headers, redirect: "manual" }), env, {
    waitUntil() {},
    passThroughOnException() {}
  });
}
const keys = generateKeyPairSync("rsa", { modulusLength: 2048 });
const jwk = { ...keys.publicKey.export({ format: "jwk" }), kid: "test-key", use: "sig", alg: "RS256" };
const b64 = (value) => Buffer.from(JSON.stringify(value)).toString("base64url");

function idToken(claims, { kid = "test-key" } = {}) {
  const head = `${b64({ alg: "RS256", kid, typ: "JWT" })}.${b64(claims)}`;
  const signature = createSign("RSA-SHA256").update(head).sign(keys.privateKey).toString("base64url");
  return `${head}.${signature}`;
}

const SSO_ENV = {
  GOOGLE_SSO_CLIENT_ID: "google-client",
  GOOGLE_SSO_CLIENT_SECRET: "google-secret",
  MICROSOFT_SSO_CLIENT_ID: "ms-client",
  MICROSOFT_SSO_CLIENT_SECRET: "ms-secret"
};

async function withProvider(tokenFor, run) {
  const original = globalThis.fetch;
  globalThis.fetch = async (input, init = {}) => {
    const url = String(input);
    if (/certs$|discovery\/v2\.0\/keys$/.test(url)) return Response.json({ keys: [jwk] });
    if (/oauth2\.googleapis\.com\/token|oauth2\/v2\.0\/token/.test(url)) {
      return Response.json({ id_token: tokenFor(new URLSearchParams(String(init.body))) });
    }
    return original(input, init);
  };
  try {
    return await run();
  } finally {
    globalThis.fetch = original;
  }
}
