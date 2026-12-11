import assert from "node:assert/strict";
import test from "node:test";
import worker from "../worker/index.js";
import { teamAccessDecision } from "../shared/team-access.js";
import { teamAssignedMessage, teamInviteMessage } from "../worker/lib/team-emails.js";
import { createTestD1 } from "./support/d1.mjs";

const ORIGIN = "https://seofixkit.test";

function makeEnv() {
  const sent = [];
  const db = createTestD1();
  const env = {
    WAITLIST_DB: db,
    SEOFIXKIT_EMAIL_FROM: "SEO Fix Kit <support@seofixkit.com>",
    EMAIL: {
      async send(message) {
        sent.push(message);
        return { messageId: `message-${sent.length}` };
      }
    }
  };
  return { env, db, sent };
}

async function call(env, path, { method = "GET", body, cookie } = {}) {
  const headers = { "cf-connecting-ip": "203.0.113.20", "user-agent": "team-test" };
  if (body !== undefined) headers["content-type"] = "application/json";
  if (cookie) headers.cookie = cookie;
  const init = { method, headers, ...(body === undefined ? {} : { body: JSON.stringify(body) }) };
  const response = await worker.fetch(new Request(`${ORIGIN}${path}`, init), env, {
    waitUntil() {},
    passThroughOnException() {}
  });
  const text = await response.text();
  return { status: response.status, json: text ? JSON.parse(text) : null, text, headers: response.headers };
}

async function signIn(env, sent, email) {
  await call(env, "/api/access/request", { method: "POST", body: { email } });
  const token = String(sent.at(-1).text).match(/[?&]access=([A-Za-z0-9_-]+)/)[1];
  const verified = await call(env, "/api/access/verify", { method: "POST", body: { token } });
  const raw = verified.headers.getSetCookie().find((value) => value.startsWith("__Host-sfk_session="));
  return raw.split(";")[0];
}

async function addMember(db, owner, member, role) {
  const now = new Date().toISOString();
  await db
    .prepare(
      `INSERT INTO team_members (id, owner_email, member_email, role, status, created_at, updated_at) VALUES (?, ?, ?, ?,
        'active', ?, ?)`
    )
    .bind(crypto.randomUUID(), owner, member, role, now, now)
    .run();
}

test("role policy keeps billing with the owner and blocks viewer writes", () => {
  assert.equal(teamAccessDecision({ path: "/api/billing/portal", method: "GET", role: "admin" }).ok, false);
  assert.equal(teamAccessDecision({ path: "/api/passkeys", method: "POST", role: "admin" }).ok, false);
  assert.equal(teamAccessDecision({ path: "/api/reports", method: "GET", role: "viewer" }).ok, true);
  assert.equal(teamAccessDecision({ path: "/api/audits", method: "POST", role: "viewer" }).ok, false);
  assert.equal(teamAccessDecision({ path: "/api/audits", method: "POST", role: "editor" }).ok, true);
  assert.equal(teamAccessDecision({ path: "/api/team/members", method: "POST", role: "editor" }).ok, false);
  assert.equal(teamAccessDecision({ path: "/api/team/members", method: "POST", role: "admin" }).ok, true);
  assert.equal(teamAccessDecision({ path: "/api/team/workspace", method: "POST", role: "viewer" }).ok, true);
  assert.equal(teamAccessDecision({ path: "/api/beta/logout", method: "POST", role: "viewer" }).ok, true);
  for (const path of [
    "/api/analytics-sources",
    "/api/analytics-sources/site.com",
    "/api/channels/slack/connect",
    "/api/gohighlevel/connect",
    "/api/review-sources/facebook/connect",
    "/api/outreach/mailbox/connect",
    "/api/outreach/mailbox"
  ]) {
    assert.equal(teamAccessDecision({ path, method: "POST", role: "editor" }).ok, false, path);
    assert.equal(teamAccessDecision({ path, method: "POST", role: "admin" }).ok, true, path);
  }
  assert.equal(teamAccessDecision({ path: "/api/outreach/templates", method: "POST", role: "editor" }).ok, true);
});

test("a teammate signs in to the shared workspace, can switch back, and loses it when removed", async () => {
  const { env, db, sent } = makeEnv();
  await addMember(db, "owner@example.com", "mate@example.com", "viewer");

  const cookie = await signIn(env, sent, "mate@example.com");
  const session = await call(env, "/api/beta/session", { cookie });
  assert.equal(session.status, 200, session.text);
  assert.equal(session.json.ownerEmail, "owner@example.com");
  assert.equal(session.json.userEmail, "mate@example.com");
  assert.deepEqual(session.json.workspace, { owner: "owner@example.com", role: "viewer" });

  const team = await call(env, "/api/team", { cookie });
  assert.equal(team.status, 200, team.text);
  assert.equal(team.json.members[0].email, "mate@example.com");

  const blocked = await call(env, "/api/team/members", { method: "POST", cookie, body: { email: "x@example.com" } });
  assert.equal(blocked.status, 403);
  assert.match(blocked.json.error, /Viewers/);

  const listed = await call(env, "/api/team/workspaces", { cookie });
  assert.equal(listed.json.current, "owner@example.com");
  assert.deepEqual(
    listed.json.workspaces.map((item) => item.owner),
    ["", "owner@example.com"]
  );

  const own = await call(env, "/api/team/workspace", { method: "POST", cookie, body: { owner: "" } });
  assert.equal(own.status, 200, own.text);
  assert.equal((await call(env, "/api/beta/session", { cookie })).json.ownerEmail, "mate@example.com");

  const stranger = await call(env, "/api/team/workspace", {
    method: "POST",
    cookie,
    body: { owner: "other@example.com" }
  });
  assert.equal(stranger.status, 403);

  await call(env, "/api/team/workspace", { method: "POST", cookie, body: { owner: "owner@example.com" } });
  assert.equal((await call(env, "/api/beta/session", { cookie })).json.ownerEmail, "owner@example.com");
  await db
    .prepare(`UPDATE team_members SET status = 'revoked', revoked_at = ? WHERE member_email = ?`)
    .bind(new Date().toISOString(), "mate@example.com")
    .run();
  const after = await call(env, "/api/beta/session", { cookie });
  assert.equal(after.json.ownerEmail, "mate@example.com");
  assert.equal(after.json.workspace, null);
});

test("invite and assignment emails say who, what and where", () => {
  const invite = teamInviteMessage({ ownerEmail: "owner@example.com", role: "editor", appOrigin: ORIGIN });
  assert.equal(invite.subject, "You're invited to an SEO Fix Kit workspace");
  assert.match(invite.text, /choose Join/);
  assert.match(invite.text, /Workspace owner: owner@example.com/);
  assert.match(invite.text, /run audits, assign problems/);
  assert.match(invite.text, new RegExp(`${ORIGIN}/beta`));
  const assigned = teamAssignedMessage({
    assignerEmail: "owner@example.com",
    items: [{ title: "Missing title", pageLabel: "/pricing" }],
    reportId: "r1",
    appOrigin: ORIGIN
  });
  assert.equal(assigned.subject, "Assigned to you: Missing title");
  assert.match(assigned.text, /Missing title \(\/pricing\)/);
  assert.match(assigned.text, /\/beta\/reports\/r1/);
});
