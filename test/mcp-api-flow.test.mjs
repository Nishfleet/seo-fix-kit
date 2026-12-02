import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import test from "node:test";
import { app } from "../worker/index.js";
import { createTestD1 } from "./support/d1.mjs";

const ORIGIN = "https://seofixkit.com";
const OWNER = "owner@example.com";
const DAY = 24 * 60 * 60 * 1000;

const sha256 = (value) => createHash("sha256").update(String(value)).digest("hex");
const isoFromNow = (ms) => new Date(Date.now() + ms).toISOString();

function createWorld({ teaser = true } = {}) {
  const db = createTestD1();
  const queued = [];
  const env = {
    WAITLIST_DB: db,
    AUDIT_QUEUE: { send: async (message) => queued.push(message) },
    SEOFIXKIT_TEASER_REPORTS: teaser ? "true" : "false"
  };
  return { db, env, queued };
}

async function send(world, path, { method = "GET", body, session, bearer, headers = {} } = {}) {
  const init = { method, headers: { "cf-connecting-ip": "203.0.113.7", ...headers } };
  if (session) init.headers.cookie = `sfk_beta_session=${session}`;
  if (bearer) init.headers.authorization = `Bearer ${bearer}`;
  if (body !== undefined) {
    init.headers["content-type"] = "application/json";
    init.body = JSON.stringify(body);
  }
  const pending = [];
  const ctx = { waitUntil: (promise) => pending.push(promise), passThroughOnException() {} };
  const response = await app.fetch(new Request(`${ORIGIN}${path}`, init), world.env, ctx);
  await Promise.all(pending);
  return response;
}

async function mcp(world, method, params = {}, { bearer } = {}) {
  const response = await send(world, "/mcp", {
    method: "POST",
    bearer,
    headers: { accept: "application/json, text/event-stream", "mcp-protocol-version": "2025-06-18" },
    body: { jsonrpc: "2.0", id: 1, method, params }
  });
  assert.equal(response.status, 200, await response.clone().text());
  const text = await response.text();
  const data = text.split("\n").find((line) => line.startsWith("data:"));
  return JSON.parse(data ? data.slice(5) : text);
}

async function tool(world, name, args, options) {
  const body = await mcp(world, "tools/call", { name, arguments: args }, options);
  return { isError: Boolean(body.result.isError), payload: JSON.parse(body.result.content[0].text) };
}

function signIn(world, ownerEmail) {
  const token = randomBytes(32).toString("hex");
  const now = new Date().toISOString();
  world.db.insert("beta_sessions", {
    token_hash: sha256(token),
    owner_email: ownerEmail,
    created_at: now,
    expires_at: isoFromNow(DAY),
    last_seen_at: now,
    access_mode: "self-serve"
  });
  return token;
}

async function apiKey(world, ownerEmail = OWNER) {
  const session = signIn(world, ownerEmail);
  const response = await send(world, "/api/developer/tokens", { method: "POST", session, body: { label: "MCP" } });
  assert.equal(response.status, 200);
  return (await response.json()).tokenSecret;
}

function subscribe(world, ownerEmail = OWNER) {
  const now = new Date().toISOString();
  world.db.insert("offer_entitlements", {
    id: `entitlement-${randomBytes(4).toString("hex")}`,
    owner_email: ownerEmail,
    offer_key: "proof_monitoring",
    status: "active",
    source: "manual",
    created_at: now,
    updated_at: now
  });
}

function seedCompletedAudit(world, ownerEmail = OWNER) {
  const reportId = "shop-example-com-mcp-report-0001";
  const url = "https://shop.example.com/";
  const report = {
    id: reportId,
    url,
    origin: new URL(url).origin,
    score: 72,
    summary: { pagesScanned: 1, maxPages: 1, critical: 1, warnings: 0, notices: 0, totalFindings: 1 },
    findings: [
      {
        id: "issue-1",
        severity: "critical",
        title: "Missing title on home",
        pageUrl: url,
        evidence: "The rendered page has no <title> element.",
        fix: "Add a descriptive, unique title.",
        source: "rendered"
      }
    ],
    repairPlan: []
  };
  const now = new Date().toISOString();
  world.db.insert("audit_reports", {
    id: reportId,
    url,
    origin: report.origin,
    score: report.score,
    summary_json: JSON.stringify(report.summary),
    report_json: JSON.stringify(report),
    created_at: now,
    updated_at: now,
    owner_email: ownerEmail,
    owner_session_hash: "seeded",
    target_host: "shop.example.com",
    expires_at: isoFromNow(30 * DAY)
  });
  const auditId = crypto.randomUUID();
  world.db.insert("audit_jobs", {
    id: auditId,
    owner_email: ownerEmail,
    access_mode: "api",
    target_url: url,
    target_host: "shop.example.com",
    max_pages: 10,
    status: "completed",
    report_id: reportId,
    created_at: now,
    updated_at: now,
    started_at: now,
    completed_at: now,
    expires_at: isoFromNow(30 * DAY)
  });
  return auditId;
}

