import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import test from "node:test";
import { app } from "../worker/index.js";
import { createTestD1 } from "./support/d1.mjs";

const ORIGIN = "https://seofixkit.com";
const OLD = "old@acme.dev";
const NEW = "new@acme.dev";
const sha256 = (value) => createHash("sha256").update(value).digest("hex");

function world() {
  const db = createTestD1();
  const sent = [];
  const env = {
    WAITLIST_DB: db,
    SEOFIXKIT_EMAIL_FROM: "hello@seofixkit.com",
    EMAIL: { send: async (message) => sent.push(message) }
  };
  return { db, env, sent };
}

function session(db, owner = OLD) {
  const token = randomBytes(24).toString("hex");
  const now = new Date().toISOString();
  db.insert("beta_sessions", {
    token_hash: sha256(token),
    owner_email: owner,
    access_mode: "self-serve",
    created_at: now,
    last_seen_at: now,
    expires_at: new Date(Date.now() + 3_600_000).toISOString()
  });
  return token;
}

async function call(env, path, { method = "GET", body, form, token } = {}) {
  const headers = {};
  if (token) headers.cookie = `sfk_beta_session=${token}`;
  let payload;
  if (form) {
    headers["content-type"] = "application/x-www-form-urlencoded";
    payload = new URLSearchParams(form).toString();
  } else if (body !== undefined) {
    headers["content-type"] = "application/json";
    payload = JSON.stringify(body);
  }
  const response = await app.fetch(new Request(`${ORIGIN}${path}`, { method, headers, body: payload }), env, {
    waitUntil() {},
    passThroughOnException() {}
  });
  const text = await response.text();
  let json = null;
  if (text.startsWith("{")) json = JSON.parse(text);
  return { status: response.status, text, json };
}

const codeIn = (message) => String(message.text).match(/\b(\d{6})\b/)?.[1] || "";
const tokenIn = (message, path) => String(message.text).match(new RegExp(`${path}\\?token=([a-f0-9]{64})`))?.[1] || "";

async function askAndConfirmCode(w, token) {
  const asked = await call(w.env, "/api/account/email", { method: "POST", token, body: { newEmail: NEW } });
  assert.equal(asked.status, 200, asked.text);
  const code = codeIn(w.sent.at(-1));
  const started = await call(w.env, "/api/account/email", { method: "POST", token, body: { newEmail: NEW, code } });
  assert.equal(started.status, 200, started.text);
  const notice = w.sent.find((message) => message.to === OLD && /cancel/i.test(String(message.text)));
  const link = w.sent.find((message) => message.to === NEW);
  return {
    confirm: tokenIn(link, "/account/email-change"),
    cancel: tokenIn(notice, "/account/email-change/cancel")
  };
}

test("an email change starts only after a fresh code sent to the current address", async () => {
  const w = world();
  const token = session(w.db);
  const asked = await call(w.env, "/api/account/email", { method: "POST", token, body: { newEmail: NEW } });
  assert.equal(asked.json.step, "code");
  assert.deepEqual(
    w.sent.map((message) => message.to),
    [OLD],
    "only the current address hears about it"
  );
  const code = codeIn(w.sent[0]);
  assert.match(code, /^\d{6}$/);

  const otherSession = session(w.db);
  const elsewhere = await call(w.env, "/api/account/email", {
    method: "POST",
    token: otherSession,
    body: { newEmail: NEW, code }
  });
  assert.equal(elsewhere.status, 401, "the code works only in the session that asked for it");
  const otherAddress = await call(w.env, "/api/account/email", {
    method: "POST",
    token,
    body: { newEmail: "else@acme.dev", code }
  });
  assert.equal(otherAddress.status, 401, "the code is for one new address");

  const wrong = code === "000000" ? "111111" : "000000";
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const guess = await call(w.env, "/api/account/email", {
      method: "POST",
      token,
      body: { newEmail: NEW, code: wrong }
    });
    assert.equal(guess.status, 401);
  }
  const late = await call(w.env, "/api/account/email", { method: "POST", token, body: { newEmail: NEW, code } });
  assert.equal(late.status, 401, "three wrong tries use the code up");
  assert.equal(w.db.rows("SELECT token_hash FROM email_change_requests").length, 0);

  const { confirm, cancel } = await askAndConfirmCode(w, token);
  assert.ok(confirm && cancel, "a link to the new address and a cancel link to the old one");
  const [event] = w.db.rows("SELECT action, target FROM workspace_audit_log WHERE action = 'email_change.requested'");
  assert.equal(event.target, NEW);
});

test("the cancel link in the notice stops the change and signs out every device", async () => {
  const w = world();
  const token = session(w.db);
  const { confirm, cancel } = await askAndConfirmCode(w, token);

  const page = await call(w.env, `/account/email-change/cancel?token=${cancel}`);
  assert.equal(page.status, 200);
  assert.match(page.text, /Cancel the change/);
  assert.equal(w.db.rows("SELECT cancelled_at FROM email_change_requests")[0].cancelled_at, null, "opening it alone");

  const done = await call(w.env, "/account/email-change/cancel", { method: "POST", form: { token: cancel } });
  assert.equal(done.status, 200, done.text);
  assert.match(done.text, /cancelled/);
  assert.equal((await call(w.env, "/api/beta/session", { token })).status, 401);
  const confirmed = await call(w.env, "/account/email-change", { method: "POST", form: { token: confirm } });
  assert.equal(confirmed.status, 409);
  assert.equal(w.db.rows("SELECT owner_email FROM beta_sessions")[0].owner_email, OLD);
  assert.equal(
    w.db.rows("SELECT COUNT(*) AS n FROM workspace_audit_log WHERE action = 'email_change.cancelled'")[0].n,
    1
  );
});

test("the cancel link expires after 72 hours", async () => {
  const w = world();
  const token = session(w.db);
  const { cancel } = await askAndConfirmCode(w, token);
  const [row] = w.db.rows("SELECT created_at, cancel_expires_at FROM email_change_requests");
  assert.equal(Date.parse(row.cancel_expires_at) - Date.parse(row.created_at), 72 * 3_600_000);
  w.db.exec(`UPDATE email_change_requests SET cancel_expires_at = '2000-01-01T00:00:00.000Z'`);
  const late = await call(w.env, "/account/email-change/cancel", { method: "POST", form: { token: cancel } });
  assert.equal(late.status, 404);
});

test("sign out everywhere cancels a pending email change", async () => {
  const w = world();
  const token = session(w.db);
  const { confirm } = await askAndConfirmCode(w, token);
  const ended = await call(w.env, "/api/account/sessions/revoke-all", { method: "POST", token, body: {} });
  assert.equal(ended.status, 200);
  assert.equal(ended.json.emailChangeCancelled, true);
  const confirmed = await call(w.env, "/account/email-change", { method: "POST", form: { token: confirm } });
  assert.equal(confirmed.status, 409);
  assert.equal(w.db.rows("SELECT owner_email FROM beta_sessions")[0].owner_email, OLD);
});
