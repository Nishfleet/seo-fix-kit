import assert from "node:assert/strict";
import test from "node:test";
import worker from "../worker/index.js";
import { canManageMember, canReachMember, zonedDay } from "../shared/team-access.js";
import { localizeEmail } from "../worker/lib/email-language.js";
import { lookupText } from "../shared/ui-language.js";
import { sendLifecycleEmails } from "../worker/lib/lifecycle-emails.js";
import {
  clientCommentMessage,
  teamAssignedMessage,
  teamDueMessage,
  teamInviteMessage,
  teamMentionMessage
} from "../worker/lib/team-emails.js";
import { createTestD1 } from "./support/d1.mjs";
import uiStrings from "../shared/ui-strings.json" with { type: "json" };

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

test("team emails translate every sentence and fall back to English when one is missing", async () => {
  const builds = [
    (t) => teamInviteMessage({ ownerEmail: OWNER, role: "admin", appOrigin: ORIGIN, hosts: ["alpha.dev"], t }),
    (t) => teamInviteMessage({ ownerEmail: OWNER, role: "viewer", appOrigin: ORIGIN, t }),
    (t) =>
      teamAssignedMessage({
        assignerEmail: OWNER,
        items: [{ title: "Missing title", dueOn: "2026-12-20" }],
        reportId: REPORT,
        appOrigin: ORIGIN,
        t
      }),
    (t) =>
      teamAssignedMessage({
        assignerEmail: OWNER,
        items: [{ title: "A" }, { title: "B" }],
        reportId: REPORT,
        appOrigin: ORIGIN,
        t
      }),
    (t) =>
      teamDueMessage({
        overdue: [{ title: "Old", host: "alpha.dev", dueOn: "2026-12-01" }],
        today: [{ title: "Now" }],
        tomorrow: [{ title: "Next" }],
        appOrigin: ORIGIN,
        t
      }),
    (t) => teamDueMessage({ today: [{ title: "Now" }], appOrigin: ORIGIN, t }),
    (t) => teamDueMessage({ tomorrow: [{ title: "Next" }], appOrigin: ORIGIN, t }),
    (t) => teamMentionMessage({ authorEmail: OWNER, issueTitle: "Missing title", body: "Look", link: ORIGIN, t }),
    (t) =>
      clientCommentMessage({ clientEmail: "c@client.dev", issueTitle: "Missing title", body: "Hi", link: ORIGIN, t })
  ];
  const known = new Set(uiStrings);
  const extracted = Object.fromEntries(uiStrings.map((text) => [text, text]));
  for (const build of builds) {
    const used = [];
    build((text) => {
      used.push(text);
      return text;
    });
    for (const text of used)
      assert.ok(known.has(text) || lookupText(text, extracted), `"${text}" is extracted for translation`);
    const layout = ["For help, email {0}."];
    for (const text of layout) assert.ok(known.has(text), `"${text}" is extracted for translation`);
    const dictionary = Object.fromEntries([...used, ...layout, "due {0}"].map((text) => [text, `[de] ${text}`]));
    const german = await localizeEmail(build, dictionary, "de");
    assert.equal(german.language, "de");
    assert.match(german.subject, /^\[de\] /);
    const partial = await localizeEmail(build, { [used[0]]: "x", other: "y" }, "de");
    assert.equal(partial.language, undefined);
  }
});

