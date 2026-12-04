import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import test from "node:test";
import { app } from "../worker/index.js";
import { sendUrgentOpsAlerts } from "../worker/routes/admin.js";
import { createTestD1 } from "./support/d1.mjs";
import { VERSION } from "../shared/audit-engine.js";
import serverJson from "../server.json" with { type: "json" };

const ORIGIN = "https://seofixkit.com";
const OWNER = "owner@example.com";
const OTHER = "rival@example.org";

function sha256(value) {
  return createHash("sha256").update(String(value)).digest("hex");
}

function isoFromNow(ms) {
  return new Date(Date.now() + ms).toISOString();
}

const DAY = 24 * 60 * 60 * 1000;

function fakeQueue() {
  const messages = [];
  return {
    messages,
    async send(message) {
      messages.push(structuredClone(message));
    }
  };
}

function fakeR2() {
  const objects = new Map();
  return {
    objects,
    async put(key, value) {
      objects.set(key, String(value));
    },
    async get(key) {
      if (!objects.has(key)) return null;
      const body = objects.get(key);
      return { text: async () => body, json: async () => JSON.parse(body) };
    },
    async delete(keys) {
      for (const key of Array.isArray(keys) ? keys : [keys]) objects.delete(key);
    }
  };
}

function fakeEmail() {
  const sent = [];
  return {
    sent,
    async send(message) {
      sent.push(message);
    }
  };
}

function fakeCtx() {
  const pending = [];
  return {
    pending,
    waitUntil(promise) {
      pending.push(promise);
    },
    passThroughOnException() {}
  };
}

function createWorld() {
  const db = createTestD1();
  const queue = fakeQueue();
  const reports = fakeR2();
  const email = fakeEmail();
  const env = {
    WAITLIST_DB: db,
    AUDIT_QUEUE: queue,
    REPORTS: reports,
    EMAIL: email,
    SEOFIXKIT_EMAIL_FROM: "SEO Fix Kit <hello@seofixkit.com>",
    ADMIN_EXPORT_TOKEN: "admin-token-not-used-here"
  };
  return { db, queue, reports, email, env };
}

async function call(world, path, { method = "GET", body, session, bearer, headers = {} } = {}) {
  const init = { method, headers: { "cf-connecting-ip": "203.0.113.7", ...headers } };
  if (session) init.headers.cookie = `sfk_beta_session=${session}`;
  if (bearer) init.headers.authorization = `Bearer ${bearer}`;
  if (body !== undefined) {
    init.headers["content-type"] = "application/json";
    init.body = JSON.stringify(body);
  }
  const ctx = fakeCtx();
  const response = await app.fetch(new Request(`${ORIGIN}${path}`, init), world.env, ctx);
  await Promise.all(ctx.pending);
  return response;
}

function signIn(world, ownerEmail, { accessMode = "self-serve" } = {}) {
  const token = randomBytes(32).toString("hex");
  const now = new Date().toISOString();
  world.db.insert("beta_sessions", {
    token_hash: sha256(token),
    owner_email: ownerEmail,
    created_at: now,
    expires_at: isoFromNow(DAY),
    last_seen_at: now,
    access_mode: accessMode
  });
  return token;
}

function claimSite(world, ownerEmail, host, { status = "verified" } = {}) {
  const now = new Date().toISOString();
  const id = crypto.randomUUID();
  world.db.insert("site_claims", {
    id,
    owner_email: ownerEmail,
    host,
    verification_token: `sfk-secret-claim-token-${randomBytes(8).toString("hex")}`,
    status,
    verification_method: status === "verified" ? "dns" : null,
    created_at: now,
    updated_at: now,
    verified_at: status === "verified" ? now : null
  });
  return id;
}

function reportBody(id, url) {
  return {
    id,
    url,
    origin: new URL(url).origin,
    score: 72,
    summary: { pagesScanned: 1, maxPages: 1, critical: 1, warnings: 0, notices: 0, totalFindings: 1 },
    reportPath: `/beta/reports/${id}`,
    findings: [
      {
        id: "missing-title-home",
        severity: "critical",
        title: "Missing title on home",
        pageUrl: url,
        pageLabel: "home",
        evidence: "The rendered page has no <title> element.",
        fix: "Add a descriptive, unique title.",
        confidence: "verified",
        source: "rendered"
      }
    ],
    repairPlan: [],
    repairBrief: "# Repair brief\n\n- Add a title on home.\n",
    retention: { expiresAt: isoFromNow(30 * DAY), days: 30 }
  };
}

function seedReport(
  world,
  { id, ownerEmail, url = "https://shop.example.com/", expiresAt = isoFromNow(30 * DAY), inR2 = true }
) {
  const report = reportBody(id, url);
  const json = JSON.stringify(report);
  const key = `reports/${id}.json`;
  if (inR2) world.reports.objects.set(key, json);
  const now = new Date().toISOString();
  world.db.insert("audit_reports", {
    id,
    url,
    origin: new URL(url).origin,
    score: report.score,
    summary_json: JSON.stringify(report.summary),
    report_json: inR2 ? `r2:${key}` : json,
    created_at: now,
    updated_at: now,
    owner_email: ownerEmail,
    owner_session_hash: "seeded",
    target_host: new URL(url).hostname,
    expires_at: expiresAt
  });
  return report;
}

