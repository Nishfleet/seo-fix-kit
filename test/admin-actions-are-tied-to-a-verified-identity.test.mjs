import assert from "node:assert/strict";
import { createHash, generateKeyPairSync, createSign } from "node:crypto";
import test from "node:test";
import { app } from "../worker/index.js";
import { createTestD1 } from "./support/d1.mjs";

const ctx = { waitUntil() {}, passThroughOnException() {} };
const FOUNDER = "owner@founder.example";
const CUSTOMER = "someone@customer.example";
const TEAM = "fleet.cloudflareaccess.com";
const AUD = "admin-app-aud";
const sha = (value) => createHash("sha256").update(value).digest("hex");
const later = (hours) => new Date(Date.now() + hours * 3_600_000).toISOString();

function world(extraEnv = {}) {
  const db = createTestD1();
  const env = {
    WAITLIST_DB: db,
    ADMIN_EXPORT_TOKEN: "admin-token",
    FOUNDER_EMAIL_HASHES: sha(FOUNDER),
    ...extraEnv
  };
  const call = (method, path, { body, headers = {} } = {}) =>
    app.fetch(
      new Request(`https://seofixkit.com${path}`, {
        method,
        headers: {
          origin: "https://seofixkit.com",
          "cf-connecting-ip": "203.0.113.9",
          ...(body ? { "content-type": "application/json" } : {}),
          ...headers
        },
        body: body ? JSON.stringify(body) : undefined
      }),
      env,
      ctx
    );
  const signedIn = (email, method) => {
    const token = `session-${email}-${method}`;
    db.seed("beta_sessions", {
      token_hash: sha(token),
      owner_email: email,
      access_mode: "founder-override",
      sign_in_method: method,
      created_at: new Date().toISOString(),
      expires_at: later(24),
      last_seen_at: new Date().toISOString()
    });
    return { cookie: `__Host-sfk_session=${token}` };
  };
  const unlock = async (headers = {}, body = {}) => {
    const response = await call("POST", "/admin/session", { body: { token: "admin-token", ...body }, headers });
    const cookie = (response.headers.get("set-cookie") || "").split(";")[0];
    return { response, body: await response.json(), cookie };
  };
  const audit = () => db.sqlite.prepare("SELECT * FROM admin_audit_log ORDER BY created_at").all();
  return { db, env, call, signedIn, unlock, audit };
}

