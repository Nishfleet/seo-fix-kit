import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import test from "node:test";
import { app } from "../worker/index.js";
import { sendRecoveryOwnerReminders, sendRecoveryReadyEmails } from "../worker/lib/account-recovery.js";
import { suppressRecipient } from "../worker/lib/email-guard.js";
import { createTestD1 } from "./support/d1.mjs";

const ORIGIN = "https://seofixkit.com";
const OWNER = "owner@acme.dev";
const CONTACT = "backup@gmail.example";
const sha256 = (value) => createHash("sha256").update(value).digest("hex");

test("the page that says to check your email has a way onward", async () => {
  const w = world();
  const sent = await call(w.env, "/account/recovery", {
    method: "POST",
    form: { account: OWNER, contact: CONTACT }
  });
  assert.match(sent.text, /Check your email/);
  assert.match(sent.text, /<a class="btn btn-primary" href="[^"]*\/">Go to SEO Fix Kit<\/a>/);
});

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

const codeIn = (message) => String(message?.text || "").match(/\b(\d{6})\b/)?.[1] || "";

async function invite(w, token, email = CONTACT) {
  const asked = await call(w.env, "/api/account/recovery/contact", { method: "PUT", token, body: { email } });
  if (asked.json?.step !== "code") return asked;
  const code = codeIn(lastTo(w, OWNER));
  return call(w.env, "/api/account/recovery/contact", { method: "PUT", token, body: { email, code } });
}

