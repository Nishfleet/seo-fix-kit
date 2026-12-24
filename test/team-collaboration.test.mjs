import assert from "node:assert/strict";
import test from "node:test";
import worker from "../worker/index.js";
import { canManageMember, canReachMember } from "../shared/team-access.js";
import { createTestD1 } from "./support/d1.mjs";

const ORIGIN = "https://seofixkit.test";
const OWNER = "owner@acme.dev";
const ADMIN = "admin@acme.dev";
const REPORT = "report-alpha-0001";
const FINDINGS = [
  { id: "f-title", title: "Missing title", severity: "critical", pageLabel: "/", fix: "Add a title." },
  { id: "f-desc", title: "Missing description", severity: "warning", pageLabel: "/pricing", fix: "Add one." }
];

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
  const headers = { "cf-connecting-ip": "203.0.113.31", "user-agent": "team-sweep-test" };
  if (body !== undefined) headers["content-type"] = "application/json";
  if (cookie) headers.cookie = cookie;
  const init = { method, headers, ...(body === undefined ? {} : { body: JSON.stringify(body) }) };
  const response = await worker.fetch(new Request(`${ORIGIN}${path}`, init), env, {
    waitUntil() {},
    passThroughOnException() {}
  });
  const text = await response.text();
  return { status: response.status, json: text ? JSON.parse(text) : null, text };
}

async function session(env, sent, email) {
  await call(env, "/api/access/request", { method: "POST", body: { email } });
  const token = String(sent.at(-1).text).match(/[?&]access=([A-Za-z0-9_-]+)/)[1];
  const response = await worker.fetch(
    new Request(`${ORIGIN}/api/access/verify`, {
      method: "POST",
      headers: { "content-type": "application/json", "cf-connecting-ip": "203.0.113.31" },
      body: JSON.stringify({ token })
    }),
    env,
    { waitUntil() {}, passThroughOnException() {} }
  );
  return response.headers
    .getSetCookie()
    .find((value) => value.startsWith("__Host-sfk_session="))
    .split(";")[0];
}

async function addMember(db, email, role, hosts) {
  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  await db
    .prepare(
      `INSERT INTO team_members (id, owner_email, member_email, member_name, role, status, created_at, updated_at)
        VALUES (?, ?, ?, NULL, ?, 'active', ?, ?)`
    )
    .bind(id, OWNER, email, role, now, now)
    .run();
  for (const host of hosts) {
    await db
      .prepare(`INSERT INTO team_member_hosts (owner_email, member_email, host, created_at) VALUES (?, ?, ?, ?)`)
      .bind(OWNER, email, host, now)
      .run();
  }
  return id;
}

async function setup() {
  const { env, db, sent } = makeEnv();
  const now = new Date().toISOString();
  await db
    .prepare(
      `INSERT INTO audit_reports (id, url, origin, score, summary_json, report_json, created_at, updated_at,
        owner_email, target_host) VALUES (?, ?, ?, 70, '{}', ?, ?, ?, ?, ?)`
    )
    .bind(
      REPORT,
      "https://alpha.dev/",
      "https://alpha.dev/",
      JSON.stringify({ id: REPORT, url: "https://alpha.dev/", score: 70, findings: FINDINGS }),
      now,
      now,
      OWNER,
      "alpha.dev"
    )
    .run();
  for (const host of ["alpha.dev", "bravo.dev"]) {
    await db
      .prepare(
        `INSERT INTO site_claims (id, owner_email, host, verification_token, status, created_at, updated_at) VALUES
          (?, ?, ?, ?, 'verified', ?, ?)`
      )
      .bind(crypto.randomUUID(), OWNER, host, crypto.randomUUID(), now, now)
      .run();
  }
  const owner = await session(env, sent, OWNER);
  await addMember(db, ADMIN, "admin", ["alpha.dev"]);
  const ids = {
    everywhere: await addMember(db, "all@acme.dev", "editor", []),
    bravo: await addMember(db, "bravo@acme.dev", "editor", ["bravo.dev"]),
    mixed: await addMember(db, "mixed@acme.dev", "editor", ["alpha.dev", "bravo.dev"]),
    alpha: await addMember(db, "alpha@acme.dev", "editor", ["alpha.dev"])
  };
  const admin = await session(env, sent, ADMIN);
  return { env, db, sent, owner, admin, ids };
}