test("the MCP server lists the page check and the audit tools", async () => {
  const body = await mcp(createWorld(), "tools/list");
  assert.deepEqual(body.result.tools.map((item) => item.name).sort(), [
    "get_audit",
    "get_audit_issues",
    "get_audit_report",
    "list_audits",
    "page_check",
    "start_audit"
  ]);
});

test("MCP audit tools need an API key and say how to send one", async () => {
  const world = createWorld();
  for (const [name, args] of [
    ["start_audit", { url: "https://shop.example.com/" }],
    ["list_audits", {}],
    ["get_audit_report", { audit_id: crypto.randomUUID() }]
  ]) {
    const result = await tool(world, name, args);
    assert.equal(result.isError, true, name);
    assert.match(result.payload.error, /API key required/);
  }
  const bad = await tool(world, "list_audits", {}, { bearer: "sfk_live_not_a_real_key" });
  assert.match(bad.payload.error, /invalid or revoked/);
});

test("an unpaid key gets only the teaser of a finished audit, through MCP and the API", async () => {
  const world = createWorld();
  const bearer = await apiKey(world);
  const auditId = seedCompletedAudit(world);

  const issues = await tool(world, "get_audit_issues", { audit_id: auditId }, { bearer });
  assert.equal(issues.isError, false);
  assert.equal(issues.payload.teaser, true);
  assert.equal(issues.payload.code, "PLAN_REQUIRED");
  assert.equal(issues.payload.upgrade_url, `${ORIGIN}/pricing`);
  assert.equal(issues.payload.total, 1);
  assert.deepEqual(issues.payload.issues, [
    { id: "issue-1", severity: "critical", area: "Search snippets", scoreGain: 0 }
  ]);

  const report = await send(world, `/v1/audits/${auditId}/report`, { bearer });
  assert.equal(report.status, 200);
  const reportText = await report.text();
  assert.equal(JSON.parse(reportText).report.teaser, true);
  assert.equal(JSON.parse(reportText).report.score, 72);
  for (const secret of ["Missing title", "<title>", "descriptive, unique title"]) {
    assert.ok(!reportText.includes(secret), secret);
    assert.ok(!JSON.stringify(issues.payload).includes(secret), secret);
  }

  const queue = await send(world, `/v1/audits/${auditId}/repair-queue`, { bearer });
  assert.equal(queue.status, 402);
});

test("a paid key gets the full issues and report", async () => {
  const world = createWorld();
  const bearer = await apiKey(world);
  subscribe(world);
  const auditId = seedCompletedAudit(world);

  const issues = await tool(world, "get_audit_issues", { audit_id: auditId }, { bearer });
  assert.equal(issues.isError, false);
  assert.equal(issues.payload.teaser, undefined);
  assert.equal(issues.payload.issues[0].title, "Missing title on home");

  const report = await tool(world, "get_audit_report", { audit_id: auditId }, { bearer });
  assert.equal(report.payload.report.id, "shop-example-com-mcp-report-0001");
  assert.ok(report.payload.report.findings.some((finding) => /Missing title/.test(finding.title)));

  const listed = await tool(world, "list_audits", {}, { bearer });
  assert.deepEqual(
    listed.payload.audits.map((audit) => audit.audit_id),
    [auditId]
  );
  const status = await tool(world, "get_audit", { audit_id: auditId }, { bearer });
  assert.equal(status.payload.audit.status, "complete");
});

test("a key reads only its own owner's audits through MCP", async () => {
  const world = createWorld({ teaser: false });
  const bearer = await apiKey(world, "rival@example.org");
  const auditId = seedCompletedAudit(world);
  const result = await tool(world, "get_audit_issues", { audit_id: auditId }, { bearer });
  assert.equal(result.isError, true);
  assert.equal(result.payload.teaser, undefined);
  assert.ok(!JSON.stringify(result.payload).includes("Missing title"));
});