async function withActiveContact(w) {
  const token = session(w.db);
  const invited = await invite(w, token);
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

  const asked = await call(w.env, "/api/account/recovery/contact", { method: "PUT", token, body: { email: CONTACT } });
  assert.equal(asked.json.step, "code", "a code goes to the owner's own address first");
  assert.deepEqual(
    w.sent.map((message) => message.to),
    [OWNER],
    "nobody else hears anything yet"
  );
  const code = codeIn(lastTo(w, OWNER));
  const elsewhere = await call(w.env, "/api/account/recovery/contact", {
    method: "PUT",
    token: session(w.db),
    body: { email: CONTACT, code }
  });
  assert.equal(elsewhere.status, 401, "a stolen second session can't use the code");
  const otherContact = await call(w.env, "/api/account/recovery/contact", {
    method: "PUT",
    token,
    body: { email: "else@gmail.example", code }
  });
  assert.equal(otherContact.status, 401, "the code is for one contact");
  const invited = await call(w.env, "/api/account/recovery/contact", {
    method: "PUT",
    token,
    body: { email: CONTACT, code }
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
  const { cancel } = await startedRecovery(w);
  const link = tokenIn(lastTo(w, CONTACT), "/account/recovery/continue");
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
  const now = new Date().toISOString();
  w.db.insert("api_tokens", {
    id: "key-1",
    owner_email: OWNER,
    token_hash: "h1",
    token_prefix: "sfk_1",
    status: "active",
    created_at: now,
    updated_at: now
  });
  w.db.insert("workspace_ip_allowlist", { owner_email: OWNER, cidrs_json: '["203.0.113.0/24"]', updated_at: now });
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
  assert.equal(
    w.db.rows("SELECT status FROM api_tokens")[0].status,
    "revoked",
    "the old owner's API keys stop working"
  );
  assert.equal(
    w.db.rows("SELECT COUNT(*) AS n FROM workspace_ip_allowlist")[0].n,
    0,
    "the old networks don't lock them out"
  );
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

test("the owner is warned again two days before the account can move, with a cancel link of its own", async () => {
  const w = world();
  await withActiveContact(w);
  const { cancel } = await startedRecovery(w);
  assert.deepEqual(await sendRecoveryOwnerReminders(w.env, { appOrigin: ORIGIN }), [], "not yet");
  w.db.exec(
    `UPDATE account_recovery_requests SET ready_at = '${new Date(Date.now() + 86_400_000).toISOString()}' WHERE status = 'waiting'`
  );
  assert.deepEqual(await sendRecoveryOwnerReminders(w.env, { appOrigin: ORIGIN }), ["sent"]);
  assert.deepEqual(await sendRecoveryOwnerReminders(w.env, { appOrigin: ORIGIN }), [], "once only");
  const reminder = lastTo(w, OWNER);
  assert.match(String(reminder.subject), /^Reminder: your SEO Fix Kit account moves to/);
  const second = tokenIn(reminder, "/account/recovery/cancel");
  assert.ok(second && second !== cancel);
  const done = await call(w.env, "/account/recovery/cancel", { method: "POST", form: { token: second } });
  assert.equal(done.status, 200, done.text);
  const firstAfter = await call(w.env, `/account/recovery/cancel?token=${cancel}`);
  assert.equal(firstAfter.status, 404, "both links die once it's cancelled");
});

test("a recovery only starts once the owner's warning has gone out, and it goes out even to an address that bounced", async () => {
  const w = world();
  await withActiveContact(w);
  await suppressRecipient(w.env, { email: OWNER, reason: "hard_bounce", source: "test" });
  await startedRecovery(w);
  assert.match(String(lastTo(w, OWNER).subject), /asked to recover/, "security warnings skip the bounce list");

  const v = world();
  await withActiveContact(v);
  await call(v.env, "/account/recovery", { method: "POST", form: { account: OWNER, contact: CONTACT } });
  const link = tokenIn(lastTo(v, CONTACT), "/account/recovery/continue");
  const send = v.env.EMAIL.send;
  v.env.EMAIL.send = async (message) => {
    if (message.to === OWNER) throw new Error("provider down");
    return send(message);
  };
  const failed = await call(v.env, "/account/recovery/start", { method: "POST", form: { token: link } });
  assert.equal(failed.status, 409);
  assert.match(failed.text, /couldn.{1,6}t email the account.{1,6}s owner/);
  assert.equal(v.db.rows("SELECT status FROM account_recovery_requests")[0].status, "asked");
  v.env.EMAIL.send = send;
  const retried = await call(v.env, "/account/recovery/start", { method: "POST", form: { token: link } });
  assert.equal(retried.status, 200, "the same link works once the email can go out");
});

test("an email change by the owner stops a recovery of the old address", async () => {
  const w = world();
  await withActiveContact(w);
  await startedRecovery(w);
  w.db.insert("email_change_requests", {
    token_hash: sha256("a".repeat(64)),
    user_email: OWNER,
    new_email: "owner-new@acme.dev",
    created_at: new Date().toISOString(),
    expires_at: new Date(Date.now() + 3_600_000).toISOString()
  });
  const moved = await call(w.env, "/account/email-change", { method: "POST", form: { token: "a".repeat(64) } });
  assert.equal(moved.status, 200, moved.text);
  assert.equal(w.db.rows("SELECT status FROM account_recovery_requests WHERE status = 'waiting'").length, 0);
});

const DODO = { DODO_SEOFIXKIT_API_KEY: "k", DODO_SEOFIXKIT_ENVIRONMENT: "test_mode" };

function fakeDodo({ fail = false } = {}) {
  const original = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (input, init = {}) => {
    const url = String(input instanceof Request ? input.url : input);
    calls.push({ url, method: init.method || "GET", body: init.body ? JSON.parse(init.body) : null });
    if (fail) return Response.json({ message: "Dodo is down" }, { status: 503 });
    if ((init.method || "GET") === "GET")
      return Response.json({
        status: "active",
        next_billing_date: "2027-01-20T00:00:00.000Z",
        cancel_at_next_billing_date: false
      });
    return Response.json({ ok: true });
  };
  return { calls, restore: () => (globalThis.fetch = original) };
}

function paidPlan(w, owner = OWNER, extra = {}) {
  const now = new Date().toISOString();
  w.db.insert("offer_entitlements", {
    id: `ent-${extra.offer_key || "pro"}`,
    owner_email: owner,
    offer_key: "proof_monitoring",
    status: "active",
    provider: "dodo",
    subscription_id: "sub_old_owner",
    current_period_end: "2027-01-19T00:00:00.000Z",
    created_at: now,
    updated_at: now,
    ...extra
  });
}

async function readyToFinish(w) {
  await withActiveContact(w);
  const { link } = await startedRecovery(w);
  const waiting = tokenIn(lastTo(w, CONTACT), "/account/recovery/continue");
  endWait(w);
  await sendRecoveryReadyEmails(w.env, { appOrigin: ORIGIN });
  return { start: link, waiting, finish: tokenIn(lastTo(w, CONTACT), "/account/recovery/continue") };
}

test("only the newest link works: the start link and earlier links can't finish a recovery", async () => {
  const w = world();
  await withActiveContact(w);
  const { link: start } = await startedRecovery(w);
  const waiting = tokenIn(lastTo(w, CONTACT), "/account/recovery/continue");
  assert.notEqual(waiting, start, "starting sends a fresh link");
  const startPage = await call(w.env, `/account/recovery/continue?token=${start}`);
  assert.doesNotMatch(startPage.text, /Finish the recovery\?|can finish/i);
  endWait(w);
  await sendRecoveryReadyEmails(w.env, { appOrigin: ORIGIN });
  const finish = tokenIn(lastTo(w, CONTACT), "/account/recovery/continue");
  assert.notEqual(finish, waiting);
  for (const old of [start, waiting]) {
    const tried = await call(w.env, "/account/recovery/finish", { method: "POST", form: { token: old } });
    assert.equal(tried.status, 409, "an old link does nothing");
  }
  assert.equal(w.db.rows("SELECT status FROM account_recovery_requests")[0].status, "waiting");
  const done = await call(w.env, "/account/recovery/finish", { method: "POST", form: { token: finish } });
  assert.equal(done.status, 200, done.text);
});

test("a move that fails part way puts the recovery back, and the same link finishes it later", async () => {
  const w = world();
  const { finish } = await readyToFinish(w);
  const realBatch = w.db.batch.bind(w.db);
  w.db.batch = async () => {
    throw new Error("D1 went away");
  };
  const failed = await call(w.env, "/account/recovery/finish", { method: "POST", form: { token: finish } });
  w.db.batch = realBatch;
  assert.notEqual(failed.status, 200);
  assert.match(failed.text, /Nothing changed/);
  assert.equal(w.db.rows("SELECT status FROM account_recovery_requests")[0].status, "waiting");
  assert.equal(w.db.rows("SELECT owner_email FROM account_recovery_contacts")[0].owner_email, OWNER);
  const done = await call(w.env, "/account/recovery/finish", { method: "POST", form: { token: finish } });
  assert.equal(done.status, 200, done.text);
  assert.equal(w.db.rows("SELECT status FROM account_recovery_requests")[0].status, "completed");
});

test("finishing stops the old owner's plan renewing, keeps it to the paid date, and tells both people", async () => {
  const w = world();
  Object.assign(w.env, DODO);
  paidPlan(w);
  const dodo = fakeDodo();
  try {
    const { finish } = await readyToFinish(w);
    const done = await call(w.env, "/account/recovery/finish", { method: "POST", form: { token: finish } });
    assert.equal(done.status, 200, done.text);
    const patch = dodo.calls.find((c) => c.method === "PATCH");
    assert.ok(patch?.url.endsWith("/subscriptions/sub_old_owner"), "the renewal is stopped at Dodo");
    assert.equal(patch.body.cancel_at_next_billing_date, true, "it ends at the close of the paid period");
    const plan = w.db.rows("SELECT owner_email, status FROM offer_entitlements")[0];
    assert.deepEqual(plan, { owner_email: CONTACT, status: "active" }, "the account keeps the plan until then");
    assert.match(String(lastTo(w, OWNER).text), /no more payments will be taken/);
    assert.match(String(lastTo(w, CONTACT).text), /won't renew: Pro until .*2027.*your own card/s);
  } finally {
    dodo.restore();
  }
});

test("if the renewal can't be stopped the account doesn't move and we're alerted", async () => {
  const w = world();
  Object.assign(w.env, DODO, { SEOFIXKIT_ADMIN_EMAIL: "ops@seofixkit.com" });
  paidPlan(w);
  const dodo = fakeDodo({ fail: true });
  try {
    const { finish } = await readyToFinish(w);
    const failed = await call(w.env, "/account/recovery/finish", { method: "POST", form: { token: finish } });
    assert.notEqual(failed.status, 200);
    assert.match(failed.text, /didn.{1,6}t move/);
    assert.equal(w.db.rows("SELECT status FROM account_recovery_requests")[0].status, "waiting");
    assert.equal(w.db.rows("SELECT owner_email FROM offer_entitlements")[0].owner_email, OWNER);
    assert.equal(w.db.rows("SELECT owner_email FROM beta_sessions WHERE revoked_at IS NULL")[0].owner_email, OWNER);
    const alert = lastTo(w, "ops@seofixkit.com");
    assert.match(String(alert?.subject), /recovery_billing_not_stopped/, "our team hears about it");
    assert.match(String(alert?.text), /proof_monitoring/);
  } finally {
    dodo.restore();
  }
});

test("a Shopify-billed plan can't be stopped at period end, so the move waits for our team", async () => {
  const w = world();
  Object.assign(w.env, DODO);
  paidPlan(w, OWNER, { provider: "shopify", subscription_id: "gid://shopify/AppSubscription/1" });
  const { finish } = await readyToFinish(w);
  const failed = await call(w.env, "/account/recovery/finish", { method: "POST", form: { token: finish } });
  assert.notEqual(failed.status, 200);
  assert.equal(w.db.rows("SELECT status FROM account_recovery_requests")[0].status, "waiting");
});

test("after a recovery the old address can start a new, empty account", async () => {
  const w = world();
  const { finish } = await readyToFinish(w);
  const done = await call(w.env, "/account/recovery/finish", { method: "POST", form: { token: finish } });
  assert.equal(done.status, 200, done.text);
  assert.equal(w.db.rows("SELECT COUNT(*) AS n FROM account_email_moves")[0].n, 0, "nothing follows the old address");
  const { emailInUse, currentAccountEmail } = await import("../worker/lib/email-change.js");
  assert.equal(await emailInUse(w.env, OWNER), false, "the old address is free");
  assert.equal(await currentAccountEmail(w.env, OWNER), OWNER, "and it signs in to its own, new account");
});

test("after a recovery, Dodo events for the old owner's plan reach the account, not the old address", async () => {
  const plansKit = await import("./support/dodo-plans.mjs");
  const { moveAccountEmail } = await import("../worker/lib/email-change.js");
  const restore = plansKit.stubDodo();
  try {
    const { db, env } = plansKit.planWorld();
    const first = await plansKit.send(env, plansKit.webhook(plansKit.subscriptionEvent("pro", "active"), "wh_a"));
    assert.ok(first.status < 300, JSON.stringify(first.body));
    const oldOwner = db.rows("SELECT owner_email FROM offer_entitlements")[0].owner_email;
    await moveAccountEmail(env, oldOwner, CONTACT, new Date(), { recordMove: false });
    for (const [status, id] of [
      ["renewed", "wh_b"],
      ["cancelled", "wh_c"]
    ]) {
      const result = await plansKit.send(
        env,
        plansKit.webhook(plansKit.subscriptionEvent("pro", status, "2027-01-20T00:00:00.000Z"), id)
      );
      assert.ok(result.status < 300, JSON.stringify(result.body));
    }
    const rows = db.rows("SELECT owner_email, status FROM offer_entitlements");
    assert.deepEqual(rows, [{ owner_email: CONTACT, status: "cancelled" }], "the plan stays with the account");
  } finally {
    restore();
  }
});

test("teammates hear about a recovery too, so someone can warn the owner", async () => {
  const w = world();
  const now = new Date().toISOString();
  w.db.insert("team_members", {
    id: "tm-1",
    owner_email: OWNER,
    member_email: "dev@acme.dev",
    role: "editor",
    status: "active",
    created_at: now,
    updated_at: now
  });
  await withActiveContact(w);
  await startedRecovery(w);
  const notice = lastTo(w, "dev@acme.dev");
  assert.match(String(notice?.subject), /may move to backup@gmail\.example/);
  assert.match(String(notice?.text), /cancel/);
});

function dodoWith(handler) {
  const original = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (input, init = {}) => {
    const url = String(input instanceof Request ? input.url : input);
    const call = { url, method: init.method || "GET", body: init.body ? JSON.parse(init.body) : null };
    calls.push(call);
    return handler(call) || Response.json({ ok: true });
  };
  return { calls, restore: () => (globalThis.fetch = original) };
}

const liveSub = (extra = {}) =>
  Response.json({
    status: "active",
    next_billing_date: "2027-01-20T00:00:00.000Z",
    cancel_at_next_billing_date: false,
    ...extra
  });

test("if a second plan can't be stopped, the first one's renewal is turned back on and nothing moves", async () => {
  const w = world();
  Object.assign(w.env, DODO, { SEOFIXKIT_ADMIN_EMAIL: "ops@seofixkit.com" });
  paidPlan(w);
  paidPlan(w, OWNER, { id: "ent-agency", offer_key: "agency_workspace", subscription_id: "sub_second" });
  const dodo = dodoWith((c) => {
    if (c.method === "GET") return liveSub();
    if (c.url.endsWith("/sub_second") && c.body?.cancel_at_next_billing_date === true)
      return Response.json({ message: "nope" }, { status: 500 });
    return null;
  });
  try {
    const { finish } = await readyToFinish(w);
    const failed = await call(w.env, "/account/recovery/finish", { method: "POST", form: { token: finish } });
    assert.notEqual(failed.status, 200);
    const patches = dodo.calls
      .filter((c) => c.method === "PATCH")
      .map((c) => [c.url.split("/").pop(), c.body.cancel_at_next_billing_date]);
    const first = patches.filter(([id]) => id !== "sub_second");
    assert.deepEqual(
      first.map(([, v]) => v),
      [true, false],
      "the plan that was stopped is turned back on"
    );
    assert.equal(w.db.rows("SELECT status FROM account_recovery_requests")[0].status, "waiting");
  } finally {
    dodo.restore();
  }
});

test("a plan the owner had already set to end is never turned back on", async () => {
  const w = world();
  Object.assign(w.env, DODO);
  paidPlan(w);
  const dodo = dodoWith((c) => (c.method === "GET" ? liveSub({ cancel_at_next_billing_date: true }) : null));
  try {
    const { finish } = await readyToFinish(w);
    const done = await call(w.env, "/account/recovery/finish", { method: "POST", form: { token: finish } });
    assert.equal(done.status, 200, done.text);
    assert.equal(dodo.calls.filter((c) => c.method === "PATCH").length, 0, "nothing to change at Dodo");
  } finally {
    dodo.restore();
  }
});

test("a move that fails after billing was stopped turns renewals back on and tells the team", async () => {
  const w = world();
  Object.assign(w.env, DODO, { SEOFIXKIT_ADMIN_EMAIL: "ops@seofixkit.com" });
  paidPlan(w);
  const dodo = dodoWith((c) => (c.method === "GET" ? liveSub() : null));
  try {
    const { finish } = await readyToFinish(w);
    const realBatch = w.db.batch.bind(w.db);
    w.db.batch = async () => {
      throw new Error("D1 went away");
    };
    const failed = await call(w.env, "/account/recovery/finish", { method: "POST", form: { token: finish } });
    w.db.batch = realBatch;
    assert.notEqual(failed.status, 200);
    const patches = dodo.calls.filter((c) => c.method === "PATCH").map((c) => c.body.cancel_at_next_billing_date);
    assert.deepEqual(patches, [true, false]);
    assert.match(String(lastTo(w, "ops@seofixkit.com")?.subject), /recovery_finish_failed/);
    assert.equal(w.db.rows("SELECT owner_email FROM offer_entitlements")[0].owner_email, OWNER);
    assert.equal(w.db.rows("SELECT owner_email FROM beta_sessions WHERE revoked_at IS NULL")[0].owner_email, OWNER);
  } finally {
    dodo.restore();
  }
});

test("a recovery stuck finishing still shows the owner the banner and can be cancelled, and a late finish can't move it", async () => {
  const w = world();
  Object.assign(w.env, { SEOFIXKIT_ADMIN_EMAIL: "ops@seofixkit.com" });
  const ownerSession = session(w.db);
  const { finish } = await readyToFinish(w);
  w.db.exec(`UPDATE account_recovery_requests SET status = 'finishing', finishing_at = '${new Date().toISOString()}'`);
  const state = await call(w.env, "/api/account/recovery", { token: ownerSession });
  assert.ok(state.json?.request, "the banner still shows");
  const cancelled = await call(w.env, "/api/account/recovery/cancel", { method: "POST", token: ownerSession });
  assert.equal(cancelled.status, 200, cancelled.text);
  assert.equal(w.db.rows("SELECT status FROM account_recovery_requests")[0].status, "cancelled");
  assert.match(String(lastTo(w, "ops@seofixkit.com")?.subject), /recovery_cancelled_while_finishing/);
  const late = await call(w.env, "/account/recovery/finish", { method: "POST", form: { token: finish } });
  assert.notEqual(late.status, 200);
  assert.equal(
    w.db.rows("SELECT owner_email FROM beta_sessions WHERE token_hash IS NOT NULL LIMIT 1")[0].owner_email,
    OWNER
  );
});

test("the owner cancelling during the finish stops the move in the same transaction", async () => {
  const w = world();
  Object.assign(w.env, DODO);
  paidPlan(w);
  const dodo = dodoWith((c) => {
    if (c.method === "GET") return liveSub();
    if (c.body?.cancel_at_next_billing_date === true)
      w.db.exec(
        `UPDATE account_recovery_requests SET status = 'cancelled', cancelled_at = '${new Date().toISOString()}'`
      );
    return null;
  });
  try {
    const { finish } = await readyToFinish(w);
    const failed = await call(w.env, "/account/recovery/finish", { method: "POST", form: { token: finish } });
    assert.notEqual(failed.status, 200);
    assert.match(failed.text, /owner cancelled/);
    assert.equal(w.db.rows("SELECT owner_email FROM offer_entitlements")[0].owner_email, OWNER, "nothing moved");
    const patches = dodo.calls.filter((c) => c.method === "PATCH").map((c) => c.body.cancel_at_next_billing_date);
    assert.deepEqual(patches, [true, false], "and the renewal is back on");
  } finally {
    dodo.restore();
  }
});

test("a finish that died after stopping renewals is put right: a retry finishes it, and an owner's cancel turns them back on", async () => {
  for (const ending of ["retry", "cancel"]) {
    const w = world();
    Object.assign(w.env, DODO);
    paidPlan(w);
    const ownerSession = session(w.db);
    let scheduled = true;
    const dodo = dodoWith((c) => {
      if (c.method === "GET") return liveSub({ cancel_at_next_billing_date: scheduled });
      if (c.body && "cancel_at_next_billing_date" in c.body) scheduled = c.body.cancel_at_next_billing_date;
      return null;
    });
    try {
      const { finish } = await readyToFinish(w);
      w.db.exec(
        `UPDATE account_recovery_requests SET status = 'finishing', finishing_at = '2000-01-01T00:00:00.000Z',
          renewals_stopped = '[{"offerKey":"proof_monitoring","subscriptionId":"sub_old_owner"}]'`
      );
      if (ending === "retry") {
        const done = await call(w.env, "/account/recovery/finish", { method: "POST", form: { token: finish } });
        assert.equal(done.status, 200, done.text);
        assert.equal(scheduled, true, "still ends at the paid date");
        assert.match(String(lastTo(w, CONTACT).text), /won't renew/, "the new holder still hears the end date");
      } else {
        const cancelled = await call(w.env, "/api/account/recovery/cancel", { method: "POST", token: ownerSession });
        assert.equal(cancelled.status, 200, cancelled.text);
        assert.equal(scheduled, false, "the owner's plan renews again");
        assert.equal(w.db.rows("SELECT renewals_stopped FROM account_recovery_requests")[0].renewals_stopped, null);
      }
    } finally {
      dodo.restore();
    }
  }
});

test("a retry after a dead finish that then fails turns the earlier stopped renewal back on too", async () => {
  const w = world();
  Object.assign(w.env, DODO, { SEOFIXKIT_ADMIN_EMAIL: "ops@seofixkit.com" });
  paidPlan(w);
  let scheduled = true;
  const dodo = dodoWith((c) => {
    if (c.method === "GET") return liveSub({ cancel_at_next_billing_date: scheduled });
    if (c.body && "cancel_at_next_billing_date" in c.body) scheduled = c.body.cancel_at_next_billing_date;
    return null;
  });
  try {
    const { finish } = await readyToFinish(w);
    w.db.exec(
      `UPDATE account_recovery_requests SET status = 'finishing', finishing_at = '2000-01-01T00:00:00.000Z',
        renewals_stopped = '[{"offerKey":"proof_monitoring","subscriptionId":"sub_old_owner"}]'`
    );
    const realBatch = w.db.batch.bind(w.db);
    w.db.batch = async () => {
      throw new Error("D1 went away");
    };
    const failed = await call(w.env, "/account/recovery/finish", { method: "POST", form: { token: finish } });
    w.db.batch = realBatch;
    assert.notEqual(failed.status, 200);
    assert.equal(scheduled, false, "the renewal the dead finish stopped is back on");
    assert.equal(w.db.rows("SELECT status FROM account_recovery_requests")[0].status, "waiting");
  } finally {
    dodo.restore();
  }
});

test("asking again on a waiting recovery emails the contact at most once every 10 minutes and 3 times a day", async () => {
  const w = world();
  await withActiveContact(w);
  await startedRecovery(w);
  w.db.exec(`UPDATE account_recovery_requests SET created_at = '2000-01-01T00:00:00.000Z' WHERE status = 'waiting'`);
  const toContact = () => w.sent.filter((message) => message.to === CONTACT).length;
  const before = toContact();
  const ask = () => call(w.env, "/account/recovery", { method: "POST", form: { account: OWNER, contact: CONTACT } });
  const first = await ask();
  assert.equal(first.status, 200);
  assert.equal(toContact(), before + 1, "the first ask after a day sends a fresh link");
  const link = tokenIn(lastTo(w, CONTACT), "/account/recovery/continue");
  for (let i = 0; i < 4; i += 1) assert.equal((await ask()).status, 200, "the page doesn't change");
  assert.equal(toContact(), before + 1, "asks in the same 10 minutes send nothing");
  const waiting = await call(w.env, `/account/recovery/continue?token=${link}`);
  assert.match(waiting.text, /The recovery is waiting/, "and the link already sent keeps working");
  const day = new Date().toISOString().slice(0, 10);
  const [dayBucket] = w.db.rows(`SELECT count FROM audit_usage WHERE bucket LIKE 'recovery-resend-day:%:${day}'`);
  assert.equal(dayBucket.count, 1);
  w.db.exec(`UPDATE audit_usage SET count = 3 WHERE bucket LIKE 'recovery-resend-day:%'`);
  w.db.exec(`DELETE FROM audit_usage WHERE bucket LIKE 'recovery-resend:%'`);
  await ask();
  assert.equal(toContact(), before + 1, "past 3 a day, a new slot sends nothing either");
});

test("one network can ask to recover 10 times an hour", async () => {
  const w = world();
  for (let i = 0; i < 10; i += 1) {
    const asked = await call(w.env, "/account/recovery", {
      method: "POST",
      form: { account: `someone${i}@acme.dev`, contact: CONTACT }
    });
    assert.equal(asked.status, 200);
  }
  const blocked = await call(w.env, "/account/recovery", {
    method: "POST",
    form: { account: OWNER, contact: CONTACT }
  });
  assert.equal(blocked.status, 429);
  assert.match(blocked.text, /Too many recovery requests from this network/);
  assert.match(blocked.text, /If someone named you as their recovery contact/);
});

const inputIn = (text, id) => text.match(new RegExp(`<input id="${id}"[^>]*>`))[0];
const noteUnder = (text, name) =>
  text.match(
    new RegExp(`<input id="recovery-${name}"[^>]*>\\s*<p class="field-error" id="recovery-${name}-error">([^<]*)</p>`)
  )?.[1];

test("a refused recovery request keeps both addresses and says under the wrong one what is wrong", async () => {
  const { env } = world();
  const refused = await call(env, "/account/recovery", { method: "POST", form: { account: OWNER, contact: "a@b" } });
  assert.equal(refused.status, 400);
  assert.match(
    inputIn(refused.text, "recovery-contact"),
    /value="a@b" aria-invalid="true" aria-describedby="recovery-contact-error" autofocus/
  );
  assert.match(inputIn(refused.text, "recovery-account"), new RegExp(`value="${OWNER}"`));
  assert.doesNotMatch(inputIn(refused.text, "recovery-account"), /aria-invalid/);
  assert.equal(noteUnder(refused.text, "contact"), "Enter your full email address.");
  assert.equal(noteUnder(refused.text, "account"), undefined);
});

test("a refused recovery request names each wrong address and keeps the page's explanation", async () => {
  const { env } = world();
  const ask = (account, contact) => call(env, "/account/recovery", { method: "POST", form: { account, contact } });
  const account = await ask("a@b", CONTACT);
  assert.equal(noteUnder(account.text, "account"), "Enter the account’s full email address.");
  assert.match(account.text, /If someone named you as their recovery contact/);
  assert.doesNotMatch(account.text, /<p><\/p>/);
  const both = (await ask("a@b", "c@d")).text;
  assert.equal(noteUnder(both, "account"), "Enter the account’s full email address.");
  assert.equal(noteUnder(both, "contact"), "Enter your full email address.");
});

test("an empty recovery request is answered by the page itself, under each empty field", async () => {
  const { env } = world();
  const start = await call(env, "/account/recovery");
  assert.match(start.text, /<form [^>]*class="stacked-form" novalidate>/);
  const refused = await call(env, "/account/recovery", { method: "POST", form: { account: "", contact: " " } });
  assert.equal(refused.status, 400);
  assert.equal(noteUnder(refused.text, "account"), "Enter the account’s email address.");
  assert.equal(noteUnder(refused.text, "contact"), "Enter your email address.");
  assert.match(inputIn(refused.text, "recovery-account"), /aria-invalid="true"[^>]* autofocus/);
});

test("a recovery request with a wrong address does not use up the network's hourly asks", async () => {
  const { env } = world();
  for (let ask = 0; ask < 12; ask += 1)
    await call(env, "/account/recovery", { method: "POST", form: { account: "", contact: "" } });
  const sent = await call(env, "/account/recovery", { method: "POST", form: { account: OWNER, contact: CONTACT } });
  assert.equal(sent.status, 200);
});

const postInNewLook = (env, form) =>
  app.fetch(
    new Request(`${ORIGIN}/account/recovery`, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded", cookie: "sfk_look=new" },
      body: new URLSearchParams(form).toString()
    }),
    env,
    { waitUntil() {}, passThroughOnException() {} }
  );

test("every answer to the recovery form is in the new look and is still never stored", async () => {
  const { env } = world();
  for (const contact of [CONTACT, "a@b"]) {
    const answer = await postInNewLook(env, { account: OWNER, contact });
    assert.match(await answer.text(), /<html data-look="new"[\s\S]*class="btn btn-primary btn-sm header-signup"/);
    assert.equal(answer.headers.get("cache-control"), "no-store");
  }
});

test("a rate-limited recovery request keeps both addresses and faults neither", async () => {
  const { env } = world();
  let last;
  for (let ask = 0; ask < 11; ask += 1)
    last = await call(env, "/account/recovery", { method: "POST", form: { account: OWNER, contact: CONTACT } });
  assert.equal(last.status, 429);
  assert.match(last.text, new RegExp(`name="account"[^>]* value="${OWNER}"`));
  assert.match(last.text, new RegExp(`name="contact"[^>]* value="${CONTACT}"`));
  assert.doesNotMatch(last.text, /aria-invalid="true" aria-describedby/);
});