test("due dates count today in the workspace time zone, in the app and in emails", async () => {
  const { env, db, sent, owner } = await setup();
  const now = new Date("2026-12-06T20:00:00Z");
  assert.equal(zonedDay(now, "UTC"), "2026-12-06");
  assert.equal(zonedDay(now, "Asia/Tokyo"), "2026-12-07");
  assert.equal(zonedDay(now, "Not/AZone"), "2026-12-06");

  await db
    .prepare(
      `INSERT INTO workspace_settings (owner_email, time_zone, locale, language, created_at, updated_at) VALUES
        (?, 'Asia/Tokyo', NULL, NULL, ?, ?)`
    )
    .bind(OWNER, now.toISOString(), now.toISOString())
    .run();
  const board = await call(env, `/api/reports/${REPORT}/collaboration`, { cookie: owner });
  assert.equal(board.json.today, zonedDay(new Date(), "Asia/Tokyo"));

  await call(env, `/api/reports/${REPORT}/collaboration`, {
    method: "PATCH",
    cookie: owner,
    body: { items: [{ issueId: "f-title", assigneeEmail: "alpha@acme.dev", dueOn: "2026-12-07" }] }
  });
  const before = sent.length;
  await sendLifecycleEmails(env, { now, appOrigin: ORIGIN });
  const digest = sent
    .slice(before)
    .find((message) => message.to === "alpha@acme.dev" || message.to?.email === "alpha@acme.dev");
  assert.ok(digest, "the teammate gets a digest");
  assert.match(String(digest.subject), /due today/);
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

test("a teammate can stop the daily due fixes email from the link or the app", async () => {
  const { env, db, sent, owner } = await setup();
  await call(env, `/api/reports/${REPORT}/collaboration`, {
    method: "PATCH",
    cookie: owner,
    body: { items: [{ issueId: "f-title", assigneeEmail: "alpha@acme.dev", dueOn: "2026-12-06" }] }
  });
  const digests = () => sent.filter((message) => message.to === "alpha@acme.dev" && /due/.test(message.subject));
  await sendLifecycleEmails(env, { now: new Date("2026-12-06T08:00:00Z"), appOrigin: ORIGIN });
  const mail = digests().at(-1);
  assert.ok(mail, "the digest went out");
  const link = String(mail.text).match(/Stop these emails: (\S+)/)[1];
  assert.match(link, /\/email\/unsubscribe\/[a-f0-9]{48}\/team-due$/);
  assert.match(String(mail.html), /Stop these emails/);
  const path = new URL(link).pathname;
  const page = await worker.fetch(new Request(`${ORIGIN}${path}`), env, {
    waitUntil() {},
    passThroughOnException() {}
  });
  assert.equal(page.status, 200);
  assert.match(await page.text(), /Stop the daily due fixes email\?/);
  const confirmed = await worker.fetch(new Request(`${ORIGIN}${path}`, { method: "POST" }), env, {
    waitUntil() {},
    passThroughOnException() {}
  });
  assert.equal(confirmed.status, 200);
  const row = await db
    .prepare(`SELECT audit_emails, team_due_emails FROM email_preferences WHERE owner_email = ?`)
    .bind("alpha@acme.dev")
    .first();
  assert.equal(row.team_due_emails, "off");
  assert.equal(row.audit_emails, "on", "other emails are untouched");
  const count = digests().length;
  await sendLifecycleEmails(env, { now: new Date("2026-12-07T08:00:00Z"), appOrigin: ORIGIN });
  assert.equal(digests().length, count, "no digest after opting out");

  const mate = await session(env, sent, "alpha@acme.dev");
  const settings = await call(env, "/api/account/email-preferences", { cookie: mate });
  assert.equal(settings.json.teammate, true, settings.text);
  assert.equal(settings.json.teamDueEmails, false);
  const back = await call(env, "/api/account/email-preferences", {
    method: "POST",
    cookie: mate,
    body: { teamDueEmails: true }
  });
  assert.equal(back.status, 200, back.text);
  assert.equal(back.json.teamDueEmails, true);
  const ownerSetting = await call(env, "/api/account/email-preferences", {
    method: "POST",
    cookie: mate,
    body: { auditEmails: false }
  });
  assert.equal(ownerSetting.status, 403, ownerSetting.text);
  const ownerRow = await db
    .prepare(`SELECT audit_emails FROM email_preferences WHERE owner_email = ?`)
    .bind(OWNER)
    .first();
  assert.notEqual(ownerRow?.audit_emails, "off", "a teammate can't turn off the owner's audit emails");
});
