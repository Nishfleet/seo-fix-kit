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
  assert.equal(list.json.workspaces.find((item) => item.owner === OWNER).passkeyHeld, true);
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

test("an owner's block keeps a held passkey out of their workspace only, and a hold ends by itself", async () => {
  const { env, db, sent } = makeEnv();
  grantPlan(db, OWNER);
  addMate(db, "mate@example.com");
  addMate(db, "late@example.com");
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
  assert.deepEqual([blocked.status, blocked.json.heldPasskeys.length], [200, 0]);
  assert.match(sent.at(-1).subject, /blocked one of your passkeys/);
  assert.equal((await passkeySignIn(env, key)).status, 200, "the passkey still signs in to their own account");
  db.prepare(`UPDATE passkeys SET held_until = ? WHERE credential_id = ?`)
    .bind(new Date(Date.now() - 1000).toISOString(), key.id)
    .run();
  const out = await enter(env, session);
  assert.deepEqual([out.code, out.inside], ["PASSKEY_REQUIRED", "mate@example.com"], "a block outlasts the hold");

  const lateLink = await signInByEmail(env, sent, "late@example.com");
  const later = await makeAuthenticator();
  assert.ok((await addPasskey(env, lateLink, later)).json.passkey.heldUntil);
  db.prepare(`UPDATE passkeys SET held_until = ? WHERE credential_id = ?`)
    .bind(new Date(Date.now() - 1000).toISOString(), later.id)
    .run();
  assert.equal((await enter(env, (await passkeySignIn(env, later)).cookie)).inside, OWNER);
});

test("another account can't approve or block a teammate's held passkey for someone else's workspace", async () => {
  const { env, db, sent } = makeEnv();
  const STRANGER = "stranger@example.net";
  const OTHER = "other-owner@example.org";
  grantPlan(db, OWNER);
  grantPlan(db, STRANGER);
  grantPlan(db, OTHER);
  addMate(db, "mate@example.com");
  await requireOn(env, sent);
  const stranger = await signInByEmail(env, sent, STRANGER);
  const invited = await call(env, "/api/team/members", {
    method: "POST",
    cookie: stranger,
    body: { email: "mate@example.com", role: "viewer" }
  });
  assert.equal(invited.json.member.status, "invited", "an invite isn't a membership");

  const link = await signInByEmail(env, sent, "mate@example.com");
  const key = await makeAuthenticator();
  assert.ok((await addPasskey(env, link, key)).json.passkey.heldUntil);
  const path = `/api/account/team-sign-in/passkeys/${encodeURIComponent(key.id)}`;
  for (const decision of ["approve", "block"]) {
    const tried = await call(env, path, { method: "POST", body: { decision }, cookie: stranger });
    assert.notEqual(tried.status, 200, `a stranger can't ${decision}`);
  }

  const other = await signInByEmail(env, sent, OTHER);
  const now = new Date().toISOString();
  db.insert("team_members", {
    id: crypto.randomUUID(),
    owner_email: OTHER,
    member_email: "mate@example.com",
    role: "editor",
    status: "active",
    created_at: now,
    updated_at: now
  });
  assert.equal(
    (await call(env, path, { method: "POST", body: { decision: "approve" }, cookie: other })).status,
    409,
    "an owner who doesn't require passkeys can't decide"
  );
  assert.equal(
    (await call(env, "/api/account/team-sign-in", { method: "PUT", body: { requirePasskey: true }, cookie: other }))
      .json.requirePasskey,
    true
  );
  assert.equal((await call(env, path, { method: "POST", body: { decision: "approve" }, cookie: other })).status, 200);
  const session = (await passkeySignIn(env, key)).cookie;
  const blockedOut = await enter(env, session);
  assert.equal(blockedOut.code, "PASSKEY_REQUIRED", "another owner's approval doesn't open this workspace");
  const intoOther = await call(env, "/api/team/workspace", { method: "POST", body: { owner: OTHER }, cookie: session });
  assert.equal(intoOther.status, 200, "but it opens theirs");
  assert.equal((await passkeySignIn(env, key)).status, 200, "and nobody else can delete it");
});

