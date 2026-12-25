import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import test from "node:test";
import { app } from "../worker/index.js";
import { createTestD1 } from "./support/d1.mjs";

const ORIGIN = "https://seofixkit.com";
const OWNER = "owner@example.com";
const now = () => new Date().toISOString();
const later = (days) => new Date(Date.now() + days * 86_400_000).toISOString();
const ctx = { waitUntil() {}, passThroughOnException() {} };
const findings = Array.from({ length: 6 }, (_, index) => ({
  id: `problem-${index}`,
  severity: index < 2 ? "critical" : "warning",
  title: `Problem ${index}`,
  why: "w",
  fix: "Fix it.",
  pageUrl: `https://client.example/p${index}`,
  evidence: "e"
}));
const REPORT = { url: "https://client.example/", score: 60, summary: { critical: 2, warnings: 4 }, findings };

function session(db, email, workspaceOwner = null) {
  const token = randomBytes(32).toString("hex");
  db.insert("beta_sessions", {
    token_hash: createHash("sha256").update(token).digest("hex"),
    owner_email: email,
    workspace_owner: workspaceOwner,
    created_at: now(),
    expires_at: later(1),
    last_seen_at: now(),
    access_mode: "self-serve"
  });
  return `sfk_beta_session=${token}`;
}

function world(report = REPORT) {
  const db = createTestD1();
  db.insert("offer_entitlements", {
    id: "ent-1",
    owner_email: OWNER,
    offer_key: "agency_workspace",
    status: "active",
    created_at: now(),
    updated_at: now()
  });
  db.insert("audit_reports", {
    id: "bulk-report-0001",
    url: report.url,
    origin: "https://client.example",
    score: report.score,
    summary_json: "{}",
    report_json: JSON.stringify(report),
    created_at: now(),
    updated_at: now(),
    owner_email: OWNER,
    owner_session_hash: "s",
    target_host: "client.example",
    expires_at: later(30)
  });
  for (const [email, role] of [
    ["mate@example.com", "editor"],
    ["viewer@example.com", "viewer"]
  ]) {
    db.insert("team_members", {
      id: crypto.randomUUID(),
      owner_email: OWNER,
      member_email: email,
      role,
      status: "active",
      created_at: now(),
      updated_at: now()
    });
  }
  const sent = [];
  const env = {
    WAITLIST_DB: db,
    SEOFIXKIT_EMAIL_FROM: "SEO Fix Kit <hello@seofixkit.com>",
    EMAIL: { send: async (message) => sent.push(message) }
  };
  const call = async (cookie, method, path, body) => {
    const response = await app.fetch(
      new Request(`${ORIGIN}${path}`, {
        method,
        headers: { cookie, ...(body ? { "content-type": "application/json" } : {}) },
        body: body ? JSON.stringify(body) : undefined
      }),
      env,
      ctx
    );
    const text = await response.text();
    return { status: response.status, json: text ? JSON.parse(text) : null, text };
  };
  return { db, call, sent };
}

const BULK = "/api/reports/bulk-report-0001/bulk";

test("bulk assign, status and due date change every picked problem in one call", async () => {
  const { db, call, sent } = world();
  const owner = session(db, OWNER);
  const picked = ["problem-0", "problem-2", "problem-4"];

  const assigned = await call(owner, "POST", BULK, {
    issueIds: picked,
    action: "assign",
    assigneeEmail: "mate@example.com"
  });
  assert.equal(assigned.status, 200, assigned.text);
  assert.equal(assigned.json.changed, 3);
  assert.deepEqual(assigned.json.notified, ["mate@example.com"]);
  assert.equal(sent.filter((message) => message.to === "mate@example.com").length, 1);
  const byId = new Map(assigned.json.issues.map((issue) => [issue.issueId, issue]));
  for (const id of picked) assert.equal(byId.get(id).assigneeEmail, "mate@example.com");
  assert.equal(byId.get("problem-1").assigneeEmail, "");

  const status = await call(owner, "POST", BULK, { issueIds: picked, action: "status", status: "in_progress" });
  assert.equal(status.status, 200, status.text);
  const queue = new Map(status.json.queue.map((item) => [item.issueId, item]));
  for (const id of picked) assert.equal(queue.get(id).status, "in_progress");
  assert.equal(queue.get("problem-1").status, "open");
  for (const issue of status.json.issues.filter((item) => picked.includes(item.issueId))) {
    assert.equal(issue.status, "in_progress");
    assert.equal(issue.assigneeEmail, "mate@example.com");
  }

  const due = await call(owner, "POST", BULK, { issueIds: picked, action: "due", dueOn: "2027-01-15" });
  assert.equal(due.status, 200, due.text);
  for (const issue of due.json.issues) {
    assert.equal(issue.dueOn, picked.includes(issue.issueId) ? "2027-01-15" : "");
    if (picked.includes(issue.issueId)) assert.equal(issue.assigneeEmail, "mate@example.com");
  }
  const cleared = await call(owner, "POST", BULK, { issueIds: ["problem-0"], action: "due", dueOn: "" });
  assert.equal(cleared.json.issues.find((issue) => issue.issueId === "problem-0").dueOn, "");

  const log = await db
    .prepare(`SELECT action, target FROM workspace_audit_log WHERE owner_email = ?`)
    .bind(OWNER)
    .all();
  assert.ok(log.results.some((row) => row.action === "issues.bulk_updated" && row.target === "assign: 3 problems"));
});