function accessKeys() {
  const { publicKey, privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const jwk = { ...publicKey.export({ format: "jwk" }), kid: "key-1", alg: "RS256", use: "sig" };
  const b64 = (value) => Buffer.from(JSON.stringify(value)).toString("base64url");
  const sign = (claims, kid = "key-1") => {
    const head = b64({ alg: "RS256", kid, typ: "JWT" });
    const body = b64(claims);
    const signature = createSign("RSA-SHA256").update(`${head}.${body}`).sign(privateKey).toString("base64url");
    return `${head}.${body}.${signature}`;
  };
  return { jwk, sign };
}

function serveCerts(keys) {
  const original = globalThis.fetch;
  globalThis.fetch = async (input, init) => {
    const url = typeof input === "string" ? input : input.url;
    if (url === `https://${TEAM}/cdn-cgi/access/certs`) return Response.json({ keys });
    return original(input, init);
  };
  return () => {
    globalThis.fetch = original;
  };
}

test("an admin who unlocks while signed in to the founder account with a passkey is recorded by that account", async () => {
  const { signedIn, unlock, call, audit } = world();
  const { response, body, cookie } = await unlock(signedIn(FOUNDER, "passkey"), { email: "someone-else@x.example" });
  assert.equal(response.status, 200);
  assert.equal(body.actorEmail, FOUNDER);
  assert.equal(body.verifiedBy, "account-sign-in");
  const summary = await (await call("GET", "/admin/summary", { headers: { cookie } })).json();
  assert.deepEqual(summary.admin, { actorEmail: FOUNDER, verifiedBy: "account-sign-in" });
  const rows = audit().filter((row) => row.action === "view-summary");
  assert.equal(rows.at(-1).actor_email, FOUNDER);
  assert.equal(rows.at(-1).actor_verified_by, "account-sign-in");
  const unlocked = audit().find((row) => row.action === "create-admin-session");
  assert.match(
    unlocked.detail,
    /claimed someone-else@x\.example/,
    "a claimed name is kept as a claim, not as the actor"
  );
});

test("a typed email or a forged Access email header never becomes the audit actor", async () => {
  const { unlock, audit } = world();
  const { response, body } = await unlock({ "cf-access-authenticated-user-email": FOUNDER }, { email: FOUNDER });
  assert.equal(response.status, 200, "the token alone still opens admin until verified identity is required");
  assert.equal(body.actorEmail, "unverified-admin");
  assert.equal(body.verifiedBy, "");
  const row = audit().find((entry) => entry.action === "create-admin-session");
  assert.equal(row.actor_email, "unverified-admin");
  assert.equal(row.actor_verified_by, "");
});

test("sessions the admin token can make for itself, or a customer's own session, don't count as a verified admin", async () => {
  for (const [email, method] of [
    [FOUNDER, "founder"],
    [FOUNDER, "invite-code"],
    [FOUNDER, "support"],
    [CUSTOMER, "passkey"]
  ]) {
    const { signedIn, unlock } = world();
    const { body } = await unlock(signedIn(email, method));
    assert.equal(body.verifiedBy, "", `${email} via ${method}`);
    assert.equal(body.actorEmail, "unverified-admin", `${email} via ${method}`);
  }
});

test("once verified identity is required, the token alone is refused and a signed-in founder still gets in", async () => {
  const { signedIn, unlock, call } = world({ ADMIN_REQUIRE_VERIFIED_IDENTITY: "1" });
  const bare = await unlock();
  assert.equal(bare.response.status, 403);
  assert.equal(bare.body.code, "ADMIN_IDENTITY_REQUIRED");
  assert.equal(bare.cookie, "", "no admin session is made");
  const bearer = await call("GET", "/admin/summary", { headers: { authorization: "Bearer admin-token" } });
  assert.equal(bearer.status, 403);
  assert.equal((await bearer.json()).code, "ADMIN_IDENTITY_REQUIRED");
  const wrong = await call("GET", "/admin/summary", { headers: { authorization: "Bearer nope" } });
  assert.equal(wrong.status, 401, "a wrong token still reads as unauthorized");
  const founder = await unlock(signedIn(FOUNDER, "email-link"));
  assert.equal(founder.response.status, 200);
  const summary = await call("GET", "/admin/summary", { headers: { cookie: founder.cookie } });
  assert.equal(summary.status, 200);
});

test("an admin session made before identity was required stops working once it is", async () => {
  const before = world();
  const { cookie } = await before.unlock();
  before.env.ADMIN_REQUIRE_VERIFIED_IDENTITY = "1";
  const response = await before.call("GET", "/admin/summary", { headers: { cookie } });
  assert.equal(response.status, 403);
});

test("a valid Cloudflare Access token for the founder verifies the admin, and a bad one doesn't", async () => {
  const { jwk, sign } = accessKeys();
  const restore = serveCerts([jwk]);
  try {
    const { call } = world({ CF_ACCESS_TEAM_DOMAIN: TEAM, CF_ACCESS_AUD: AUD, ADMIN_REQUIRE_VERIFIED_IDENTITY: "1" });
    const now = Math.floor(Date.now() / 1000);
    const good = { aud: [AUD], iss: `https://${TEAM}`, email: FOUNDER, exp: now + 600, iat: now };
    const ask = (jwt) =>
      call("GET", "/admin/summary", {
        headers: { authorization: "Bearer admin-token", "cf-access-jwt-assertion": jwt }
      });
    const ok = await ask(sign(good));
    assert.equal(ok.status, 200);
    assert.deepEqual((await ok.json()).admin, { actorEmail: FOUNDER, verifiedBy: "access" });
    for (const [label, jwt] of [
      ["expired", sign({ ...good, exp: now - 10 })],
      ["other audience", sign({ ...good, aud: ["other"] })],
      ["other issuer", sign({ ...good, iss: "https://evil.cloudflareaccess.com" })],
      ["not an admin", sign({ ...good, email: CUSTOMER })],
      ["unknown key", sign(good, "key-2")],
      [
        "tampered",
        sign(good).replace(
          /\.[^.]+\./,
          `.${Buffer.from(JSON.stringify({ ...good, email: FOUNDER.toUpperCase() })).toString("base64url")}.`
        )
      ]
    ]) {
      const response = await ask(jwt);
      assert.equal(response.status, 403, label);
    }
  } finally {
    restore();
  }
});