test("a teammate invite waits until the invitee joins, and they can decline it", async () => {
  const { env, db, sent } = makeEnv();
  grantPlan(db, OWNER);
  const owner = await signInByEmail(env, sent, OWNER);
  for (const email of ["join@example.com", "no@example.com"])
    assert.equal(
      (await call(env, "/api/team/members", { method: "POST", cookie: owner, body: { email, role: "editor" } })).json
        .member.status,
      "invited"
    );
  assert.match(sent.at(-1).subject, /invited to an SEO Fix Kit workspace/);
  const joiner = await signInByEmail(env, sent, "join@example.com");
  assert.equal((await call(env, "/api/beta/session", { cookie: joiner })).json.ownerEmail, "join@example.com");
  const early = await call(env, "/api/team/workspace", { method: "POST", body: { owner: OWNER }, cookie: joiner });
  assert.equal(early.status, 403, "no access before joining");
  const list = await call(env, "/api/team/workspaces", { cookie: joiner });
  assert.deepEqual(list.json.invites, [{ owner: OWNER, role: "editor" }]);
  const join = await call(env, "/api/team/invites", {
    method: "POST",
    body: { owner: OWNER, accept: true },
    cookie: joiner
  });
  assert.equal(join.status, 200);
  assert.equal(
    (await call(env, "/api/team/workspace", { method: "POST", body: { owner: OWNER }, cookie: joiner })).status,
    200
  );
  assert.equal((await call(env, "/api/beta/session", { cookie: joiner })).json.ownerEmail, OWNER);

  const decliner = await signInByEmail(env, sent, "no@example.com");
  const no = await call(env, "/api/team/invites", {
    method: "POST",
    body: { owner: OWNER, accept: false },
    cookie: decliner
  });
  assert.equal(no.status, 200);
  assert.equal(
    (await call(env, "/api/team/invites", { method: "POST", body: { owner: OWNER, accept: true }, cookie: decliner }))
      .status,
    404,
    "a declined invite can't be joined later"
  );
  const team = await call(env, "/api/team", { cookie: owner });
  assert.deepEqual(
    team.json.members.map((member) => [member.email, member.status]),
    [["join@example.com", "active"]]
  );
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
  const owner = await requireOn(env, sent);
  const viaKey = (await passkeySignIn(env, key)).cookie;
  assert.equal((await enter(env, viaKey)).status, 403, "a passkey from before the rule waits for the owner");
  const panel = await call(env, "/api/account/team-sign-in", { cookie: owner });
  assert.deepEqual(
    panel.json.heldPasskeys.map((item) => item.id),
    [key.id]
  );
  const approved = await call(env, `/api/account/team-sign-in/passkeys/${encodeURIComponent(key.id)}`, {
    method: "POST",
    body: { decision: "approve" },
    cookie: owner
  });
  assert.equal(approved.status, 200);
  assert.equal((await enter(env, viaKey)).inside, OWNER);
  const real = await signInByEmail(env, sent, "mate@example.com");
  assert.equal((await remove(env, real, key.id)).status, 200);
  assert.equal((await call(env, "/api/beta/session", { cookie: viaKey })).status, 401);
  assert.equal((await call(env, "/api/beta/session", { cookie: real })).status, 200, "other sessions stay");
});

const invite = (env, cookie, email) =>
  call(env, "/api/team/members", { method: "POST", cookie, body: { email, role: "editor" } });
const answerInvite = (env, cookie, accept) =>
  call(env, "/api/team/invites", { method: "POST", body: { owner: OWNER, accept }, cookie });

test("passkeys added before joining wait for the owner after the join, and the owner hears about the join", async () => {
  const { env, db, sent } = makeEnv();
  grantPlan(db, OWNER);
  const owner = await requireOn(env, sent);
  assert.equal((await invite(env, owner, "mate@example.com")).status, 200);
  const link = await signInByEmail(env, sent, "mate@example.com");
  const key = await makeAuthenticator();
  assert.equal((await addPasskey(env, link, key)).status, 200);
  const chained = await makeAuthenticator();
  assert.equal((await addPasskey(env, (await passkeySignIn(env, key)).cookie, chained)).status, 200);
  const before = sent.length;
  assert.equal((await answerInvite(env, link, true)).status, 200);
  const joined = sent.slice(before).find((mail) => mail.to === OWNER);
  assert.equal(joined.subject, "mate@example.com joined your workspace");
  assert.match(joined.text, /once you approve them/);

  for (const authenticator of [key, chained]) {
    const held = await enter(env, (await passkeySignIn(env, authenticator)).cookie);
    assert.deepEqual([held.status, held.code, held.inside], [403, "PASSKEY_REQUIRED", "mate@example.com"]);
  }
  const panel = await call(env, "/api/account/team-sign-in", { cookie: owner });
  assert.equal(panel.json.withPasskey, 0);
  assert.deepEqual(panel.json.heldPasskeys.map((item) => item.id).sort(), [key.id, chained.id].sort());
  assert.ok(panel.json.heldPasskeys.every((item) => item.heldUntil > new Date().toISOString()));
  const log = await call(env, "/api/account/audit-log", { cookie: owner });
  assert.ok(log.json.events.some((event) => event.action === "team.invite_accepted"));

  const approved = await call(env, `/api/account/team-sign-in/passkeys/${encodeURIComponent(key.id)}`, {
    method: "POST",
    body: { decision: "approve" },
    cookie: owner
  });
  assert.equal(approved.status, 200);
  const viaKey = (await passkeySignIn(env, key)).cookie;
  assert.equal((await enter(env, viaKey)).inside, OWNER);
  await call(env, "/api/team/workspace", { method: "POST", body: { owner: "" }, cookie: viaKey });
  const listed = (await call(env, "/api/account/security", { cookie: viaKey })).json.passkeys;
  assert.ok(listed.find((item) => item.id === chained.id).heldUntil, "the teammate sees which passkey still waits");
  assert.equal(listed.find((item) => item.id === key.id).heldUntil, undefined);
  const third = await makeAuthenticator();
  const mailed = sent.length;
  const added = await addPasskey(env, viaKey, third);
  assert.ok(added.json.passkey.heldUntil, "a passkey added inside the join window waits too");
  const toOwner = sent.slice(mailed).find((mail) => mail.to === OWNER);
  assert.match(toOwner.text, /waits for your approval/);
  const thirdLog = await call(env, "/api/account/audit-log", { cookie: owner });
  assert.ok(thirdLog.json.events.some((event) => /waiting \d+ h for approval/.test(event.target)));

  await db
    .prepare(`UPDATE team_members SET passkey_hold_until = ? WHERE member_email = ?`)
    .bind(new Date(Date.now() - 1000).toISOString(), "mate@example.com")
    .run();
  assert.equal((await enter(env, (await passkeySignIn(env, chained)).cookie)).inside, OWNER, "the hold ends by itself");
});

