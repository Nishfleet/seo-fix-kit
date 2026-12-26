import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import test from "node:test";
import { app } from "../worker/index.js";
import { createTestD1 } from "./support/d1.mjs";

const ORIGIN = "https://seofixkit.com";
const OWNER = "agency@example.com";
const HOOK = "https://hooks.agency.example/seo";
const now = () => new Date().toISOString();
const later = (days) => new Date(Date.now() + days * 86_400_000).toISOString();

const REPORT = {
  url: "https://client.example/",
  score: 62,
  summary: { critical: 1, warnings: 1, notices: 0, pagesScanned: 2 },
  findings: [
    { severity: "critical", title: "Missing title", why: "w", fix: "Add a title." },
    { severity: "warning", title: "Missing structured data", why: "w", fix: "Add JSON-LD." }
  ]
};

function addReport(db, id, host) {
  db.insert("audit_reports", {
    id,
    url: `https://${host}/`,
    origin: `https://${host}`,
    score: REPORT.score,
    summary_json: "{}",
    report_json: JSON.stringify({ ...REPORT, url: `https://${host}/` }),
    created_at: now(),
    updated_at: now(),
    owner_email: OWNER,
    owner_session_hash: "s",
    target_host: host,
    expires_at: later(30)
  });
}

function addDraft(db, id, reportId, title) {
  db.insert("repair_queue_items", {
    id: `q-${id}`,
    report_id: reportId,
    owner_email: OWNER,
    issue_id: `issue-${id}`,
    title,
    severity: "critical",
    page_url: "https://client.example/",
    page_label: "Home page",
    status: "drafted",
    created_at: now(),
    updated_at: now()
  });
  db.insert("repair_agent_actions", {
    id,
    report_id: reportId,
    owner_email: OWNER,
    queue_item_id: `q-${id}`,
    issue_id: `issue-${id}`,
    proposed_change: `Fix: ${title}`,
    created_at: now(),
    updated_at: now()
  });
}

async function world() {
  const db = createTestD1();
  const token = randomBytes(32).toString("hex");
  db.insert("beta_sessions", {
    token_hash: createHash("sha256").update(token).digest("hex"),
    owner_email: OWNER,
    created_at: now(),
    expires_at: later(1),
    last_seen_at: now(),
    access_mode: "self-serve"
  });
  db.insert("offer_entitlements", {
    id: "ent-1",
    owner_email: OWNER,
    offer_key: "agency_workspace",
    status: "active",
    created_at: now(),
    updated_at: now()
  });
  db.insert("api_webhooks", {
    id: "hook-1",
    owner_email: OWNER,
    url: HOOK,
    events_json: '["repair_action.client_approved","repair_action.client_rejected"]',
    created_at: now(),
    updated_at: now()
  });
  addReport(db, "client-report-0001", "client.example");
  addReport(db, "other-report-0001", "other.example");
  addDraft(db, "act-title", "client-report-0001", "Missing title");
  addDraft(db, "act-schema", "client-report-0001", "Missing structured data");
  addDraft(db, "act-other", "other-report-0001", "Missing title");

  const sent = [];
  const pending = [];
  const ctx = { waitUntil: (promise) => pending.push(promise), passThroughOnException() {} };
  const env = {
    WAITLIST_DB: db,
    SEOFIXKIT_API_WEBHOOK_SECRET: "seed",
    SEOFIXKIT_EMAIL_FROM: "SEO Fix Kit <hello@seofixkit.com>",
    EMAIL: { send: async (message) => sent.push(message) }
  };
  const call = (method, path, body) =>
    app.fetch(
      new Request(`${ORIGIN}${path}`, {
        method,
        headers: {
          cookie: `sfk_beta_session=${token}`,
          ...(body ? { "content-type": "application/json" } : {})
        },
        body: body ? JSON.stringify(body) : undefined
      }),
      env,
      ctx
    );
  const portal = (method, path, { cookie = "", form } = {}) =>
    app.fetch(
      new Request(`${ORIGIN}${path}`, {
        method,
        headers: {
          ...(cookie ? { cookie } : {}),
          ...(form ? { "content-type": "application/x-www-form-urlencoded" } : {})
        },
        body: form ? new URLSearchParams(form).toString() : undefined
      }),
      env,
      ctx
    );

  const added = await (
    await call("POST", "/api/agency/clients/client.example/portal-users", { email: "boss@client.example" })
  ).json();
  const base = new URL(added.portalUrl).pathname;
  await portal("POST", `${base}/login`, { form: { email: "boss@client.example" } });
  const link = sent.at(-1).text.match(/https?:\/\/\S+\/verify\/[a-f0-9]+/)[0];
  const verified = await portal("POST", new URL(link).pathname);
  const cookie = verified.headers.get("set-cookie").split(";")[0];
  const reportPath = `${base}/reports/client-report-0001`;
  const page = await (await portal("GET", reportPath, { cookie })).text();
  const csrf = page.match(/name="csrf" value="([a-f0-9]+)"/)?.[1] || "";
  const decide = (form, options = {}) =>
    portal("POST", `${reportPath}/fixes`, { cookie: options.cookie ?? cookie, form: { csrf, ...form } });
  const settle = async () => {
    await Promise.all(pending.splice(0));
  };
  return { db, env, call, portal, sent, base, cookie, csrf, page, reportPath, decide, settle };
}

