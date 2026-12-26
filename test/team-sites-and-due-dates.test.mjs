import assert from "node:assert/strict";
import test from "node:test";
import worker from "../worker/index.js";
import { canSeeHost, cleanDueOn, sortByDueOn } from "../shared/team-access.js";
import { myFixes } from "../src/lib/repair-board.js";
import { buildAuditEmail, overdueFixCount } from "../worker/lib/audit-emails.js";
import { sendLifecycleEmails } from "../worker/lib/lifecycle-emails.js";
import { backfillReportCounts } from "../worker/lib/report-counts.js";
import { createTestD1 } from "./support/d1.mjs";

const ORIGIN = "https://seofixkit.test";
const OWNER = "owner@acme.dev";
const MATE = "mate@studio.dev";
const REPORT_A = "report-alpha-0001";
const REPORT_B = "report-bravo-0001";
const SCHEDULE_A = "11111111-1111-4111-8111-111111111111";
const SCHEDULE_B = "22222222-2222-4222-8222-222222222222";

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
  const headers = { "cf-connecting-ip": "203.0.113.30", "user-agent": "team-sites-test" };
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

const FINDINGS = [
  { id: "f-title", title: "Missing title", severity: "critical", pageLabel: "/", fix: "Add a title." },
  { id: "f-desc", title: "Missing description", severity: "warning", pageLabel: "/pricing", fix: "Add one." },
  { id: "f-alt", title: "Images without alt text", severity: "notice", pageLabel: "/blog", fix: "Add alt." },
  { id: "f-h1", title: "Two H1 headings", severity: "notice", pageLabel: "/about", fix: "Keep one." }
];

