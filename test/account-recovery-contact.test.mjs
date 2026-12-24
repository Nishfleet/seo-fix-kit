import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import test from "node:test";
import { app } from "../worker/index.js";
import { sendRecoveryReadyEmails } from "../worker/lib/account-recovery.js";
import { createTestD1 } from "./support/d1.mjs";

const ORIGIN = "https://seofixkit.com";
const OWNER = "owner@acme.dev";
const CONTACT = "backup@gmail.example";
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

function session(db, owner = OWNER, accessMode = "self-serve") {
  const token = randomBytes(24).toString("hex");
  const now = new Date().toISOString();
  db.insert("beta_sessions", {
    token_hash: sha256(token),
    owner_email: owner,
    access_mode: accessMode,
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
  return { status: response.status, text, json: text.startsWith("{") ? JSON.parse(text) : null };
}

const tokenIn = (message, path) =>
  String(message?.text || "").match(new RegExp(`${path}\\?token=([a-f0-9]{64})`))?.[1] || "";
const lastTo = (w, to) => w.sent.filter((message) => message.to === to).at(-1);
const actions = (w, owner = OWNER) =>
  w.db
    .rows(`SELECT action FROM workspace_audit_log WHERE owner_email = '${owner}' ORDER BY created_at`)
    .map((row) => row.action);

async function withActiveContact(w) {
  const token = session(w.db);
  const invited = await call(w.env, "/api/account/recovery/contact", {
    method: "PUT",
    token,
    body: { email: CONTACT }
  });
  assert.equal(invited.status, 200, invited.text);
  const accept = tokenIn(lastTo(w, CONTACT), "/account/recovery/accept");
  const accepted = await call(w.env, "/account/recovery/accept", { method: "POST", form: { token: accept } });
  assert.equal(accepted.status, 200, accepted.text);
  return token;
}

async function startedRecovery(w) {
  await call(w.env, "/account/recovery", { method: "POST", form: { account: OWNER, contact: CONTACT } });
  const link = tokenIn(lastTo(w, CONTACT), "/account/recovery/continue");
  assert.ok(link, "the contact gets a start link");
  const started = await call(w.env, "/account/recovery/start", { method: "POST", form: { token: link } });
  assert.equal(started.status, 200, started.text);
  return { link, cancel: tokenIn(lastTo(w, OWNER), "/account/recovery/cancel") };
}

const endWait = (w) =>
  w.db.exec(`UPDATE account_recovery_requests SET ready_at = '2000-01-01T00:00:00.000Z' WHERE status = 'waiting'`);

test("a recovery contact counts only once they accept, and the owner hears about it", async () => {
  const w = world();
  const token = session(w.db);
  const own = await call(w.env, "/api/account/recovery/contact", { method: "PUT", token, body: { email: OWNER } });
  assert.equal(own.status, 400, "not the owner's own address");

  const invited = await call(w.env, "/api/account/recovery/contact", {
    method: "PUT",
    token,
    body: { email: CONTACT }
  });
  assert.equal(invited.json.contact.status, "invited");
  const before = await call(w.env, "/account/recovery", { method: "POST", form: { account: OWNER, contact: CONTACT } });
  assert.equal(before.status, 200);
  assert.equal(tokenIn(lastTo(w, CONTACT), "/account/recovery/continue"), "", "no recovery before accepting");

  const accept = tokenIn(lastTo(w, CONTACT), "/account/recovery/accept");
  const page = await call(w.env, `/account/recovery/accept?token=${accept}`);
  assert.match(page.text, /Be their recovery contact\?/);
  await call(w.env, "/account/recovery/accept", { method: "POST", form: { token: accept } });
  const state = await call(w.env, "/api/account/recovery", { token });
  assert.equal(state.json.contact.status, "active");
  assert.match(String(lastTo(w, OWNER).subject), /is now your recovery contact/);
  assert.deepEqual(actions(w), ["recovery_contact.invited", "recovery_contact.accepted"]);
});

test("an address that already has an account can't be the contact, and support sessions can't change it", async () => {
  const w = world();
  const token = session(w.db);
  session(w.db, CONTACT);
  const taken = await call(w.env, "/api/account/recovery/contact", { method: "PUT", token, body: { email: CONTACT } });
  assert.equal(taken.status, 409);
  const support = session(w.db, OWNER, "support");
  const denied = await call(w.env, "/api/account/recovery/contact", {
    method: "PUT",
    token: support,
    body: { email: "else@gmail.example" }
  });
  assert.equal(denied.status, 403);
});

test("asking to recover never says whether the address is a contact", async () => {
  const w = world();
  await withActiveContact(w);
  const sentBefore = w.sent.length;
  const stranger = await call(w.env, "/account/recovery", {
    method: "POST",
    form: { account: OWNER, contact: "stranger@gmail.example" }
  });
  const contact = await call(w.env, "/account/recovery", {
    method: "POST",
    form: { account: OWNER, contact: CONTACT }
  });
  assert.equal(stranger.status, 200);
  assert.equal(contact.status, 200);
  const same = (text, address) => text.replace(address, "X").replace(/nonce="[^"]+"/g, "");
  assert.equal(same(stranger.text, "stranger@gmail.example"), same(contact.text, CONTACT), "the same page either way");
  assert.equal(w.sent.length, sentBefore + 1, "only the real contact gets an email");
});

test("starting a recovery emails the owner a cancel link, and it can't finish during the wait", async () => {
  const w = world();
  await withActiveContact(w);
  const { link, cancel } = await startedRecovery(w);
  assert.ok(cancel, "the owner gets a cancel link");
  assert.match(String(lastTo(w, OWNER).subject), /asked to recover your SEO Fix Kit account/);
  const [row] = w.db.rows("SELECT started_at, ready_at FROM account_recovery_requests WHERE status = 'waiting'");
  assert.equal(Date.parse(row.ready_at) - Date.parse(row.started_at), 7 * 86_400_000);

  const waiting = await call(w.env, `/account/recovery/continue?token=${link}`);
  assert.match(waiting.text, /The recovery is waiting/);
  const early = await call(w.env, "/account/recovery/finish", { method: "POST", form: { token: link } });
  assert.equal(early.status, 409);
  assert.equal(w.db.rows("SELECT owner_email FROM beta_sessions")[0].owner_email, OWNER);
  assert.ok(actions(w).includes("recovery.requested"));
});

test("the owner's cancel link stops the recovery and removes the contact", async () => {
  const w = world();
  const token = await withActiveContact(w);
  const { link, cancel } = await startedRecovery(w);
  const done = await call(w.env, "/account/recovery/cancel", { method: "POST", form: { token: cancel } });
  assert.equal(done.status, 200, done.text);
  assert.match(String(lastTo(w, CONTACT).subject), /was cancelled/);
  endWait(w);
  const late = await call(w.env, "/account/recovery/finish", { method: "POST", form: { token: link } });
  assert.equal(late.status, 409, "a cancelled recovery can't finish");
  const state = await call(w.env, "/api/account/recovery", { token });
  assert.equal(state.json.contact, null);
  assert.equal(state.json.request, null);
  assert.ok(actions(w).includes("recovery.cancelled"));
});

test("the owner can cancel from Settings too", async () => {
  const w = world();
  const token = await withActiveContact(w);
  await startedRecovery(w);
  const shown = await call(w.env, "/api/account/recovery", { token });
  assert.equal(shown.json.request.contactEmail, CONTACT);
  const cancelled = await call(w.env, "/api/account/recovery/cancel", { method: "POST", token, body: {} });
  assert.equal(cancelled.json.cancelled, true);
  assert.equal(cancelled.json.request, null);
});

test("after the wait the contact gets a finish link, and finishing moves the account and signs everyone out", async () => {
  const w = world();
  const ownerSession = await withActiveContact(w);
  w.db.insert("passkeys", {
    credential_id: "cred-1",
    owner_email: OWNER,
    public_key: "x",
    algorithm: -7,
    name: "Laptop",
    created_at: new Date().toISOString()
  });
  await startedRecovery(w);
  endWait(w);
  const outcomes = await sendRecoveryReadyEmails(w.env, { appOrigin: ORIGIN });
  assert.deepEqual(outcomes, ["sent"]);
  assert.deepEqual(await sendRecoveryReadyEmails(w.env, { appOrigin: ORIGIN }), [], "once only");
  const finish = tokenIn(lastTo(w, CONTACT), "/account/recovery/continue");
  const page = await call(w.env, `/account/recovery/continue?token=${finish}`);
  assert.match(page.text, /Finish the recovery\?/);

  const done = await call(w.env, "/account/recovery/finish", { method: "POST", form: { token: finish } });
  assert.equal(done.status, 200, done.text);
  assert.equal((await call(w.env, "/api/beta/session", { token: ownerSession })).status, 401, "old devices signed out");
  assert.equal(w.db.rows("SELECT owner_email FROM beta_sessions")[0].owner_email, CONTACT);
  assert.equal(w.db.rows("SELECT COUNT(*) AS n FROM passkeys")[0].n, 0, "the old owner's passkeys are gone");
  assert.equal(w.db.rows("SELECT COUNT(*) AS n FROM account_recovery_contacts")[0].n, 0);
  assert.match(String(lastTo(w, OWNER).subject), /was recovered/);
  assert.ok(actions(w, CONTACT).includes("recovery.completed"), "the activity log moves with the account");
  const again = await call(w.env, "/account/recovery/finish", { method: "POST", form: { token: finish } });
  assert.equal(again.status, 409);
});

test("removing the contact cancels a recovery in progress", async () => {
  const w = world();
  const token = await withActiveContact(w);
  const { link } = await startedRecovery(w);
  await call(w.env, "/api/account/recovery/contact", { method: "DELETE", token });
  endWait(w);
  const late = await call(w.env, "/account/recovery/finish", { method: "POST", form: { token: link } });
  assert.equal(late.status, 409);
  assert.equal(w.db.rows("SELECT owner_email FROM beta_sessions")[0].owner_email, OWNER);
});
