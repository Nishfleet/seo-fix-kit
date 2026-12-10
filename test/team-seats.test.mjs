import assert from "node:assert/strict";
import test from "node:test";
import worker from "../worker/index.js";
import { createTestD1 } from "./support/d1.mjs";
import { workspacePeople } from "../worker/routes/comments.js";

const ORIGIN = "https://seofixkit.test";
const OWNER = "owner@example.com";

function makeEnv(extra = {}) {
  const sent = [];
  const env = {
    WAITLIST_DB: createTestD1(),
    SEOFIXKIT_EMAIL_FROM: "SEO Fix Kit <support@seofixkit.com>",
    EMAIL: {
      async send(message) {
        sent.push(message);
        return { messageId: `message-${sent.length}` };
      }
    },
    ...extra
  };
  return { env, sent };
}

async function call(env, path, { method = "GET", body, cookie } = {}) {
  const headers = { "cf-connecting-ip": "203.0.113.30", "user-agent": "seat-test" };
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
  return verified.headers
    .getSetCookie()
    .find((value) => value.startsWith("__Host-sfk_session="))
    .split(";")[0];
}

async function addMembers(env, count) {
  const emails = [];
  for (let index = 0; index < count; index += 1) {
    const email = `mate${index}@example.com`;
    const created = new Date(Date.UTC(2026, 0, 1, 0, index)).toISOString();
    await env.WAITLIST_DB.prepare(
      `INSERT INTO team_members (id, owner_email, member_email, role, status, created_at, updated_at) VALUES (?, ?, ?,
        'editor', 'active', ?, ?)`
    )
      .bind(`member-${String(count - index).padStart(2, "0")}`, OWNER, email, created, new Date().toISOString())
      .run();
    emails.push(email);
  }
  return emails;
}

test("only the first teammates by join date keep a seat, and the owner sees who is over", async () => {
  const { env, sent } = makeEnv();
  const emails = await addMembers(env, 12);

  const first = await signIn(env, sent, emails[9]);
  const seated = await call(env, "/api/beta/session", { cookie: first });
  assert.equal(seated.json.ownerEmail, OWNER, seated.text);

  const late = await signIn(env, sent, emails[10]);
  const unseated = await call(env, "/api/beta/session", { cookie: late });
  assert.equal(unseated.json.ownerEmail, emails[10], unseated.text);
  const listed = await call(env, "/api/team/workspaces", { cookie: late });
  assert.deepEqual(
    (listed.json.workspaces || []).filter((item) => item.owner === OWNER),
    [],
    "an unseated teammate is not offered the workspace"
  );
  const switched = await call(env, "/api/team/workspace", { method: "POST", cookie: late, body: { owner: OWNER } });
  assert.notEqual(switched.status, 200, switched.text);

  const owner = await signIn(env, sent, OWNER);
  const team = await call(env, "/api/team", { cookie: owner });
  assert.equal(team.status, 200, team.text);
  assert.equal(team.json.seatLimit, 10);
  const over = team.json.members.filter((member) => member.overLimit).map((member) => member.email);
  assert.deepEqual(over.sort(), [emails[10], emails[11]]);
  const people = (await workspacePeople(env, OWNER, "")).map((person) => person.email);
  assert.ok(people.includes(emails[9]));
  assert.ok(!people.includes(emails[10]), "a teammate without a seat can't be mentioned");
});

test("after a cancellation with paid plans required, no teammate keeps workspace access", async () => {
  const { env, sent } = makeEnv({ SEOFIXKIT_TEASER_REPORTS: "true" });
  const emails = await addMembers(env, 2);

  const mate = await signIn(env, sent, emails[0]);
  const session = await call(env, "/api/beta/session", { cookie: mate });
  assert.equal(session.json.ownerEmail, emails[0], session.text);

  const owner = await signIn(env, sent, OWNER);
  const team = await call(env, "/api/team", { cookie: owner });
  assert.equal(team.status, 200, team.text);
  assert.equal(team.json.seatLimit, 0);
  assert.equal(team.json.members.filter((member) => member.overLimit).length, 2);
});