async function seed(db) {
  const now = new Date().toISOString();
  for (const [id, host] of [
    [REPORT_A, "alpha.dev"],
    [REPORT_B, "bravo.dev"]
  ]) {
    const url = `https://${host}/`;
    await db
      .prepare(
        `INSERT INTO audit_reports (id, url, origin, score, summary_json, report_json, created_at, updated_at,
          owner_email, target_host) VALUES (?, ?, ?, 70, '{}', ?, ?, ?, ?, ?)`
      )
      .bind(id, url, url, JSON.stringify({ id, url, score: 70, findings: FINDINGS }), now, now, OWNER, host)
      .run();
  }
  for (const [id, host] of [
    [SCHEDULE_A, "alpha.dev"],
    [SCHEDULE_B, "bravo.dev"]
  ]) {
    await db
      .prepare(
        `INSERT INTO audit_schedules (id, owner_email, target_url, target_host, next_run_at, created_at, updated_at)
          VALUES (?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(id, OWNER, `https://${host}/`, host, now, now, now)
      .run();
  }
  for (const host of ["alpha.dev", "bravo.dev"]) {
    await db
      .prepare(
        `INSERT INTO site_claims (id, owner_email, host, verification_token, status, created_at, updated_at) VALUES
          (?, ?, ?, ?, 'verified', ?, ?)`
      )
      .bind(crypto.randomUUID(), OWNER, host, crypto.randomUUID(), now, now)
      .run();
  }
}

async function setup() {
  const { env, db, sent } = makeEnv();
  await seed(db);
  const owner = await signIn(env, sent, OWNER);
  const added = await call(env, "/api/team/members", {
    method: "POST",
    cookie: owner,
    body: { email: MATE, role: "editor", hosts: ["https://www.alpha.dev/"] }
  });
  assert.equal(added.status, 200, added.text);
  assert.deepEqual(added.json.member.hosts, ["alpha.dev"]);
  assert.equal(added.json.member.status, "invited");
  const invitee = await signIn(env, sent, MATE);
  const joined = await call(env, "/api/team/invites", {
    method: "POST",
    cookie: invitee,
    body: { owner: OWNER, accept: true }
  });
  assert.equal(joined.status, 200, joined.text);
  const mate = await signIn(env, sent, MATE);
  return { env, db, sent, owner, mate, memberId: added.json.member.id };
}

test("a member limited to one site can't read, schedule or apply on another site", async () => {
  const { env, mate } = await setup();
  assert.equal((await call(env, "/api/beta/session", { cookie: mate })).json.ownerEmail, OWNER);

  const allowed = await call(env, `/api/reports/${REPORT_A}/collaboration`, { cookie: mate });
  assert.equal(allowed.status, 200, allowed.text);

  for (const [path, method, body] of [
    [`/api/reports/${REPORT_B}`, "GET"],
    [`/api/reports/${REPORT_B}/collaboration`, "GET"],
    [`/api/reports/${REPORT_B}/repair-actions`, "POST", { issueId: "f-title", actionMode: "self_serve" }],
    [`/api/reports/${REPORT_B}/share`, "POST", {}],
    [`/api/reports/${REPORT_B}/cms-fixes`, "GET"],
    [`/api/audit/schedules/${SCHEDULE_B}`, "DELETE"],
    [`/api/audit/schedules/${SCHEDULE_B}/clients`, "PUT", { clientEmails: [] }],
    ["/api/audit/schedules", "POST", { url: "https://bravo.dev/" }],
    ["/api/audit", "POST", { url: "https://bravo.dev/" }],
    ["/api/sites/bravo.dev/notes", "GET"]
  ]) {
    const response = await call(env, path, { method, cookie: mate, body });
    assert.equal(response.status, 403, `${method} ${path}: ${response.text}`);
    assert.match(response.json.error, /don't have access to this site/);
  }

  const paused = await call(env, `/api/audit/schedules/${SCHEDULE_A}`, { method: "DELETE", cookie: mate });
  assert.equal(paused.status, 200, paused.text);
});

test("report, schedule and site lists hide sites the member can't see", async () => {
  const { env, owner, mate } = await setup();
  const reports = await call(env, "/api/reports", { cookie: mate });
  assert.equal(reports.status, 200, reports.text);
  assert.deepEqual(
    reports.json.reports.map((item) => item.id),
    [REPORT_A]
  );
  const schedules = await call(env, "/api/audit/schedules", { cookie: mate });
  assert.deepEqual(
    schedules.json.schedules.map((item) => item.targetHost || item.target_host || new URL(item.targetUrl).hostname),
    ["alpha.dev"]
  );
  const sites = await call(env, "/api/sites", { cookie: mate });
  assert.deepEqual(
    sites.json.sites.map((item) => item.host),
    ["alpha.dev"]
  );
  const team = await call(env, "/api/team", { cookie: mate });
  assert.deepEqual(team.json.sites, ["alpha.dev"]);

  const ownerReports = await call(env, "/api/reports", { cookie: owner });
  assert.equal(ownerReports.json.reports.length, 2);
  const ownerTeam = await call(env, "/api/team", { cookie: owner });
  assert.deepEqual(ownerTeam.json.sites, ["alpha.dev", "bravo.dev"]);
});

test("an empty site list means every site, and edits replace the list", async () => {
  const { env, owner, mate, memberId } = await setup();
  const unknown = await call(env, `/api/team/members/${memberId}`, {
    method: "PATCH",
    cookie: owner,
    body: { hosts: ["nowhere.dev"] }
  });
  assert.equal(unknown.status, 400);
  assert.match(unknown.json.error, /isn't a site in this workspace/);

  const self = await call(env, `/api/team/members/${memberId}`, {
    method: "PATCH",
    cookie: mate,
    body: { hosts: [] }
  });
  assert.equal(self.status, 403);

  const opened = await call(env, `/api/team/members/${memberId}`, {
    method: "PATCH",
    cookie: owner,
    body: { role: "viewer", hosts: [] }
  });
  assert.equal(opened.status, 200, opened.text);
  assert.deepEqual(opened.json.member.hosts, []);
  assert.equal(opened.json.member.role, "viewer");

  const reports = await call(env, "/api/reports", { cookie: mate });
  assert.equal(reports.json.reports.length, 2);
  assert.equal((await call(env, `/api/reports/${REPORT_B}/collaboration`, { cookie: mate })).status, 200);
  assert.equal(canSeeHost([], "bravo.dev"), true);
  assert.equal(canSeeHost(["alpha.dev"], "https://www.alpha.dev/x"), true);
  assert.equal(canSeeHost(["alpha.dev"], "bravo.dev"), false);

  const roleOnly = await call(env, `/api/team/members/${memberId}`, {
    method: "PATCH",
    cookie: owner,
    body: { hosts: ["bravo.dev"] }
  });
  assert.deepEqual(roleOnly.json.member.hosts, ["bravo.dev"]);
  const kept = await call(env, `/api/team/members/${memberId}`, {
    method: "PATCH",
    cookie: owner,
    body: { role: "editor" }
  });
  assert.deepEqual(kept.json.member.hosts, ["bravo.dev"]);
});

test("due dates are validated, saved, and only go to teammates who can see the site", async () => {
  const { env, owner, sent } = await setup();
  assert.deepEqual(cleanDueOn("2026-02-30"), { ok: false, error: "Pick a real due date, like 2026-12-31." });
  assert.deepEqual(cleanDueOn(""), { ok: true, dueOn: "" });
  assert.equal(cleanDueOn("0002-01-05", { today: "2026-12-25" }).ok, false);
  assert.equal(cleanDueOn("2024-12-31", { today: "2026-12-25" }).ok, false);
  assert.equal(cleanDueOn("2025-01-01", { today: "2026-12-25" }).ok, true);
  assert.equal(cleanDueOn("2037-01-01", { today: "2026-12-25" }).ok, false);
  assert.deepEqual(cleanDueOn("2024-03-01", { today: "2026-12-25", keep: "2024-03-01" }), {
    ok: true,
    dueOn: "2024-03-01"
  });

  const bad = await call(env, `/api/reports/${REPORT_A}/collaboration`, {
    method: "PATCH",
    cookie: owner,
    body: { items: [{ issueId: "f-title", assigneeEmail: MATE, dueOn: "2026-13-01" }] }
  });
  assert.equal(bad.status, 400);
  assert.match(bad.json.error, /real due date/);

  const hidden = await call(env, `/api/reports/${REPORT_B}/collaboration`, {
    method: "PATCH",
    cookie: owner,
    body: { items: [{ issueId: "f-title", assigneeEmail: MATE, dueOn: "2026-12-20" }] }
  });
  assert.equal(hidden.status, 400);
  assert.match(hidden.json.error, /can see this site/);
  const otherSite = await call(env, `/api/reports/${REPORT_B}/collaboration`, { cookie: owner });
  assert.deepEqual(otherSite.json.members, []);

  const before = sent.length;
  const saved = await call(env, `/api/reports/${REPORT_A}/collaboration`, {
    method: "PATCH",
    cookie: owner,
    body: { items: [{ issueId: "f-title", assigneeEmail: MATE, dueOn: "2026-12-20" }] }
  });
  assert.equal(saved.status, 200, saved.text);
  assert.equal(saved.json.issues.find((issue) => issue.issueId === "f-title").dueOn, "2026-12-20");
  assert.match(String(sent.at(-1).text), /Missing title \(\/\) · Due: 20 Dec 2026/);
  assert.equal(sent.length, before + 1);

  const untouched = await call(env, `/api/reports/${REPORT_A}/collaboration`, {
    method: "PATCH",
    cookie: owner,
    body: { items: [{ issueId: "f-title", assigneeEmail: MATE, status: "in_progress" }] }
  });
  assert.equal(untouched.json.issues.find((issue) => issue.issueId === "f-title").dueOn, "2026-12-20");

  const cleared = await call(env, `/api/reports/${REPORT_A}/collaboration`, {
    method: "PATCH",
    cookie: owner,
    body: { items: [{ issueId: "f-title", assigneeEmail: MATE, dueOn: "" }] }
  });
  assert.equal(cleared.json.issues.find((issue) => issue.issueId === "f-title").dueOn, "");
});

test("My fixes lists the signed-in teammate's open fixes by due date", async () => {
  const { env, owner, mate } = await setup();
  const saved = await call(env, `/api/reports/${REPORT_A}/collaboration`, {
    method: "PATCH",
    cookie: owner,
    body: {
      items: [
        { issueId: "f-title", assigneeEmail: MATE, dueOn: "2026-12-30" },
        { issueId: "f-desc", assigneeEmail: MATE, dueOn: "2026-12-10" },
        { issueId: "f-alt", assigneeEmail: MATE, dueOn: "" },
        { issueId: "f-h1", assigneeEmail: MATE, dueOn: "2026-12-01", status: "fixed" }
      ]
    }
  });
  assert.equal(saved.status, 200, saved.text);
  const mine = await call(env, "/api/team/my-fixes", { cookie: mate });
  assert.equal(mine.status, 200, mine.text);
  assert.deepEqual(
    mine.json.fixes.map((fix) => [fix.title, fix.dueOn, fix.host]),
    [
      ["Missing description", "2026-12-10", "alpha.dev"],
      ["Missing title", "2026-12-30", "alpha.dev"],
      ["Images without alt text", "", "alpha.dev"]
    ]
  );
  assert.deepEqual((await call(env, "/api/team/my-fixes", { cookie: owner })).json.fixes, []);

  const board = [
    { issueId: "a", assigneeEmail: MATE, status: "open", dueOn: "" },
    { issueId: "b", assigneeEmail: MATE, status: "drafted", dueOn: "2026-12-09" },
    { issueId: "c", assigneeEmail: "other@studio.dev", status: "open", dueOn: "2026-12-01" },
    { issueId: "d", assigneeEmail: MATE, status: "open", dueOn: "2026-12-07" },
    { issueId: "e", assigneeEmail: MATE, status: "fixed", dueOn: "2026-12-02" }
  ];
  assert.deepEqual(
    myFixes(board, MATE).map((issue) => issue.issueId),
    ["d", "b", "a"]
  );
  assert.deepEqual(
    sortByDueOn([{ dueOn: "" }, { dueOn: "2026-01-02" }]).map((item) => item.dueOn),
    ["2026-01-02", ""]
  );
});

test("the due-tomorrow and overdue email goes out once a day per teammate", async () => {
  const { env, db, owner, sent } = await setup();
  await call(env, `/api/reports/${REPORT_A}/collaboration`, {
    method: "PATCH",
    cookie: owner,
    body: {
      items: [
        { issueId: "f-title", assigneeEmail: MATE, dueOn: "2026-12-03" },
        { issueId: "f-desc", assigneeEmail: MATE, dueOn: "2026-12-06" },
        { issueId: "f-alt", assigneeEmail: MATE, dueOn: "2026-12-20" },
        { issueId: "f-h1", assigneeEmail: MATE, dueOn: "2026-12-01", status: "fixed" }
      ]
    }
  });
  const now = new Date("2026-12-05T08:00:00Z");
  const dueMails = () => sent.filter((message) => message.to === MATE && /overdue|due/.test(message.subject));
  const before = dueMails().length;

  const { sent: first } = await sendLifecycleEmails(env, { now, appOrigin: ORIGIN });
  assert.ok(first.includes(`team-due:2026-12-05 ${MATE}`), first.join(", "));
  const mail = dueMails().at(-1);
  assert.equal(dueMails().length, before + 1);
  assert.equal(mail.subject, "You have overdue fixes");
  assert.match(String(mail.text), /Overdue \(1\):\n- Missing title · alpha\.dev · due 3 Dec 2026/);
  assert.match(String(mail.text), /Due tomorrow \(1\):\n- Missing description · alpha\.dev/);
  assert.doesNotMatch(String(mail.text), /Images without alt text|Two H1 headings/);

  await sendLifecycleEmails(env, { now: new Date("2026-12-05T20:00:00Z"), appOrigin: ORIGIN });
  assert.equal(dueMails().length, before + 1);

  await sendLifecycleEmails(env, { now: new Date("2026-12-06T08:00:00Z"), appOrigin: ORIGIN });
  assert.equal(dueMails().length, before + 2);

  await db.prepare(`DELETE FROM team_member_hosts WHERE member_email = ?`).bind(MATE).run();
  await db
    .prepare(`INSERT INTO team_member_hosts (owner_email, member_email, host, created_at) VALUES (?, ?, ?, ?)`)
    .bind(OWNER, MATE, "bravo.dev", new Date().toISOString())
    .run();
  await sendLifecycleEmails(env, { now: new Date("2026-12-07T08:00:00Z"), appOrigin: ORIGIN });
  assert.equal(dueMails().length, before + 2);
});

test("the weekly check email shows how many assigned fixes are overdue", async () => {
  const { env, owner } = await setup();
  await call(env, `/api/reports/${REPORT_A}/collaboration`, {
    method: "PATCH",
    cookie: owner,
    body: {
      items: [
        { issueId: "f-title", assigneeEmail: MATE, dueOn: "2026-12-01" },
        { issueId: "f-desc", assigneeEmail: MATE, dueOn: "2026-12-02" },
        { issueId: "f-alt", assigneeEmail: MATE, dueOn: "2026-12-30" }
      ]
    }
  });
  assert.equal(await overdueFixCount(env, OWNER, "alpha.dev", "2026-12-05"), 2);
  assert.equal(await overdueFixCount(env, OWNER, "bravo.dev", "2026-12-05"), 0);

  const report = { id: REPORT_A, url: "https://alpha.dev/", score: 70, findings: FINDINGS };
  const job = { owner_email: OWNER, schedule_id: SCHEDULE_A, target_url: "https://alpha.dev/" };
  const weekly = buildAuditEmail({
    report,
    job,
    appOrigin: ORIGIN,
    unsubscribeUrl: `${ORIGIN}/email/unsubscribe/x`,
    locked: false,
    overdueCount: 2
  });
  assert.equal(weekly.tag, "weekly-check");
  assert.match(weekly.text, /2 assigned fixes are overdue on alpha\.dev\./);
  assert.match(weekly.html, /2 assigned fixes are overdue on alpha\.dev\./);
  const quiet = buildAuditEmail({ report, job, appOrigin: ORIGIN, unsubscribeUrl: "", locked: false });
  assert.doesNotMatch(quiet.text, /overdue/);
});

test("a member limited to one site only sees and changes that agency client", async () => {
  const { env, db, owner, mate } = await setup();
  const now = new Date().toISOString();
  await db
    .prepare(
      `INSERT INTO offer_entitlements (id, owner_email, offer_key, status, created_at, updated_at) VALUES
        ('ent-agency', ?, 'agency_workspace', 'active', ?, ?)`
    )
    .bind(OWNER, now, now)
    .run();
  for (const [id, host] of [
    ["portal-alpha", "alpha.dev"],
    ["portal-bravo", "bravo.dev"]
  ]) {
    await db
      .prepare(`INSERT INTO client_portal_users (id, owner_email, host, email, created_at) VALUES (?, ?, ?, ?, ?)`)
      .bind(id, OWNER, host, `boss@${host}`, now)
      .run();
  }
  for (const [id, report, host] of [
    ["prop-alpha", REPORT_A, "alpha.dev"],
    ["prop-bravo", REPORT_B, "bravo.dev"]
  ]) {
    await db
      .prepare(
        `INSERT INTO agency_proposals (id, owner_email, report_id, host, title, items_json, created_at, updated_at)
          VALUES (?, ?, ?, ?, 'Fix plan', '[]', ?, ?)`
      )
      .bind(id, OWNER, report, host, now, now)
      .run();
  }

  const clients = await call(env, "/api/agency/clients", { cookie: mate });
  assert.equal(clients.status, 200, clients.text);
  assert.deepEqual(
    clients.json.clients.map((client) => client.host),
    ["alpha.dev"]
  );
  assert.doesNotMatch(clients.text, /boss@bravo\.dev/);
  const proposals = await call(env, "/api/agency/proposals", { cookie: mate });
  assert.deepEqual(
    proposals.json.proposals.map((item) => item.host),
    ["alpha.dev"]
  );

  for (const [path, method, body] of [
    ["/api/agency/clients/bravo.dev", "PATCH", { name: "Taken" }],
    ["/api/agency/clients/bravo.dev/log", "GET"],
    ["/api/agency/clients/bravo.dev/log", "POST", { note: "hi" }],
    ["/api/agency/clients/bravo.dev/portal-users", "POST", { email: "spy@evil.dev" }],
    ["/api/agency/clients/bravo.dev/access", "PUT", { item: "gsc", status: "done" }],
    ["/api/agency/portal-users/portal-bravo", "DELETE"],
    ["/api/agency/proposals/prop-bravo", "DELETE"],
    ["/api/analytics-sources/bravo.dev", "DELETE"]
  ]) {
    const response = await call(env, path, { method, cookie: mate, body });
    assert.equal(response.status, 403, `${method} ${path}: ${response.text}`);
  }
  const log = await call(env, "/api/agency/clients/alpha.dev/log", { cookie: mate });
  assert.equal(log.status, 200, log.text);

  const ownerClients = await call(env, "/api/agency/clients", { cookie: owner });
  assert.deepEqual(ownerClients.json.clients.map((client) => client.host).sort(), ["alpha.dev", "bravo.dev"]);
  const ownerProposals = await call(env, "/api/agency/proposals", { cookie: owner });
  assert.equal(ownerProposals.json.proposals.length, 2);
});

test("removing a site revokes it and stops its background work", async () => {
  const { env, db, owner, mate } = await setup();
  const now = new Date().toISOString();
  db.insert("ai_visibility_sites", {
    id: "aiv-bravo",
    owner_email: OWNER,
    target_host: "bravo.dev",
    brand_json: "{}",
    status: "active",
    next_run_at: now,
    created_at: now,
    updated_at: now
  });
  db.insert("rank_daily_sites", { owner_email: OWNER, site_domain: "bravo.dev", market: "us", updated_at: now });
  db.insert("autopilot_sites", {
    owner_email: OWNER,
    site_host: "bravo.dev",
    enabled: 1,
    created_at: now,
    updated_at: now
  });
  db.insert("agent_desks", { target_host: "bravo.dev", owner_email: OWNER, created_at: now, updated_at: now });
  db.insert("callrail_connections", { owner_email: OWNER, config_sealed: "x", created_at: now });

  const editor = await call(env, "/api/sites/bravo.dev", { method: "DELETE", cookie: mate });
  assert.equal(editor.status, 403);
  const removed = await call(env, "/api/sites/www.bravo.dev", { method: "DELETE", cookie: owner });
  assert.equal(removed.status, 200, removed.text);
  assert.deepEqual(removed.json.stopped, { schedules: 1, aiVisibility: 1, rankSites: 1, autopilot: 1, agentDesks: 1 });
  assert.equal(db.rows(`SELECT status FROM audit_schedules WHERE id = ?`, SCHEDULE_B)[0].status, "paused");
  assert.equal(db.rows(`SELECT status FROM audit_schedules WHERE id = ?`, SCHEDULE_A)[0].status, "active");
  assert.equal(db.rows(`SELECT status FROM ai_visibility_sites`)[0].status, "paused");
  assert.equal(db.rows(`SELECT enabled FROM rank_daily_sites`)[0].enabled, 0);
  assert.equal(db.rows(`SELECT enabled FROM autopilot_sites`)[0].enabled, 0);
  assert.equal(db.rows(`SELECT enabled FROM agent_desks`)[0].enabled, 0);
  const sites = await call(env, "/api/sites", { cookie: owner });
  assert.deepEqual(
    sites.json.sites.map((site) => site.host),
    ["alpha.dev"]
  );
  const { monitoredHosts } = await import("../worker/lib/callrail.js");
  assert.deepEqual(await monitoredHosts(env, OWNER), ["alpha.dev"]);
  assert.equal((await call(env, "/api/sites/bravo.dev", { method: "DELETE", cookie: owner })).status, 404);
  const again = await call(env, "/api/sites/claim", { method: "POST", cookie: owner, body: { host: "bravo.dev" } });
  assert.ok([200, 201].includes(again.status), again.text);
  assert.equal(again.json.site.status, "pending");
});

test("only the workspace owner can approve an app sign-in", async () => {
  const { env, db, owner, mate } = await setup();
  const registered = await call(env, "/oauth/register", {
    method: "POST",
    body: { client_name: "Claude Code", redirect_uris: ["http://localhost:33418/callback"] }
  });
  assert.equal(registered.status, 201, registered.text);
  const query = new URLSearchParams({
    response_type: "code",
    client_id: registered.json.client_id,
    redirect_uri: "http://localhost:40001/callback",
    state: "st8",
    code_challenge: "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM",
    code_challenge_method: "S256"
  }).toString();
  const approve = (cookie) =>
    worker.fetch(
      new Request(`${ORIGIN}/oauth/authorize`, {
        method: "POST",
        headers: { origin: ORIGIN, cookie, "content-type": "application/x-www-form-urlencoded" },
        body: query
      }),
      env,
      { waitUntil() {}, passThroughOnException() {} }
    );
  const page = await worker.fetch(
    new Request(`${ORIGIN}/oauth/authorize?${query}`, { headers: { cookie: mate } }),
    env,
    {
      waitUntil() {},
      passThroughOnException() {}
    }
  );
  assert.equal(page.status, 403);
  assert.match(await page.text(), /Only the workspace owner can connect apps/);
  const refused = await approve(mate);
  assert.equal(refused.status, 403);
  assert.equal(db.rows("SELECT code_hash FROM oauth_codes").length, 0);
  const allowed = await approve(owner);
  assert.equal(allowed.status, 303);
  assert.match(allowed.headers.get("location"), /^http:\/\/localhost:40001\/callback\?code=/);
});

test("the report list gives each report its change since the last audit of that page, and the total", async () => {
  const { env, owner } = await setup();
  const insert = (id, score, createdAt) =>
    env.WAITLIST_DB.prepare(
      `INSERT INTO audit_reports (id, url, origin, score, summary_json, report_json, created_at, updated_at,
        owner_email, target_host) VALUES (?, 'https://alpha.dev/', 'https://alpha.dev/', ?, '{}', '{}', ?, ?, ?, 'alpha.dev')`
    )
      .bind(id, score, createdAt, createdAt, OWNER)
      .run();
  await insert("report-alpha-old", 64, "2026-01-01T00:00:00.000Z");
  const list = await call(env, "/api/reports", { cookie: owner });
  assert.equal(list.status, 200, list.text);
  assert.equal(list.json.total, 3);
  const byId = Object.fromEntries(list.json.reports.map((item) => [item.id, item.scoreChange]));
  assert.equal(byId[REPORT_A], 6);
  assert.equal(byId[REPORT_B], null);
  assert.equal(byId["report-alpha-old"], null);
});

test("the report list marks an error-page audit as not scored and skips it when working out the change", async () => {
  const { env, owner } = await setup();
  const insert = (id, score, createdAt, servedError = null) =>
    env.WAITLIST_DB.prepare(
      `INSERT INTO audit_reports (id, url, origin, score, summary_json, report_json, created_at, updated_at,
        owner_email, target_host, served_error) VALUES (?, 'https://alpha.dev/', 'https://alpha.dev/', ?, '{}', '{}', ?, ?, ?,
        'alpha.dev', ?)`
    )
      .bind(id, score, createdAt, createdAt, OWNER, servedError)
      .run();
  await insert("report-alpha-old", 64, "2026-01-01T00:00:00.000Z");
  await insert("report-alpha-blocked", 0, "2026-01-02T00:00:00.000Z", "challenge");
  const list = await call(env, "/api/reports", { cookie: owner });
  assert.equal(list.status, 200, list.text);
  const byId = Object.fromEntries(list.json.reports.map((item) => [item.id, item]));
  assert.equal(byId[REPORT_A].scoreChange, 6);
  assert.equal(byId[REPORT_A].notScored, undefined);
  assert.equal(byId["report-alpha-blocked"].notScored, true);
  assert.equal(byId["report-alpha-blocked"].scoreChange, null);
});

test("the report list counts problems to fix the way the report groups them", async () => {
  const { env, owner } = await setup();
  const { scoreBreakdown } = await import("../shared/fix-patterns.js");
  const findings = [
    { severity: "critical", title: "Missing meta description on home" },
    { severity: "critical", title: "Missing meta description on /about" },
    { severity: "warning", title: "Missing H1 on /pricing" },
    { severity: "good", title: "Robots.txt found" }
  ];
  const older = { critical: 2, warnings: 1, notices: 0, totalFindings: 4, scoring: scoreBreakdown(findings) };
  await env.WAITLIST_DB.prepare("UPDATE audit_reports SET summary_json = ?, report_json = ? WHERE id = ?")
    .bind(JSON.stringify(older), JSON.stringify({ findings }), REPORT_A)
    .run();
  await env.WAITLIST_DB.prepare("UPDATE audit_reports SET summary_json = ? WHERE id = ?")
    .bind(JSON.stringify({ ...older, home: { toFix: 7 } }), REPORT_B)
    .run();
  await env.WAITLIST_DB.prepare("UPDATE audit_reports SET counts_due = 1 WHERE id = ?").bind(REPORT_A).run();
  await backfillReportCounts(env);
  const listed = await call(env, "/api/reports", { cookie: owner });
  assert.equal(listed.status, 200, listed.text);
  const byId = Object.fromEntries(listed.json.reports.map((item) => [item.id, item]));
  assert.equal(byId[REPORT_A].toFix, 2);
  assert.equal(byId[REPORT_A].totalFindings, 4);
  assert.equal(byId[REPORT_B].toFix, 7);
  const saved = await env.WAITLIST_DB.prepare("SELECT summary_json FROM audit_reports WHERE id = ?")
    .bind(REPORT_A)
    .first();
  assert.equal(JSON.parse(String(saved?.summary_json)).home.toFix, 2);
});
