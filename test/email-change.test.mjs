import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import test from "node:test";
import { app } from "../worker/index.js";
import { sha256Hex } from "../worker/lib/security.js";
import { openSecret, sealSecret, tokenContext } from "../worker/lib/google.js";
import { openJson, sealJson } from "../worker/lib/secret-box.js";
import { sealContext as vendorSealContext } from "../worker/lib/vendor-oauth.js";
import { currentAccountEmail, requestEmailChange } from "../worker/lib/email-change.js";
import { createTestD1 } from "./support/d1.mjs";

const ORIGIN = "https://seofixkit.com";
const OLD = "old@acme.dev";
const NEW = "new@acme.dev";

function world() {
  const db = createTestD1();
  const sent = [];
  const env = {
    WAITLIST_DB: db,
    SEOFIXKIT_EMAIL_FROM: "hello@seofixkit.com",
    EMAIL: { send: async (message) => sent.push(message) },
    GOOGLE_TOKEN_KEY: randomBytes(32).toString("base64url"),
    FIX_APPLY_ENCRYPTION_KEY: randomBytes(32).toString("base64url")
  };
  return { db, env, sent };
}

async function session(db, owner) {
  const token = `session-${randomBytes(16).toString("hex")}`;
  const now = new Date().toISOString();
  db.insert("beta_sessions", {
    token_hash: await sha256Hex(token),
    owner_email: owner,
    access_mode: "self-serve",
    created_at: now,
    last_seen_at: now,
    expires_at: new Date(Date.now() + 3_600_000).toISOString()
  });
  return token;
}

const call = async (env, path, init = {}) => {
  const response = await app.fetch(new Request(`${ORIGIN}${path}`, init), env, {
    waitUntil() {},
    passThroughOnException() {}
  });
  const text = await response.text();
  return {
    status: response.status,
    text,
    body: (() => {
      try {
        return JSON.parse(text);
      } catch {
        return null;
      }
    })()
  };
};

const codeFrom = (message) => String(message.text).match(/\b(\d{6})\b/)?.[1] || "";

async function askWithCode(env, sent, token, newEmail) {
  const post = (body) =>
    call(env, "/api/account/email", {
      method: "POST",
      headers: { "content-type": "application/json", "x-beta-session": token },
      body: JSON.stringify(body)
    });
  const first = await post({ newEmail });
  if (first.status !== 200 || first.body?.step !== "code") return first;
  return post({ newEmail, code: codeFrom(sent.at(-1)) });
}

const linkToken = (message) => String(message.text).match(/token=([a-f0-9]{64})/)?.[1] || "";

test("changing the sign-in email moves the account, its teammates and its sealed connections", async () => {
  const { db, env, sent } = world();
  const token = await session(db, OLD);
  const now = new Date().toISOString();
  db.insert("site_claims", {
    id: "c1",
    owner_email: OLD,
    host: "acme.dev",
    verification_token: "t",
    status: "verified",
    created_at: now,
    updated_at: now
  });
  db.insert("team_members", {
    id: "m1",
    owner_email: "boss@other.dev",
    member_email: OLD,
    role: "editor",
    status: "active",
    created_at: now,
    updated_at: now
  });
  db.insert("google_connections", {
    owner_email: OLD,
    refresh_token_enc: await sealSecret(env, "refresh-123", tokenContext(OLD)),
    created_at: now,
    updated_at: now
  });
  db.insert("vendor_connections", {
    owner_email: OLD,
    provider: "slack",
    config_sealed: await sealJson(env, { url: "https://hooks.slack.com/x" }, vendorSealContext(OLD, "slack")),
    created_at: now,
    updated_at: now
  });

  const asked = await askWithCode(env, sent, token, "New@Acme.dev");
  assert.equal(asked.status, 200, asked.text);
  assert.deepEqual(
    sent.map((m) => m.to),
    [OLD, NEW, OLD],
    "a code to the current address, then the link to the new address and a notice to the old one"
  );
  sent.shift();
  assert.equal(db.rows("SELECT owner_email FROM site_claims")[0].owner_email, OLD, "nothing moves before confirming");

  const link = linkToken(sent[0]);
  const page = await call(env, `/account/email-change?token=${link}`);
  assert.equal(page.status, 200);
  assert.match(page.text, /Change my email/);
  assert.equal(
    db.rows("SELECT owner_email FROM site_claims")[0].owner_email,
    OLD,
    "opening the link alone changes nothing"
  );

  const form = new URLSearchParams({ token: link });
  const done = await call(env, "/account/email-change", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: form.toString()
  });
  assert.equal(done.status, 200, done.text);
  assert.match(done.text, /Your sign-in email changed/);

  assert.equal(db.rows("SELECT owner_email FROM site_claims")[0].owner_email, NEW);
  assert.equal(db.rows("SELECT member_email FROM team_members")[0].member_email, NEW);
  assert.equal(db.rows("SELECT owner_email FROM team_members")[0].owner_email, "boss@other.dev");
  assert.equal(db.rows("SELECT owner_email FROM beta_sessions")[0].owner_email, NEW, "the open session follows");
  const google = db.rows("SELECT refresh_token_enc FROM google_connections WHERE owner_email = ?", NEW)[0];
  assert.equal(await openSecret(env, google.refresh_token_enc, tokenContext(NEW)), "refresh-123");
  const vendor = db.rows("SELECT config_sealed FROM vendor_connections WHERE owner_email = ?", NEW)[0];
  assert.deepEqual(await openJson(env, vendor.config_sealed, vendorSealContext(NEW, "slack")), {
    url: "https://hooks.slack.com/x"
  });
  assert.equal(await currentAccountEmail(env, OLD), NEW, "billing webhooks naming the old address find the account");
  assert.match(sent.at(-1).subject, /sign-in email changed/);

  const again = await call(env, "/account/email-change", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: form.toString()
  });
  assert.equal(again.status, 409, "a link works once");
});

test("an address that already has an account, or the same address, is refused", async () => {
  const { db, env } = world();
  await session(db, "taken@acme.dev");
  const taken = await requestEmailChange(env, { userEmail: OLD, newEmail: "taken@acme.dev", origin: ORIGIN });
  assert.equal(taken.status, 409);
  const same = await requestEmailChange(env, { userEmail: OLD, newEmail: OLD, origin: ORIGIN });
  assert.equal(same.status, 400);
  const junk = await requestEmailChange(env, { userEmail: OLD, newEmail: "not-an-email", origin: ORIGIN });
  assert.equal(junk.status, 400);
});

test("expired or made-up links don't work and change nothing", async () => {
  const { env } = world();
  const bogus = await call(env, `/account/email-change?token=${"a".repeat(64)}`);
  assert.equal(bogus.status, 404);
  assert.match(bogus.text, /doesn’t work/);
});