function stubWebhooks() {
  const posts = [];
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url, init = {}) => {
    const href = String(url);
    if (href.startsWith("https://cloudflare-dns.com/"))
      return new Response(JSON.stringify({ Answer: [{ type: 1, data: "93.184.216.34" }] }), {
        headers: { "content-type": "application/json" }
      });
    if (href === HOOK) {
      posts.push(JSON.parse(String(init.body)));
      return new Response("ok");
    }
    throw new Error(`unexpected ${href}`);
  };
  return { posts, restore: () => (globalThis.fetch = realFetch) };
}

const action = (db, id) => db.rows("SELECT * FROM repair_agent_actions WHERE id = ?", id)[0];

test("portal report lists only this site's pending fixes with a session-bound CSRF token", async () => {
  const { page, csrf } = await world();
  assert.match(page, /Fixes waiting for you/);
  assert.match(page, /Fix: Missing title/);
  assert.match(page, /Fix: Missing structured data/);
  assert.equal((page.match(/name="action_id" value="act-other"/g) || []).length, 0);
  assert.match(csrf, /^[a-f0-9]{64}$/);
});

test("a client approves a fix: state moves, decider recorded, agency emailed and webhooked", async () => {
  const stub = stubWebhooks();
  try {
    const { db, call, sent, decide, settle, portal, reportPath, cookie } = await world();
    const before = sent.length;
    const response = await decide({ action_id: "act-title", decision: "approve" });
    assert.equal(response.status, 303);
    assert.match(response.headers.get("location"), /\/reports\/client-report-0001\?done=approved#fixes$/);
    await settle();

    const row = action(db, "act-title");
    assert.equal(row.approval_state, "approved");
    assert.ok(row.approved_at);
    assert.equal(row.client_decision, "approved");
    assert.equal(row.client_decided_by, "boss@client.example");
    assert.ok(row.client_decided_at);
    const queue = db.rows("SELECT status FROM repair_queue_items WHERE id = 'q-act-title'")[0];
    assert.equal(queue.status, "approved");

    const mail = sent.slice(before).find((message) => message.to === OWNER);
    assert.ok(mail);
    assert.match(mail.subject, /boss@client\.example approved a fix/);
    assert.match(mail.text, /Missing title/);

    assert.equal(stub.posts.length, 1);
    assert.equal(stub.posts[0].event, "repair_action.client_approved");
    assert.equal(stub.posts[0].data.repair_action.client_decided_by, "boss@client.example");
    const events = db.rows("SELECT event_type FROM api_webhook_events").map((item) => item.event_type);
    assert.ok(events.includes("repair_action.client_approved"));

    const after = await (await portal("GET", `${reportPath}?done=approved`, { cookie })).text();
    assert.match(after, /told you approved the fix/);
    assert.equal((after.match(/name="action_id" value="act-title"/g) || []).length, 0);

    const again = await decide({ action_id: "act-title", decision: "reject" });
    assert.match(again.headers.get("location"), /done=stale/);
    assert.equal(action(db, "act-title").approval_state, "approved");

    const log = await (await call("GET", "/api/agency/clients/client.example/log")).json();
    assert.ok(log.entries.some((entry) => entry.text === "boss@client.example approved Missing title"));
  } finally {
    stub.restore();
  }
});

test("a decision named like an Object property changes nothing", async () => {
  const stub = stubWebhooks();
  try {
    const { db, decide } = await world();
    for (const decision of ["constructor", "toString"]) {
      const response = await decide({ action_id: "act-title", decision });
      assert.match(response.headers.get("location"), /done=stale/);
    }
    assert.equal(action(db, "act-title").client_decision, null);
  } finally {
    stub.restore();
  }
});

test("a client rejects a fix with a note, shown in the work log and the repair queue", async () => {
  const stub = stubWebhooks();
  try {
    const { db, call, sent, decide, settle } = await world();
    const response = await decide({ action_id: "act-schema", decision: "reject", note: "We handle schema in-house." });
    assert.equal(response.status, 303);
    assert.match(response.headers.get("location"), /done=rejected/);
    await settle();

    const row = action(db, "act-schema");
    assert.equal(row.approval_state, "ignored");
    assert.equal(row.client_decision, "rejected");
    assert.equal(row.client_note, "We handle schema in-house.");
    assert.equal(db.rows("SELECT status FROM repair_queue_items WHERE id = 'q-act-schema'")[0].status, "ignored");

    const mail = sent.find((message) => message.to === OWNER);
    assert.match(mail.text, /Their note: We handle schema in-house\./);
    assert.equal(stub.posts[0].event, "repair_action.client_rejected");
    assert.equal(stub.posts[0].data.repair_action.client_note, "We handle schema in-house.");

    const log = await (await call("GET", "/api/agency/clients/client.example/log")).json();
    const entry = log.entries.find((item) => item.kind === "approval");
    assert.match(entry.text, /boss@client\.example rejected Missing structured data: “We handle schema in-house\.”/);
    assert.equal(entry.reportId, "client-report-0001");

    const queue = await (await call("GET", "/api/reports/client-report-0001/repair-queue")).json();
    const items = queue.items || queue.repairQueue?.items || [];
    const item = items.find((candidate) => candidate.latestAction?.id === "act-schema");
    assert.equal(item.latestAction.clientDecision, "rejected");
    assert.equal(item.latestAction.clientDecidedBy, "boss@client.example");
    assert.equal(item.latestAction.clientNote, "We handle schema in-house.");
  } finally {
    stub.restore();
  }
});

test("a missing or wrong CSRF token is refused", async () => {
  const { db, portal, reportPath, cookie, sent } = await world();
  const before = sent.length;
  const missing = await portal("POST", `${reportPath}/fixes`, {
    cookie,
    form: { action_id: "act-title", decision: "approve" }
  });
  assert.equal(missing.status, 403);
  const wrong = await portal("POST", `${reportPath}/fixes`, {
    cookie,
    form: { action_id: "act-title", decision: "approve", csrf: "0".repeat(64) }
  });
  assert.equal(wrong.status, 403);
  const expired = await wrong.text();
  assert.match(expired, /<h2>This page expired<\/h2>/);
  assert.match(expired, /Reload the report and try again\./);
  assert.match(expired, /class="cl-again"><a href="[^"]+">Back to your reports<\/a>/);
  assert.doesNotMatch(expired, /Request refused/);
  assert.equal(action(db, "act-title").approval_state, "drafted");
  assert.equal(sent.length, before);
});

test("a token from another session does not work and no session gets the sign-in page", async () => {
  const { db, decide } = await world();
  const anonymous = await decide({ action_id: "act-title", decision: "approve" }, { cookie: "sfk_portal=nope" });
  assert.notEqual(anonymous.status, 303);
  assert.match(await anonymous.text(), /Email me a sign-in link/);
  assert.equal(action(db, "act-title").approval_state, "drafted");
});

test("another client's host is refused", async () => {
  const { db, decide, sent } = await world();
  const before = sent.length;
  const response = await decide({ action_id: "act-other", decision: "approve" });
  assert.equal(response.status, 404);
  assert.equal(action(db, "act-other").approval_state, "drafted");
  assert.equal(action(db, "act-other").client_decision, null);
  assert.equal(sent.length, before);
});

test("an archived client gets no access", async () => {
  const { db, call, decide } = await world();
  await call("PATCH", "/api/agency/clients/client.example", { archived: true });
  const response = await decide({ action_id: "act-title", decision: "approve" });
  assert.match(await response.text(), /Email me a sign-in link/);
  assert.equal(action(db, "act-title").approval_state, "drafted");
});

test("decisions are rate limited per portal user", async () => {
  const { db, decide } = await world();
  for (let index = 0; index < 60; index += 1) await decide({ action_id: "missing", decision: "approve" });
  const limited = await decide({ action_id: "act-title", decision: "approve" });
  assert.match(limited.headers.get("location"), /done=limit/);
  assert.equal(action(db, "act-title").approval_state, "drafted");
});

const sessions = (db) => db.rows("SELECT email FROM client_portal_tokens WHERE kind = 'session'").length;
const seesReport = async (portal, reportPath, cookie) =>
  /Fixes waiting for you/.test(await (await portal("GET", reportPath, { cookie })).text());
const userId = (db, host = "client.example") =>
  db.rows("SELECT id FROM client_portal_users WHERE host = ? AND revoked_at IS NULL", host)[0]?.id;

test("removing a portal user ends their session, and adding the address again does not bring it back", async () => {
  const { db, call, portal, reportPath, cookie } = await world();
  assert.equal(await seesReport(portal, reportPath, cookie), true);
  assert.equal((await call("DELETE", `/api/agency/portal-users/${userId(db)}`)).status, 200);
  assert.equal(sessions(db), 0);
  assert.equal(await seesReport(portal, reportPath, cookie), false);
  await call("POST", "/api/agency/clients/client.example/portal-users", { email: "boss@client.example" });
  assert.equal(await seesReport(portal, reportPath, cookie), false, "the old cookie needs a fresh sign-in");
});

test("a session issued before the current portal login was added never opens the portal", async () => {
  const { db, call, portal, reportPath, cookie } = await world();
  db.prepare("UPDATE client_portal_users SET revoked_at = ?").bind(now()).run();
  await new Promise((resolve) => setTimeout(resolve, 5));
  await call("POST", "/api/agency/clients/client.example/portal-users", { email: "boss@client.example" });
  assert.equal(sessions(db), 1);
  assert.equal(await seesReport(portal, reportPath, cookie), false);
});

test("archiving a client ends sessions of logins with no other client, and restoring does not revive them", async () => {
  const { db, call, portal, reportPath, cookie } = await world();
  await call("PATCH", "/api/agency/clients/client.example", { archived: true });
  assert.equal(sessions(db), 0);
  await call("PATCH", "/api/agency/clients/client.example", { archived: false });
  assert.equal(await seesReport(portal, reportPath, cookie), false);
});

test("removing a login from one client keeps the session for the clients it still has", async () => {
  const { db, call, portal, base, cookie } = await world();
  db.insert("client_portal_users", {
    id: "other-login",
    owner_email: OWNER,
    host: "other.example",
    email: "boss@client.example",
    created_at: "2026-01-01T00:00:00.000Z"
  });
  await call("DELETE", `/api/agency/portal-users/${userId(db)}`);
  assert.equal(sessions(db), 1);
  assert.equal(await seesReport(portal, `${base}/reports/other-report-0001`, cookie), true);
});