test("a site-limited admin manages only teammates inside their own sites", async () => {
  const { env, admin, ids } = await setup();
  for (const key of ["everywhere", "bravo", "mixed"]) {
    const changed = await call(env, `/api/team/members/${ids[key]}`, {
      method: "PATCH",
      cookie: admin,
      body: { role: "admin" }
    });
    assert.equal(changed.status, 403, `${key}: ${changed.text}`);
    const removed = await call(env, `/api/team/members/${ids[key]}`, { method: "DELETE", cookie: admin });
    assert.equal(removed.status, 403, `${key}: ${removed.text}`);
  }
  const widened = await call(env, `/api/team/members/${ids.alpha}`, {
    method: "PATCH",
    cookie: admin,
    body: { hosts: ["alpha.dev", "bravo.dev"] }
  });
  assert.ok([400, 403].includes(widened.status), widened.text);
  const viewer = await call(env, `/api/team/members/${ids.alpha}`, {
    method: "PATCH",
    cookie: admin,
    body: { role: "viewer" }
  });
  assert.equal(viewer.status, 200, viewer.text);
  assert.equal((await call(env, `/api/team/members/${ids.alpha}`, { method: "DELETE", cookie: admin })).status, 200);

  assert.equal(canManageMember(null, []), true);
  assert.equal(canManageMember(["alpha.dev"], []), false);
  assert.equal(canManageMember(["alpha.dev"], ["alpha.dev"]), true);
  assert.equal(canReachMember([], ""), true);
  assert.equal(canReachMember(["alpha.dev"], ""), false);
  assert.equal(canReachMember(["alpha.dev"], "https://www.alpha.dev/"), true);
  assert.equal(canReachMember(["alpha.dev"], "bravo.dev"), false);
});

test("removing a teammate unassigns their fixes", async () => {
  const { env, db, owner, ids } = await setup();
  const saved = await call(env, `/api/reports/${REPORT}/collaboration`, {
    method: "PATCH",
    cookie: owner,
    body: { items: [{ issueId: "f-title", assigneeEmail: "alpha@acme.dev", dueOn: "2026-12-20" }] }
  });
  assert.equal(saved.status, 200, saved.text);
  const removed = await call(env, `/api/team/members/${ids.alpha}`, { method: "DELETE", cookie: owner });
  assert.equal(removed.status, 200, removed.text);
  const row = await db
    .prepare(`SELECT assignee_email, due_on FROM issue_collaboration WHERE report_id = ? AND issue_id = ?`)
    .bind(REPORT, "f-title")
    .first();
  assert.equal(row.assignee_email, null);
  assert.equal(row.due_on, "2026-12-20");
});

test("deleted comments don't count toward the report's comment limit", async () => {
  const { env, db, owner } = await setup();
  const now = new Date().toISOString();
  for (let index = 0; index < 1000; index += 1) {
    await db
      .prepare(
        `INSERT INTO issue_comments (id, owner_email, report_id, issue_id, author_email, body, created_at, deleted_at)
          VALUES (?, ?, ?, 'f-title', ?, 'old', ?, ?)`
      )
      .bind(crypto.randomUUID(), OWNER, REPORT, OWNER, now, now)
      .run();
  }
  const posted = await call(env, `/api/reports/${REPORT}/comments`, {
    method: "POST",
    cookie: owner,
    body: { issueId: "f-title", body: "Still room to talk." }
  });
  assert.equal(posted.status, 200, posted.text);
});

test("mentions only reach teammates who can see the report's site", async () => {
  const { env, sent, owner } = await setup();
  const listed = await call(env, `/api/reports/${REPORT}/comments`, { cookie: owner });
  const people = listed.json.people.map((person) => person.email).sort();
  assert.ok(people.includes("alpha@acme.dev") && people.includes("all@acme.dev"));
  assert.ok(!people.includes("bravo@acme.dev"), "a bravo-only teammate isn't offered on an alpha report");
  const before = sent.length;
  const posted = await call(env, `/api/reports/${REPORT}/comments`, {
    method: "POST",
    cookie: owner,
    body: { issueId: "f-title", body: "@bravo@acme.dev and @alpha@acme.dev take a look" }
  });
  assert.equal(posted.status, 200, posted.text);
  assert.deepEqual(posted.json.mentioned, ["alpha@acme.dev"]);
  const recipients = sent.slice(before).map((message) => message.to);
  assert.ok(!recipients.includes("bravo@acme.dev"));
});