test("bulk drafts and ignores skip what they can't change, and viewers and bad input are refused", async () => {
  const { db, call } = world();
  const owner = session(db, OWNER);
  const viewer = session(db, "viewer@example.com", OWNER);

  const drafts = await call(owner, "POST", BULK, { issueIds: ["problem-1", "problem-3", "ghost"], action: "draft" });
  assert.equal(drafts.status, 200, drafts.text);
  assert.equal(drafts.json.changed, 2);
  assert.equal(drafts.json.skipped, 1);
  const again = await call(owner, "POST", BULK, { issueIds: ["problem-1"], action: "draft" });
  assert.equal(again.json.changed, 0);
  assert.equal(again.json.skipped, 1);

  const ignored = await call(owner, "POST", BULK, { issueIds: ["problem-5"], action: "ignore" });
  assert.equal(ignored.status, 200, ignored.text);
  assert.equal(ignored.json.changed, 1);
  const rules = await db
    .prepare(`SELECT COUNT(*) AS total FROM ignored_issue_rules`)
    .first()
    .catch(() => null);
  if (rules) assert.equal(Number(rules.total), 1);

  assert.equal((await call(viewer, "POST", BULK, { issueIds: ["problem-0"], action: "ignore" })).status, 403);
  assert.equal((await call(owner, "POST", BULK, { issueIds: [], action: "ignore" })).status, 400);
  assert.equal(
    (await call(owner, "POST", BULK, { issueIds: Array.from({ length: 51 }, (_, i) => `p${i}`), action: "ignore" }))
      .status,
    400
  );
  assert.equal(
    (await call(owner, "POST", BULK, { issueIds: ["problem-0"], action: "due", dueOn: "soon" })).status,
    400
  );
  assert.equal(
    (await call(owner, "POST", BULK, { issueIds: ["problem-0"], action: "due", dueOn: "2026-02-30" })).status,
    400
  );
  const stranger = await call(owner, "POST", BULK, {
    issueIds: ["problem-0"],
    action: "assign",
    assigneeEmail: "nobody@example.com"
  });
  assert.equal(stranger.status, 400);
});

test("the server refuses a due date in year 2 and leaves the saved dates alone", async () => {
  const { db, call } = world();
  const owner = session(db, OWNER);
  const year = new Date().getUTCFullYear();
  const good = `${year + 1}-01-05`;
  assert.equal((await call(owner, "POST", BULK, { issueIds: ["problem-0"], action: "due", dueOn: good })).status, 200);
  for (const dueOn of ["0002-01-05", `${year - 2}-12-31`, "9999-01-05"]) {
    const refused = await call(owner, "POST", BULK, { issueIds: ["problem-0"], action: "due", dueOn });
    assert.equal(refused.status, 400, dueOn);
    assert.match(refused.json.error, /^Pick a due date between /);
  }
  const [saved] = db.rows("SELECT due_on FROM issue_collaboration WHERE issue_id = ?", "problem-0");
  assert.equal(saved.due_on, good);
});

test("bulk clearing due dates takes an explicit empty date and refuses a due action with no date", async () => {
  const { db, call } = world();
  const owner = session(db, OWNER);
  const picked = ["problem-0", "problem-1", "problem-2"];
  const good = `${new Date().getUTCFullYear() + 1}-03-09`;
  assert.equal((await call(owner, "POST", BULK, { issueIds: picked, action: "due", dueOn: good })).status, 200);

  const missing = await call(owner, "POST", BULK, { issueIds: picked, action: "due" });
  assert.equal(missing.status, 400, missing.text);
  assert.equal(missing.json.error, "Pick a due date, or clear it.");
  for (const issueId of picked) {
    assert.equal(db.rows("SELECT due_on FROM issue_collaboration WHERE issue_id = ?", issueId)[0].due_on, good);
  }

  const cleared = await call(owner, "POST", BULK, { issueIds: picked.slice(0, 2), action: "due", dueOn: null });
  assert.equal(cleared.status, 200, cleared.text);
  assert.equal(cleared.json.changed, 2);
  const byId = new Map(cleared.json.issues.map((issue) => [issue.issueId, issue.dueOn]));
  assert.equal(byId.get("problem-0"), "");
  assert.equal(byId.get("problem-1"), "");
  assert.equal(byId.get("problem-2"), good);

  const emptied = await call(owner, "POST", BULK, { issueIds: ["problem-2"], action: "due", dueOn: "" });
  assert.equal(emptied.status, 200, emptied.text);
  assert.equal(emptied.json.issues.find((issue) => issue.issueId === "problem-2").dueOn, "");
  assert.equal(
    (await call(owner, "POST", BULK, { issueIds: ["problem-2"], action: "due", dueOn: "soon" })).status,
    400
  );
});