test("only joined teammates take assignments, open invites take seats, and an invite doesn't block an email move", async () => {
  const { env, db, sent } = makeEnv();
  grantPlan(db, OWNER);
  const owner = await signInByEmail(env, sent, OWNER);
  await invite(env, owner, "mate@example.com");
  const now = new Date().toISOString();
  const id = crypto.randomUUID();
  db.insert("audit_reports", {
    id,
    owner_email: OWNER,
    url: "https://shop.example/",
    target_host: "shop.example",
    score: 50,
    origin: "https://shop.example",
    owner_session_hash: "s",
    summary_json: "{}",
    created_at: now,
    updated_at: now,
    report_json: JSON.stringify({
      url: "https://shop.example/",
      findings: [{ id: "f1", title: "Missing title", severity: "critical", pageUrl: "https://shop.example/" }]
    })
  });
  const board = await call(env, `/api/reports/${id}/collaboration`, { cookie: owner });
  assert.deepEqual(board.json.members, [], "an invite isn't offered as an assignee");
  const assign = (cookie) =>
    call(env, `/api/reports/${id}/collaboration`, {
      method: "PATCH",
      cookie,
      body: { items: [{ issueId: board.json.issues[0].issueId, assigneeEmail: "mate@example.com" }] }
    });
  const before = sent.length;
  assert.equal((await assign(owner)).status, 400);
  assert.equal(sent.length, before, "nothing is emailed to someone who hasn't joined");

  for (let index = 1; index < 10; index += 1) await invite(env, owner, `seat${index}@example.com`);
  const full = await invite(env, owner, "one-more@example.com");
  assert.equal(full.status, 429);
  assert.match(full.json.error, /teammates and open invites/);

  await invite(env, owner, "future@example.com");
  const someone = await signInByEmail(env, sent, "someone@example.com");
  const move = await call(env, "/api/account/email", {
    method: "POST",
    body: { newEmail: "seat1@example.com" },
    cookie: someone
  });
  assert.equal(move.status, 200, "an open invite isn't an account");

  const mate = await signInByEmail(env, sent, "mate@example.com");
  assert.equal((await answerInvite(env, mate, true)).status, 200);
  assert.equal((await assign(owner)).status, 200);
  await db.prepare(`UPDATE team_members SET status = 'invited' WHERE member_email = ?`).bind("mate@example.com").run();
  assert.equal((await answerInvite(env, mate, false)).status, 200);
  const after = await call(env, `/api/reports/${id}/collaboration`, { cookie: owner });
  assert.equal(after.json.issues[0].assigneeEmail, "", "declining clears assignments");
});