test("MCP start_audit queues an audit of a verified site", async () => {
  const world = createWorld();
  const bearer = await apiKey(world);
  const now = new Date().toISOString();
  world.db.insert("site_claims", {
    id: crypto.randomUUID(),
    owner_email: OWNER,
    host: "shop.example.com",
    verification_token: "sfk-secret-claim-token-mcp",
    status: "verified",
    verification_method: "dns",
    created_at: now,
    updated_at: now,
    verified_at: now
  });
  const bad = await tool(
    world,
    "start_audit",
    { url: "https://shop.example.com/", extraction_rules: ["/(/"] },
    { bearer }
  );
  assert.equal(bad.isError, true);
  assert.match(bad.payload.error, /not a valid regex/);
  assert.equal(world.queued.length, 0);

  const result = await tool(
    world,
    "start_audit",
    {
      url: "https://shop.example.com/",
      max_pages: 5,
      extraction_rules: ["Price | .price", "Canonical | link[rel=canonical] @href"]
    },
    { bearer }
  );
  assert.equal(result.isError, false, JSON.stringify(result.payload));
  assert.equal(result.payload.audit.status, "queued");
  assert.equal(result.payload.audit.max_pages, 5);
  assert.deepEqual(
    result.payload.audit.extraction_rules.map((rule) => rule.name),
    ["Price", "Canonical"]
  );
  assert.equal(world.queued.length, 1);
  const [job] = world.db.rows("SELECT extraction_rules_json FROM audit_jobs");
  assert.equal(JSON.parse(job.extraction_rules_json)[1].attribute, "href");
});

test("the page check refuses private addresses with or without a key", async () => {
  const world = createWorld();
  const anonymous = await tool(world, "page_check", { url: "http://127.0.0.1/" });
  assert.equal(anonymous.isError, true);
  const bearer = await apiKey(world);
  const keyed = await send(world, "/v1/page-check", { method: "POST", bearer, body: { url: "http://127.0.0.1/" } });
  assert.equal(keyed.status, 400);
  assert.equal(
    (await send(world, "/v1/page-check", { method: "POST", body: { url: "https://example.com/" } })).status,
    401
  );
});

test("an exhausted anonymous quota stops the page check before any browser work", async () => {
  const world = createWorld();
  world.env.BROWSER = new Proxy(
    {},
    {
      get() {
        throw new Error("the browser must not be touched");
      }
    }
  );
  const hour = new Date().toISOString().slice(0, 13);
  world.db.insert("audit_usage", {
    bucket: `check:ip-hour:${hour}:${sha256("203.0.113.7").slice(0, 32)}`,
    count: 6,
    window_start: hour,
    updated_at: new Date().toISOString()
  });
  const last = await tool(world, "page_check", { url: "https://93.184.216.34/" });
  assert.equal(last.isError, true);
  assert.ok(!Number.isNaN(Date.parse(last.payload.resetAt)));
});

test("a paid key's page checks count against its own bucket, an unpaid key's against the network's", async () => {
  const world = createWorld();
  const unpaid = await apiKey(world, "free@example.com");
  const paid = await apiKey(world);
  subscribe(world);
  const hour = new Date().toISOString().slice(0, 13);
  const paidTokenId = world.db.rows("SELECT id FROM api_tokens WHERE owner_email = ?", OWNER)[0].id;
  world.db.insert("audit_usage", {
    bucket: `check:key-hour:${hour}:${paidTokenId}`,
    count: 60,
    window_start: hour,
    updated_at: new Date().toISOString()
  });

  const paidResponse = await send(world, "/v1/page-check", {
    method: "POST",
    bearer: paid,
    body: { url: "https://93.184.216.34/" }
  });
  assert.equal(paidResponse.status, 429);
  assert.match((await paidResponse.json()).error, /This API key has reached this hour's page check limit/);

  world.db.insert("audit_usage", {
    bucket: `check:ip-hour:${hour}:${sha256("203.0.113.7").slice(0, 32)}`,
    count: 6,
    window_start: hour,
    updated_at: new Date().toISOString()
  });
  const unpaidResponse = await send(world, "/v1/page-check", {
    method: "POST",
    bearer: unpaid,
    body: { url: "https://93.184.216.34/" }
  });
  assert.equal(unpaidResponse.status, 429);
  assert.match((await unpaidResponse.json()).error, /page check limit for your network/);
});