test("every page fix the board lists takes a due date, an assignee and Ignore, past the report's first 50", async () => {
  const many = Array.from({ length: 80 }, (_, index) => ({
    ...findings[index % findings.length],
    id: `fix-${index}`,
    title: `Problem ${index % 8}`,
    pageUrl: `https://client.example/page-${index}`
  }));
  const { db, call } = world({ ...REPORT, findings: many });
  const owner = session(db, OWNER);
  const listed = (await call(owner, "POST", BULK, { issueIds: ["fix-0"], action: "status", status: "open" })).json
    .queue;
  assert.equal(listed.length, 80);
  const late = listed.slice(50).map((item) => item.issueId);

  const due = await call(owner, "POST", BULK, { issueIds: late, action: "due", dueOn: "2027-01-15" });
  assert.equal(due.status, 200, due.text);
  assert.deepEqual([due.json.changed, due.json.skipped], [late.length, 0]);
  const assigned = await call(owner, "POST", BULK, {
    issueIds: late,
    action: "assign",
    assigneeEmail: "mate@example.com"
  });
  assert.deepEqual([assigned.json.changed, assigned.json.skipped], [late.length, 0]);

  const last = late.at(-1);
  const saved = await call(owner, "PATCH", "/api/reports/bulk-report-0001/collaboration", {
    items: [{ issueId: last, status: "in_progress", assigneeEmail: "", note: "Row save", dueOn: "" }]
  });
  assert.equal(saved.status, 200, saved.text);
  assert.equal(saved.json.issues.find((issue) => issue.issueId === last).note, "Row save");

  const ignored = await call(owner, "POST", BULK, { issueIds: late, action: "ignore" });
  assert.deepEqual([ignored.json.changed, ignored.json.skipped], [late.length, 0]);
});

test("a bulk Ignore can be undone, and the undo leaves problems ignored earlier alone", async () => {
  const { db, call } = world();
  const owner = session(db, OWNER);
  const earlier = await call(owner, "POST", BULK, { issueIds: ["problem-1"], action: "ignore" });
  assert.deepEqual(earlier.json.ignored, ["problem-1"]);

  const ignored = await call(owner, "POST", BULK, {
    issueIds: ["problem-1", "problem-2", "problem-3"],
    action: "ignore"
  });
  assert.equal(ignored.json.changed, 3);
  assert.deepEqual(ignored.json.ignored, ["problem-2", "problem-3"]);
  assert.equal(db.rows("SELECT page_url FROM ignored_issues").length, 3);

  const undone = await call(owner, "POST", BULK, { issueIds: ignored.json.ignored, action: "unignore" });
  assert.equal(undone.status, 200, undone.text);
  assert.deepEqual([undone.json.changed, undone.json.skipped], [2, 0]);
  assert.deepEqual(
    db.rows("SELECT page_url FROM ignored_issues").map((row) => row.page_url),
    ["https://client.example/p1"]
  );
});

test("a bulk Ignore sets the board status to ignored, the same as Status Ignored, so the rows leave the Active view", async () => {
  const { db, call } = world();
  const owner = session(db, OWNER);
  const viaIgnore = await call(owner, "POST", BULK, { issueIds: ["problem-2", "problem-3"], action: "ignore" });
  assert.equal(viaIgnore.status, 200, viaIgnore.text);
  const viaStatus = await call(owner, "POST", BULK, { issueIds: ["problem-4"], action: "status", status: "ignored" });
  assert.equal(viaStatus.status, 200, viaStatus.text);
  const issues = new Map(viaStatus.json.issues.map((issue) => [issue.issueId, issue.status]));
  const queue = new Map(viaStatus.json.queue.map((item) => [item.issueId, item.status]));
  for (const id of ["problem-2", "problem-3", "problem-4"]) {
    assert.equal(issues.get(id), "ignored", `${id} is ignored on the board`);
    assert.equal(queue.get(id), "ignored", `${id} is ignored in the repair queue`);
  }
  assert.equal(issues.get("problem-1"), "open");
  assert.equal(queue.get("problem-1"), "open");
});