test("turning the rule on holds earlier email-link passkeys, and each owner hears their own hold", async () => {
  const { env, db, sent } = makeEnv();
  grantPlan(db, OWNER);
  grantPlan(db, "other@example.com");
  addMate(db, "mate@example.com");
  const link = await signInByEmail(env, sent, "mate@example.com");
  await call(env, "/api/team/workspace", { method: "POST", body: { owner: "" }, cookie: link });
  const early = await makeAuthenticator();
  assert.equal((await addPasskey(env, link, early)).status, 200);
  const owner = await requireOn(env, sent);
  const panel = await call(env, "/api/account/team-sign-in", { cookie: owner });
  assert.deepEqual(
    panel.json.heldPasskeys.map((item) => item.id),
    [early.id]
  );
  const blocked = await call(env, `/api/account/team-sign-in/passkeys/${encodeURIComponent(early.id)}`, {
    method: "POST",
    body: { decision: "block" },
    cookie: owner
  });
  assert.equal(blocked.status, 200);
  assert.equal((await enter(env, (await passkeySignIn(env, early)).cookie)).status, 403);
  await call(env, "/api/account/team-sign-in", { method: "PUT", body: { requirePasskey: true }, cookie: owner });
  const again = await call(env, "/api/account/team-sign-in", { cookie: owner });
  assert.equal(again.json.heldPasskeys.length, 0, "saving the rule again doesn't restart holds");

  const other = await signInByEmail(env, sent, "other@example.com");
  await call(env, "/api/account/team-sign-in", { method: "PUT", body: { requirePasskey: true }, cookie: other });
  assert.equal((await invite(env, other, "mate@example.com")).status, 200);
  assert.equal(
    (
      await call(env, "/api/team/invites", {
        method: "POST",
        body: { owner: "other@example.com", accept: true },
        cookie: link
      })
    ).status,
    200
  );
  await db
    .prepare(`UPDATE workspace_security SET rule_hold_until = ? WHERE owner_email = ?`)
    .bind(new Date(Date.now() - 1000).toISOString(), OWNER)
    .run();
  const approve = await call(env, `/api/account/team-sign-in/passkeys/${encodeURIComponent(early.id)}`, {
    method: "POST",
    body: { decision: "approve" },
    cookie: other
  });
  assert.equal(approve.status, 200);
  const before = sent.length;
  const next = await makeAuthenticator();
  const viaEarly = (await passkeySignIn(env, early)).cookie;
  await call(env, "/api/team/workspace", { method: "POST", body: { owner: "" }, cookie: viaEarly });
  await db
    .prepare(`UPDATE team_members SET passkey_hold_until = ? WHERE owner_email = ? AND member_email = ?`)
    .bind(new Date(Date.now() - 1000).toISOString(), OWNER, "mate@example.com")
    .run();
  assert.equal((await addPasskey(env, viaEarly, next)).status, 200);
  const mails = Object.fromEntries(sent.slice(before).map((mail) => [mail.to, mail.text]));
  assert.match(mails["other@example.com"], /waits for your approval/);
  assert.doesNotMatch(mails[OWNER], /waits for your approval/, "this owner's hold already ended");
});

test("old single sign-on sessions from personal accounts stop counting as company sign-on", async () => {
  const { readFile } = await import("node:fs/promises");
  const { env, db } = makeEnv();
  const at = "2026-12-09T10:00:00.000Z";
  await db
    .prepare(
      `INSERT INTO sso_domains (domain, owner_email, require_sso, verify_token, verified_at, created_at, updated_at)
        VALUES ('corp.example', 'boss@corp.example', 0, 't', ?1, ?1, ?1)`
    )
    .bind(at)
    .run();
  for (const [hash, email] of [
    ["s1", "me@gmail.example"],
    ["s2", "me@corp.example"]
  ])
    await db
      .prepare(
        `INSERT INTO beta_sessions (token_hash, owner_email, created_at, last_seen_at, expires_at, sign_in_method)
          VALUES (?, ?, ?, ?, ?, 'sso')`
      )
      .bind(hash, email, at, at, "2026-12-16T10:00:00.000Z")
      .run();
  for (const [id, email] of [
    ["k1", "me@gmail.example"],
    ["k2", "me@corp.example"]
  ])
    await db
      .prepare(
        `INSERT INTO passkeys (credential_id, owner_email, public_key, algorithm, sign_count, transports, name,
          created_at, weak_origin) VALUES (?, ?, 'x', -7, 0, '', 'Key', ?, 0)`
      )
      .bind(id, email, at)
      .run();
  const sql = await readFile(new URL("../migrations/0235_passkey_rule_hold.sql", import.meta.url), "utf8");
  for (const statement of sql.split(";").filter((part) => /^\s*(--[^\n]*\n\s*)*UPDATE/.test(part)))
    await env.WAITLIST_DB.prepare(statement).run();
  const sessions = await db.prepare(`SELECT token_hash, sign_in_method FROM beta_sessions ORDER BY token_hash`).all();
  assert.deepEqual(
    sessions.results.map((row) => [row.token_hash, row.sign_in_method]),
    [
      ["s1", "google"],
      ["s2", "sso"]
    ]
  );
  const keys = await db.prepare(`SELECT credential_id, weak_origin FROM passkeys ORDER BY credential_id`).all();
  assert.deepEqual(
    keys.results.map((row) => [row.credential_id, Number(row.weak_origin)]),
    [
      ["k1", 1],
      ["k2", 0]
    ]
  );
});