test("a verified owner queues an audit, it is persisted and enqueued, and the owner can poll it", async () => {
  const world = createWorld();
  const session = signIn(world, OWNER);
  claimSite(world, OWNER, "shop.example.com");

  const response = await call(world, "/api/audit", {
    method: "POST",
    session,
    body: { url: "shop.example.com", maxPages: 10 }
  });
  assert.equal(response.status, 202);
  assert.match(response.headers.get("cache-control") || "", /no-store/);
  const body = await response.json();
  assert.equal(body.ok, true);
  assert.equal(body.mode, "queued");
  assert.equal(body.job.status, "queued");
  assert.equal(body.job.targetUrl, "https://shop.example.com/");
  assert.equal(body.job.maxPages, 10);
  assert.equal(body.statusUrl, `/api/audit/jobs/${body.jobId}`);

  const rows = world.db.rows("SELECT * FROM audit_jobs");
  assert.equal(rows.length, 1);
  assert.equal(rows[0].id, body.jobId);
  assert.equal(rows[0].owner_email, OWNER);
  assert.equal(rows[0].target_host, "shop.example.com");
  assert.equal(rows[0].status, "queued");
  assert.equal(rows[0].max_pages, 10);
  assert.ok(rows[0].expires_at > new Date().toISOString());

  assert.deepEqual(world.queue.messages, [{ kind: "audit-job", jobId: body.jobId, appOrigin: ORIGIN }]);

  const poll = await call(world, body.statusUrl, { session });
  assert.equal(poll.status, 200);
  const polled = await poll.json();
  assert.equal(polled.job.id, body.jobId);
  assert.equal(polled.job.status, "queued");

  world.db.rows(
    "UPDATE audit_jobs SET status = 'running', started_at = ? WHERE id = ? RETURNING id",
    new Date().toISOString(),
    body.jobId
  );
  const running = await (await call(world, body.statusUrl, { session })).json();
  assert.equal(running.job.status, "running");

  const again = await call(world, "/api/audit", {
    method: "POST",
    session,
    body: { url: "https://shop.example.com/", maxPages: 10 }
  });
  assert.equal(again.status, 202);
  const againBody = await again.json();
  assert.equal(againBody.deduped, true);
  assert.equal(againBody.jobId, body.jobId);
  assert.equal(world.db.rows("SELECT id FROM audit_jobs").length, 1);
  assert.equal(world.queue.messages.length, 1);
});

test("another owner cannot read a saved report, and anonymous requests are rejected", async () => {
  const world = createWorld();
  signIn(world, OWNER);
  const rivalSession = signIn(world, OTHER);
  const id = "shop-example-com-private-report-1";
  seedReport(world, { id, ownerEmail: OWNER });

  for (const path of [
    `/api/reports/${id}`,
    `/api/reports/${id}/remediation-brief.json`,
    `/api/reports/${id}/brief.md`
  ]) {
    const rival = await call(world, path, { session: rivalSession });
    assert.ok([403, 404].includes(rival.status), `${path} -> ${rival.status}`);
    const text = await rival.text();
    assert.ok(!text.includes("Missing title on home"), `${path} leaked report content`);

    const anonymous = await call(world, path);
    assert.equal(anonymous.status, 401, path);
  }

  const missing = await call(world, "/api/reports/no-such-report-exists-here", { session: rivalSession });
  assert.equal(missing.status, 404);
});

test("unhandled server errors are recorded without query strings, and a spike emails the founder once", async () => {
  const db = createTestD1();
  const failing = {
    prepare: (sql) => {
      if (sql.includes("server_errors")) return db.prepare(sql);
      throw new Error("boom");
    }
  };
  const waits = [];
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const response = await app.fetch(
      new Request("https://seofixkit.com/api/reports?email=someone@example.com", {
        headers: { cookie: "sfk_beta_session=abc" }
      }),
      { WAITLIST_DB: failing },
      { waitUntil: (promise) => waits.push(promise), passThroughOnException() {} }
    );
    assert.equal(response.status, 500);
  }
  await Promise.all(waits);
  const rows = db.rows("SELECT method, path, message FROM server_errors");
  assert.equal(rows.length, 5);
  assert.deepEqual(rows[0], { method: "GET", path: "/api/reports", message: "boom" });

  const sent = [];
  const env = {
    WAITLIST_DB: db,
    SEOFIXKIT_ADMIN_EMAIL: "founder@example.com",
    SEOFIXKIT_EMAIL_FROM: "hello@example.com",
    EMAIL: { send: async (message) => sent.push(message) }
  };
  await sendUrgentOpsAlerts(env);
  await sendUrgentOpsAlerts(env);
  const alerts = sent.filter((message) => message.subject.includes("server errors"));
  assert.equal(alerts.length, 1);
  assert.match(alerts[0].subject, /5 server errors in the last hour\. Latest: GET \/api\/reports: boom/);
});

test("the MCP directory listing matches the live server and its tools", async () => {
  const ctx = { waitUntil() {}, passThroughOnException() {} };
  const response = await app.fetch(new Request(`${ORIGIN}/.well-known/mcp/server-card.json`), {}, ctx);
  assert.equal(response.status, 200);
  const card = await response.json();
  const listed = await app.fetch(
    new Request(`${ORIGIN}/mcp`, {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json, text/event-stream" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list", params: {} })
    }),
    {},
    ctx
  );
  const names = [...(await listed.text()).matchAll(/"name":"([a-z_]+)","title"/g)].map((match) => match[1]);
  assert.ok(names.includes("page_check"));
  assert.deepEqual(
    card.tools.map((tool) => tool.name),
    names
  );
  assert.equal(card.serverInfo.version, VERSION);
  assert.equal(serverJson.version, VERSION);
  assert.equal(serverJson.remotes[0].url, `${ORIGIN}/mcp`);
  assert.ok(serverJson.description.length <= 100);
});
