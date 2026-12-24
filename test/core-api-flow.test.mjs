import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import test from "node:test";
import { app } from "../worker/index.js";
import { sendUrgentOpsAlerts } from "../worker/routes/admin.js";
import {
  apiCreateContentBrief,
  apiDraftCheck,
  apiScoreContentDraft,
  scoreContent
} from "../worker/routes/content-score.js";
import { pushToTracker } from "../worker/routes/integrations.js";
import { webhookCoversSite, webhookEventsMode } from "../worker/lib/webhooks.js";
import { LEGACY_ALL_EVENT_LISTS, LEGACY_CHAT_DEFAULT_LISTS } from "../shared/legacy-webhook-lists.js";
import { WEBHOOK_EVENTS, WEBHOOK_EVENT_SAMPLES, webhookEventSite } from "../shared/webhook-events.js";
import { OPENAPI } from "../shared/openapi.js";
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

  assert.deepEqual(world.queue.messages, [
    { kind: "audit-job", jobId: body.jobId, appOrigin: ORIGIN, enqueuedAt: rows[0].enqueued_at }
  ]);
  assert.ok(rows[0].enqueued_at, "the job carries the queue marker its message was sent with");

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
  const ownerSession = signIn(world, OWNER);
  const rivalSession = signIn(world, OTHER);
  const id = "shop-example-com-private-report-1";
  seedReport(world, { id, ownerEmail: OWNER });

  for (const path of [
    `/api/reports/${id}`,
    `/api/reports/${id}/remediation-brief.json`,
    `/api/reports/${id}/brief.md`,
    `/api/reports/${id}/issues.xlsx`
  ]) {
    const rival = await call(world, path, { session: rivalSession });
    assert.ok([403, 404].includes(rival.status), `${path} -> ${rival.status}`);
    const text = await rival.text();
    assert.ok(!text.includes("Missing title on home"), `${path} leaked report content`);

    const anonymous = await call(world, path);
    assert.equal(anonymous.status, 401, path);
  }

  const workbook = await call(world, `/api/reports/${id}/issues.xlsx`, { session: ownerSession });
  assert.equal(workbook.status, 200, await workbook.clone().text());
  assert.match(workbook.headers.get("content-type"), /spreadsheetml/);
  assert.equal(new Uint8Array(await workbook.arrayBuffer())[0], 0x50);
  const workbookName = /filename="([^"]+)"/.exec(workbook.headers.get("content-disposition"))?.[1] || "";
  assert.match(workbookName, /-problems(?:-\d{4}-\d{2}-\d{2})?\.xlsx$/);
  assert.ok(!workbookName.includes(id), workbookName);
  const brief = await call(world, `/api/reports/${id}/brief.md`, { session: ownerSession });
  assert.match(brief.headers.get("content-disposition"), /-repair-brief(?:-\d{4}-\d{2}-\d{2})?\.md"$/);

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

function seedApiKey(world, ownerEmail) {
  const secret = `sfk_live_${randomBytes(24).toString("hex")}`;
  const now = new Date().toISOString();
  world.db.insert("api_tokens", {
    id: crypto.randomUUID(),
    owner_email: ownerEmail,
    token_hash: sha256(secret),
    token_prefix: secret.slice(0, 12),
    label: "test",
    scopes_json: '["cms:write"]',
    status: "active",
    created_at: now,
    updated_at: now
  });
  return secret;
}

async function mcpCall(world, bearer, method, params = {}, path = "/mcp") {
  const response = await call(world, path, {
    method: "POST",
    bearer,
    headers: { accept: "application/json, text/event-stream" },
    body: { jsonrpc: "2.0", id: 1, method, params }
  });
  const text = await response.text();
  const data = text
    .split("\n")
    .filter((line) => line.startsWith("data:"))
    .map((line) => line.slice(5).trim())
    .join("");
  return { response, body: response.status === 200 ? JSON.parse(data || text) : JSON.parse(text) };
}

test("the MCP directory listing matches the live server and its tools", async () => {
  const world = createWorld();
  const response = await call(world, "/.well-known/mcp/server-card.json");
  assert.equal(response.status, 200);
  const card = await response.json();
  const { body } = await mcpCall(world, seedApiKey(world, OWNER), "tools/list");
  const names = body.result.tools.map((tool) => tool.name);
  for (const name of ["page_check", "gsc_opportunities", "gsc_query", "gsc_inspect_url", "gsc_comparison_queries"]) {
    assert.ok(names.includes(name), name);
  }
  assert.deepEqual(
    card.tools.map((tool) => tool.name),
    names
  );
  for (const tool of body.result.tools) {
    const { annotations } = tool;
    assert.equal(annotations?.title, tool.title, tool.name);
    for (const hint of ["readOnlyHint", "destructiveHint", "idempotentHint", "openWorldHint"]) {
      assert.equal(typeof annotations[hint], "boolean", `${tool.name} ${hint}`);
    }
    assert.ok(!(annotations.readOnlyHint && annotations.destructiveHint), tool.name);
    assert.equal(
      annotations.readOnlyHint,
      /^(page_check|list_|get_|compare_clients|compare_reports|find_leads|domain_links|link_opportunities|serp_insights|gsc_(?!submit)|bing_(?!submit))/.test(
        tool.name
      ),
      tool.name
    );
  }
  assert.deepEqual(
    card.tools.map((tool) => tool.annotations),
    body.result.tools.map((tool) => tool.annotations)
  );
  assert.equal(card.serverInfo.version, VERSION);
  assert.equal(serverJson.version.split(".").slice(0, 2).join("."), VERSION.split(".").slice(0, 2).join("."));
  assert.ok(
    serverJson.icons.every((icon) => icon.src.startsWith(`${ORIGIN}/`)),
    "registry icons are served from the site itself"
  );
  assert.equal(serverJson.remotes[0].url, `${ORIGIN}/mcp`);
  assert.ok(serverJson.description.length <= 100);
});

test("an agent can connect with only the toolsets it needs, and every tool belongs to one", async () => {
  const { MCP_TOOLSETS, toolsetOf } = await import("../worker/lib/mcp-toolsets.js");
  const world = createWorld();
  const key = seedApiKey(world, OWNER);
  const all = (await mcpCall(world, key, "tools/list")).body.result.tools.map((tool) => tool.name);
  assert.deepEqual(
    all.filter((name) => !toolsetOf(name)),
    [],
    "a new tool needs a toolset in worker/lib/mcp-toolsets.js"
  );
  const listed = new Set(all);
  assert.deepEqual(
    Object.values(MCP_TOOLSETS)
      .flat()
      .filter((name) => !listed.has(name)),
    [],
    "toolsets name only tools the server has"
  );
  const summary = await (await call(world, "/api/developer", { session: signIn(world, OWNER) })).json();
  assert.deepEqual(
    [...summary.mcp.tools].sort(),
    [...all].sort(),
    "Alerts & API lists every tool the server has, and only those"
  );
  const names = async (query) =>
    (await mcpCall(world, key, "tools/list", {}, `/mcp${query}`)).body.result.tools.map((tool) => tool.name);
  const core = await names("?toolsets=core");
  assert.deepEqual(
    core,
    all.filter((name) => toolsetOf(name) === "core")
  );
  assert.ok(core.length <= 30, `core lists ${core.length} tools`);
  assert.ok(core.includes("start_audit") && core.includes("apply_cms_fixes"));
  const withRanks = await names("?toolsets=rankings,%20Search_Console");
  assert.deepEqual(
    withRanks,
    all.filter((name) => ["core", "rankings", "search_console"].includes(toolsetOf(name))),
    "core always comes along, names are case and space tolerant"
  );
  assert.deepEqual(await names("?toolsets=all"), all);
  assert.deepEqual(await names("?toolsets=nonsense"), all, "an unknown toolset never hides everything");
});

test("an agent that retries start_audit after a timeout gets the same audit back, not a second one", async () => {
  const world = createWorld();
  const key = seedApiKey(world, OWNER);
  claimSite(world, OWNER, "retry.example.com");
  const start = async () => {
    const { body } = await mcpCall(world, key, "tools/call", {
      name: "start_audit",
      arguments: { url: "https://retry.example.com/", max_pages: 10 }
    });
    assert.notEqual(body.result.isError, true, body.result.content[0].text);
    return JSON.parse(body.result.content[0].text);
  };
  const first = await start();
  assert.ok(first.audit_id);
  const again = await start();
  assert.equal(again.audit_id, first.audit_id);
  assert.equal(again.deduped, true);
  assert.equal(world.db.rows("SELECT id FROM audit_jobs").length, 1);
  assert.equal(world.queue.messages.length, 1);
});

test("an MCP client signs in through the browser and gets a key that works, once", async () => {
  const world = createWorld();
  const anonymous = await mcpCall(world, undefined, "tools/list");
  assert.equal(anonymous.response.status, 401);
  assert.match(
    anonymous.response.headers.get("www-authenticate"),
    /resource_metadata="https:\/\/seofixkit\.com\/\.well-known\/oauth-protected-resource"/
  );
  assert.equal((await mcpCall(world, "sfk_live_revoked", "tools/list")).response.status, 401);

  const resource = await (await call(world, "/.well-known/oauth-protected-resource")).json();
  assert.equal(resource.resource, `${ORIGIN}/mcp`);
  const server = await (await call(world, "/.well-known/oauth-authorization-server")).json();
  assert.deepEqual(server.code_challenge_methods_supported, ["S256"]);

  const refused = await call(world, "/oauth/register", {
    method: "POST",
    body: { redirect_uris: ["http://evil.example/cb"] }
  });
  assert.equal(refused.status, 400);
  const registered = await call(world, "/oauth/register", {
    method: "POST",
    body: { client_name: "Claude Code", redirect_uris: ["http://localhost:33418/callback"] }
  });
  assert.equal(registered.status, 201);
  const { client_id } = await registered.json();

  const verifier = randomBytes(32).toString("base64url");
  const challenge = createHash("sha256").update(verifier).digest("base64url");
  const query = new URLSearchParams({
    response_type: "code",
    client_id,
    redirect_uri: "http://localhost:40001/callback",
    state: "st8",
    code_challenge: challenge,
    code_challenge_method: "S256"
  });
  const hop = await call(world, `/oauth/authorize?${query}`);
  assert.equal(hop.status, 200);
  assert.match(await hop.text(), /hop=1/);
  const handoff = await call(world, `/oauth/authorize?${query}&hop=1`);
  assert.equal(handoff.status, 303);
  assert.equal(handoff.headers.get("location"), "/beta/connect-ai", "the app's name never rides in the address");
  const pending = handoff.headers.get("set-cookie").match(/sfk_mcp_oauth=([^;]+)/)[1];
  const named = await call(world, "/oauth/authorize/pending", { headers: { cookie: `sfk_mcp_oauth=${pending}` } });
  assert.equal(named.status, 200);
  assert.equal(named.headers.get("cache-control"), "no-store");
  assert.equal(named.headers.get("access-control-allow-origin"), null, "only the sign-in page itself can read it");
  assert.deepEqual(await named.json(), { pending: true, app: "Claude Code" });
  const nothing = await call(world, "/oauth/authorize/pending");
  assert.deepEqual(await nothing.json(), { pending: false, app: "" });
  const resumed = await call(world, "/oauth/authorize/resume", { headers: { cookie: `sfk_mcp_oauth=${pending}` } });
  assert.match(resumed.headers.get("location"), /^\/oauth\/authorize\?.*code_challenge=.*&hop=1$/);

  const session = signIn(world, OWNER);
  world.env.ASSETS = {
    fetch: async () =>
      new Response('<!doctype html><html><head></head><body><div id="root"></div></body></html>', {
        headers: { "content-type": "text/html; charset=utf-8" }
      })
  };
  const firstPaint = async (cookie) => {
    const page = await call(world, "/beta/connect-ai", { headers: { cookie } });
    assert.equal(page.status, 200);
    const html = await page.text();
    return html.match(/<html\b[^>]* data-connect="([^"]*)"/)?.[1];
  };
  assert.equal(
    await firstPaint(`sfk_mcp_oauth=${pending}`),
    "Claude Code",
    "signed out, the shell already names the app"
  );
  assert.equal(
    await firstPaint(`sfk_beta_session=${session}; sfk_mcp_oauth=${pending}`),
    "Claude Code",
    "and so does the streamed signed-in shell"
  );
  assert.equal(await firstPaint(`sfk_beta_session=${session}`), "");
  delete world.env.ASSETS;
  const consent = await call(world, `/oauth/authorize?${query}`, { session });
  assert.equal(consent.status, 200);
  assert.match(await consent.text(), /Connect Claude Code to SEO Fix Kit\?/);
  assert.match(consent.headers.get("content-security-policy"), /form-action 'self' http:\/\/localhost:40001/);

  const crossSite = await call(world, "/oauth/authorize", {
    method: "POST",
    session,
    headers: { origin: "https://evil.example", "content-type": "application/x-www-form-urlencoded" }
  });
  assert.equal(crossSite.status, 403);
  const approved = await app.fetch(
    new Request(`${ORIGIN}/oauth/authorize`, {
      method: "POST",
      headers: {
        origin: ORIGIN,
        cookie: `sfk_beta_session=${session}`,
        "content-type": "application/x-www-form-urlencoded"
      },
      body: query.toString()
    }),
    world.env,
    fakeCtx()
  );
  assert.equal(approved.status, 303);
  const callback = new URL(approved.headers.get("location"));
  assert.equal(callback.origin, "http://localhost:40001");
  assert.equal(callback.searchParams.get("state"), "st8");
  const code = callback.searchParams.get("code");

  const exchange = (code_verifier) =>
    call(world, "/oauth/token", {
      method: "POST",
      body: {
        grant_type: "authorization_code",
        code,
        code_verifier,
        client_id,
        redirect_uri: callback.origin + callback.pathname
      }
    });
  const granted = await exchange(verifier);
  assert.equal(granted.status, 200);
  const { access_token } = await granted.json();
  assert.match(access_token, /^sfk_live_/);
  assert.equal((await exchange(verifier)).status, 400, "a code works once");

  const tools = await mcpCall(world, access_token, "tools/list");
  assert.equal(tools.response.status, 200);
  const locked = await mcpCall(world, access_token, "tools/call", { name: "gsc_list_properties", arguments: {} });
  assert.equal(locked.body.result.isError, true);
  assert.match(locked.body.result.content[0].text, /PLAN_REQUIRED/);
  const keys = world.db.rows("SELECT label FROM api_tokens WHERE owner_email = ? AND status = 'active'", OWNER);
  assert.deepEqual(keys, [{ label: "Claude Code (sign-in)" }]);
});

test("a paid owner's Search Console answers the MCP tools from their own Google account", async () => {
  const world = createWorld();
  Object.assign(world.env, {
    GOOGLE_OAUTH_CLIENT_ID: "client",
    GOOGLE_OAUTH_CLIENT_SECRET: "secret",
    GOOGLE_TOKEN_KEY: randomBytes(32).toString("base64url")
  });
  const { saveGoogleConnection } = await import("../worker/lib/google.js");
  await saveGoogleConnection(world.env, OWNER, {
    refreshToken: "refresh",
    scope: "https://www.googleapis.com/auth/webmasters.readonly",
    googleEmail: "owner@gmail.example"
  });
  const now = new Date().toISOString();
  world.db.insert("offer_entitlements", {
    id: "ent-pro",
    owner_email: OWNER,
    offer_key: "proof_monitoring",
    status: "active",
    source: "dodo_subscription",
    created_at: now,
    updated_at: now
  });
  const key = seedApiKey(world, OWNER);
  const seen = [];
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url, init = {}) => {
    const href = String(url);
    seen.push({ href, body: init.body ? String(init.body) : "" });
    const reply = (value) => new Response(JSON.stringify(value), { headers: { "content-type": "application/json" } });
    if (href.startsWith("https://oauth2.googleapis.com/token")) return reply({ access_token: "ya29" });
    if (href.endsWith("/webmasters/v3/sites")) {
      return reply({ siteEntry: [{ siteUrl: "sc-domain:example.com", permissionLevel: "siteOwner" }] });
    }
    if (href.includes("/searchAnalytics/query") && String(init.body).includes("hourly_all")) {
      const hour = (index) => new Date(Date.UTC(2026, 11, 14, 12) - index * 3_600_000).toISOString();
      return reply({
        rows: Array.from({ length: 30 }, (_, index) => ({ keys: [hour(index), "acme"], clicks: 1, impressions: 10 }))
      });
    }
    if (href.includes("/searchAnalytics/query")) {
      return reply({
        rows: [
          { keys: ["acme vs rival", "https://example.com/blog/tools"], clicks: 2, impressions: 900, position: 6.2 },
          {
            keys: ["how do i export invoices", "https://www.example.com/help"],
            clicks: 0,
            impressions: 400,
            position: 4
          }
        ]
      });
    }
    throw new Error(`unexpected ${href}`);
  };
  try {
    const props = await mcpCall(world, key, "tools/call", { name: "gsc_list_properties", arguments: {} });
    assert.match(props.body.result.content[0].text, /sc-domain:example\.com/);
    const rows = await mcpCall(world, key, "tools/call", {
      name: "gsc_query",
      arguments: { site: "example.com", dimensions: ["query", "page"], limit: 2 }
    });
    const queried = JSON.parse(rows.body.result.content[0].text);
    assert.equal(queried.siteUrl, "sc-domain:example.com");
    assert.equal(queried.rows[0].keys.query, "acme vs rival");
    assert.equal(queried.next_offset, 2);
    const hourly = JSON.parse(
      (
        await mcpCall(world, key, "tools/call", {
          name: "gsc_query",
          arguments: { site: "example.com", period: "24h", dimensions: ["query"] }
        })
      ).body.result.content[0].text
    );
    assert.deepEqual(hourly.dimensions, ["hour", "query"]);
    assert.equal(hourly.period, "24h");
    assert.equal(hourly.rows.length, 24, "only the last 24 of the 30 hours Google sent");
    assert.equal(hourly.updatedThrough, "2026-12-14T12:00:00.000Z");
    assert.equal(hourly.rows[0].keys.hour, "2026-12-14T12:00:00.000Z");
    const sent = JSON.parse(seen.findLast((entry) => entry.body.includes("hourly_all")).body);
    assert.deepEqual(sent.dimensions, ["hour", "query"]);
    const compare = await mcpCall(world, key, "tools/call", { name: "gsc_comparison_queries", arguments: {} });
    const comparisons = JSON.parse(compare.body.result.content[0].text).results;
    assert.deepEqual(
      comparisons.map((item) => [item.query, item.action, item.suggestedPath]),
      [["acme vs rival", "create", "/acme-vs-rival"]]
    );
    assert.ok(seen.some((entry) => entry.body.includes("includingRegex")));
    const questions = await mcpCall(world, key, "tools/call", { name: "gsc_question_queries", arguments: {} });
    assert.equal(JSON.parse(questions.body.result.content[0].text).results[0].heading, "How do i export invoices?");
  } finally {
    globalThis.fetch = realFetch;
  }
});

async function plausibleOpportunities(siteEntry, site) {
  const world = createWorld();
  Object.assign(world.env, {
    GOOGLE_OAUTH_CLIENT_ID: "client",
    GOOGLE_OAUTH_CLIENT_SECRET: "secret",
    GOOGLE_TOKEN_KEY: randomBytes(32).toString("base64url"),
    FIX_APPLY_ENCRYPTION_KEY: randomBytes(32).toString("base64url")
  });
  const { saveGoogleConnection } = await import("../worker/lib/google.js");
  await saveGoogleConnection(world.env, OWNER, {
    refreshToken: "refresh",
    scope: "https://www.googleapis.com/auth/webmasters.readonly",
    googleEmail: "owner@gmail.example"
  });
  const { saveAnalyticsSource } = await import("../worker/lib/analytics-sources.js");
  await saveAnalyticsSource(world.env, OWNER, "example.com", "plausible", {
    baseUrl: "https://plausible.io",
    siteId: "example.com",
    apiKey: "pk"
  });
  const now = new Date().toISOString();
  world.db.insert("offer_entitlements", {
    id: "ent-pro",
    owner_email: OWNER,
    offer_key: "proof_monitoring",
    status: "active",
    source: "dodo_subscription",
    created_at: now,
    updated_at: now
  });
  const key = seedApiKey(world, OWNER);
  const queried = new Set();
  let plausibleCalls = 0;
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url) => {
    const href = String(url);
    const reply = (value) => new Response(JSON.stringify(value), { headers: { "content-type": "application/json" } });
    if (href.startsWith("https://oauth2.googleapis.com/token")) return reply({ access_token: "ya29" });
    if (href.startsWith("https://plausible.io/")) {
      plausibleCalls += 1;
      return reply({
        results: [
          { dimensions: ["/shop/x"], metrics: [400, 450] },
          { dimensions: ["/blog/post"], metrics: [30, 40] }
        ]
      });
    }
    if (href.endsWith("/webmasters/v3/sites")) {
      return reply({
        siteEntry: siteEntry.map((siteUrl) => ({ siteUrl, permissionLevel: "siteOwner" }))
      });
    }
    const property = decodeURIComponent(href.match(/\/webmasters\/v3\/sites\/([^/]+)\//)?.[1] || "");
    if (property) queried.add(property);
    if (href.includes("/searchAnalytics/query")) {
      const page =
        property === "sc-domain:example.com" ? "https://example.com/shop/x" : "https://example.com/blog/post";
      return reply({ rows: [{ keys: ["crm tips", page], clicks: 3, impressions: 900, position: 7.4 }] });
    }
    return reply({});
  };
  try {
    const result = await mcpCall(world, key, "tools/call", { name: "gsc_opportunities", arguments: { site } });
    return { answer: JSON.parse(result.body.result.content[0].text), queried: [...queried], plausibleCalls };
  } finally {
    globalThis.fetch = realFetch;
  }
}

const hostWideWarning = (answer) => answer.warnings.find((line) => /Analytics is host-wide/.test(line));

test("Search Console opportunities read the property asked for, not the one the host is linked to", async () => {
  const { answer, queried, plausibleCalls } = await plausibleOpportunities(
    ["sc-domain:example.com", "https://example.com/blog/"],
    "https://example.com/blog/"
  );
  assert.equal(answer.siteUrl, "https://example.com/blog/");
  assert.equal(answer.property_used, "https://example.com/blog/");
  assert.deepEqual(queried, ["https://example.com/blog/"], "only the asked-for property is read");
  assert.ok(plausibleCalls > 0, "the host has a Plausible source");
  assert.ok(!JSON.stringify(answer).includes("/shop/x"), "host-wide Plausible pages stay out of a /blog/ answer");
  assert.notEqual(answer.performance?.totals?.sessions, 490);
  assert.match(hostWideWarning(answer) || "", /left out for https:\/\/example\.com\/blog\/\./);
});

test("a subfolder property that is the host's own link still leaves host-wide analytics out", async () => {
  const { answer } = await plausibleOpportunities(["https://example.com/blog/"], "https://example.com/blog/");
  assert.equal(answer.property_used, "https://example.com/blog/");
  assert.ok(!JSON.stringify(answer).includes("/shop/x"));
  assert.ok(hostWideWarning(answer));
});

test("the root and domain properties keep the host's analytics, with no host-wide warning", async () => {
  for (const site of ["https://example.com/", "sc-domain:example.com"]) {
    const { answer } = await plausibleOpportunities(
      ["sc-domain:example.com", "https://example.com/", "https://example.com/blog/"],
      site
    );
    assert.equal(answer.property_used, site);
    assert.ok(JSON.stringify(answer).includes("/shop/x"), `${site} keeps Plausible pages`);
    assert.equal(hostWideWarning(answer), undefined, `${site} gets no host-wide warning`);
  }
});

test("an owner ignores a problem, the report drops it from the score, and stop ignoring brings it back", async () => {
  const world = createWorld();
  const session = signIn(world, OWNER);
  seedReport(world, { id: "shop-example-com-ignore", ownerEmail: OWNER });
  const path = "/api/reports/shop-example-com-ignore";
  const ignore = await call(world, `${path}/ignored-issues`, {
    method: "POST",
    session,
    body: { findingId: "missing-title-home", note: "staging page" }
  });
  assert.equal(ignore.status, 200);
  const { rule } = await ignore.json();
  const hidden = await (await call(world, path, { session })).json();
  assert.equal(hidden.findings.length, 0);
  assert.equal(hidden.ignoredFindings[0].ignoreNote, "staging page");
  assert.equal(hidden.score, 100);

  const stranger = await call(world, `${path}/ignored-issues`, {
    method: "POST",
    session: signIn(world, OTHER),
    body: { findingId: "missing-title-home" }
  });
  assert.equal(stranger.status, 404);

  const undo = await call(world, `${path}/ignored-issues`, { method: "DELETE", session, body: rule });
  assert.equal((await undo.json()).removed, 1);
  const back = await (await call(world, path, { session })).json();
  assert.equal(back.findings.length, 1);
});

test("an owner connects the AI crawler beacon and sees crawler visits; a wrong token is refused", async () => {
  const world = createWorld();
  const session = signIn(world, OWNER);
  seedReport(world, { id: "shop-example-com-crawlers", ownerEmail: OWNER });
  const path = "/api/reports/shop-example-com-crawlers";
  assert.equal((await (await call(world, `${path}/crawler-hits`, { session })).json()).connected, false);
  const setup = await (await call(world, `${path}/crawler-beacon`, { method: "POST", session, body: {} })).json();
  assert.match(setup.token, /^sfk_beacon_/);
  assert.match(setup.snippets.cloudflare, new RegExp(setup.token));

  const refused = await call(world, "/api/crawler-hits", { method: "POST", bearer: "sfk_beacon_nope", body: {} });
  assert.equal(refused.status, 401);
  const sent = await call(world, "/api/crawler-hits", {
    method: "POST",
    bearer: setup.token,
    body: {
      hits: [
        { ua: "GPTBot/1.1", path: "/", status: 200 },
        { ua: "GPTBot/1.1", path: "/", status: 200 }
      ]
    }
  });
  assert.equal((await sent.json()).accepted, 2);

  const seen = await (await call(world, `${path}/crawler-hits`, { session })).json();
  assert.equal(seen.summary.totals.ai, 2);

  const today = new Date().toISOString().slice(0, 10);
  const insert = world.db.sqlite.prepare(
    "INSERT INTO crawler_hits (owner_email, target_host, day, crawler, path, status, hits) VALUES (?, ?, ?, ?, ?, ?, 1)"
  );
  const [{ target_host: host }] = world.db.sqlite.prepare("SELECT target_host FROM crawler_beacons").all();
  for (let index = 0; index < 2000; index += 1) insert.run(OWNER, host, today, "Googlebot", `/p${index}`, 200);
  await call(world, "/api/crawler-hits", {
    method: "POST",
    bearer: setup.token,
    body: {
      hits: [
        { ua: "GPTBot/1.1", path: "/", status: 200 },
        { ua: "GPTBot/1.1", path: "/brand-new", status: 200 },
        { ua: "GPTBot/1.1", path: "/another-new", status: 200 }
      ]
    }
  });
  const hitsFor = (pathName) =>
    world.db.sqlite.prepare("SELECT hits FROM crawler_hits WHERE crawler = 'GPTBot' AND path = ?").get(pathName)?.hits;
  assert.equal(hitsFor("/"), 3, "a path already stored today keeps counting");
  assert.equal(hitsFor("/brand-new"), undefined, "a full day stores no new paths");
  assert.equal(hitsFor("(other)"), 2, "new paths roll into (other)");
  const stranger = await call(world, `${path}/crawler-hits`, { session: signIn(world, OTHER) });
  assert.equal(stranger.status, 404);
});

test("real-visitor speed: a key from the report, beacons from the site only, p75 per device and slow pages", async () => {
  const world = createWorld();
  const session = signIn(world, OWNER);
  seedReport(world, { id: "shop-example-com-rum", ownerEmail: OWNER });
  const path = "/api/reports/shop-example-com-rum";
  assert.equal((await (await call(world, `${path}/real-visitors`, { session })).json()).connected, false);
  const setup = await (await call(world, `${path}/rum-key`, { method: "POST", session, body: {} })).json();
  assert.match(setup.snippet, new RegExp(`data-key="${setup.key}"`));
  const script = await call(world, "/rum.js");
  assert.match(script.headers.get("content-type"), /javascript/);
  const beacon = (origin, view) =>
    app.fetch(
      new Request(`${ORIGIN}/api/rum`, {
        method: "POST",
        headers: { origin, "content-type": "text/plain;charset=UTF-8" },
        body: JSON.stringify({ k: setup.key, d: "phone", ...view })
      }),
      world.env,
      fakeCtx()
    );
  for (let index = 0; index < 30; index += 1)
    assert.equal((await beacon("https://shop.example.com", { p: "/", lcp: 1200, cls: 0, ttfb: 300 })).status, 204);
  for (let index = 0; index < 12; index += 1)
    await beacon("https://www.shop.example.com", { p: "/shoes?x=1", lcp: 5200, cls: 0.3, el: "img#hero" });
  await beacon("https://evil.example.net", { p: "/", lcp: 59000 });
  await beacon("https://shop.example.com", { p: "/", lcp: 900, r: "chatgpt.com" });
  await beacon("https://shop.example.com", { p: "/", lcp: 900, u: "perplexity.ai" });
  await beacon("https://shop.example.com", { p: "/", lcp: 900, r: "www.google.com" });
  await beacon("https://shop.example.com", { p: "/gone", lcp: 300, s: 404, r: "news.example.org" });
  await beacon("https://shop.example.com", { p: "/gone", lcp: 300, s: 404, rp: "/blog" });
  const seen = await (await call(world, `${path}/real-visitors`, { session })).json();
  assert.equal(seen.summary.status, "ready");
  assert.equal(seen.summary.views, 47);
  assert.deepEqual(seen.missingPages, [
    {
      path: "/gone",
      views: 2,
      sources: [
        { kind: "page", from: "/blog", views: 1 },
        { kind: "site", from: "news.example.org", views: 1 }
      ]
    }
  ]);
  assert.deepEqual(seen.aiVisits.engines, [
    { engine: "ChatGPT", views: 1 },
    { engine: "Perplexity", views: 1 }
  ]);
  assert.equal(seen.summary.devices.phone.metrics.lcp.p75, 5000);
  assert.equal(seen.summary.devices.phone.passes, false);
  assert.deepEqual(
    seen.summary.slowPages.map((page) => [page.path, page.lcpPoor, page.clsPoor, page.lcpElement]),
    [["/shoes", 100, 100, "img#hero"]]
  );
  const stranger = await call(world, `${path}/real-visitors`, { session: signIn(world, OTHER) });
  assert.equal(stranger.status, 404);

  world.db.sqlite.prepare("UPDATE rum_days SET views = 5000").run();
  await beacon("https://shop.example.com", { p: "/late", lcp: 900, r: "chatgpt.com" });
  const late = world.db.sqlite
    .prepare("SELECT path, views FROM rum_ai_visits WHERE path IN ('/late', '(other)')")
    .all();
  assert.deepEqual(
    late.map((row) => [row.path, row.views]),
    [["(other)", 1]],
    "past the daily cap AI visits still count, under (other)"
  );
  world.db.sqlite.prepare("UPDATE rum_days SET views = 20000").run();
  await beacon("https://shop.example.com", { p: "/", lcp: 900 });
  const capped = world.db.sqlite.prepare("SELECT views FROM rum_days").get().views;
  for (let index = 0; index < 5; index += 1) await beacon("https://shop.example.com", { p: "/", lcp: 900 });
  assert.equal(
    world.db.sqlite.prepare("SELECT views FROM rum_days").get().views,
    capped,
    "a full day writes nothing more"
  );
});

test("an owner scores a page against pasted competing pages and the score is kept on the report", async () => {
  const world = createWorld();
  const session = signIn(world, OWNER);
  seedReport(world, { id: "shop-example-com-content", ownerEmail: OWNER });
  const words = (seed) => Array.from({ length: 300 }, (_, i) => `w${seed}q${i}`).join(" ");
  const pages = {
    "https://shop.example.com/shoes": "<main><h1>Shoes</h1><p>Road running shoes for everyone.</p></main>",
    "https://a.example.net/": `<title>Trail running shoes</title><main><h2>Heel drop</h2><p>heel drop grip ${words(1)}</p></main>`,
    "https://b.example.org/": `<title>Trail running shoes</title><main><h2>Heel drop</h2><p>heel drop grip ${words(2)}</p></main>`
  };
  const fetcher = async (url) =>
    pages[url]
      ? new Response(pages[url], { headers: { "content-type": "text/html" } })
      : new Response("", { status: 404 });
  const ask = (body) =>
    scoreContent(
      new Request(`${ORIGIN}/api/reports/shop-example-com-content/content-score`, {
        method: "POST",
        headers: { cookie: `sfk_beta_session=${session}`, "content-type": "application/json" },
        body: JSON.stringify(body)
      }),
      world.env,
      { fetcher, privateAddressResolver: async () => false }
    );
  const offSite = await ask({ keyword: "trail running shoes", pageUrl: "https://a.example.net/" });
  assert.equal(offSite.status, 400);
  const noRivals = await ask({ keyword: "trail running shoes", pageUrl: "https://shop.example.com/shoes" });
  assert.equal(noRivals.status, 422);

  const response = await ask({
    keyword: "trail running shoes",
    pageUrl: "https://shop.example.com/shoes",
    competitorUrls: ["https://a.example.net/", "https://b.example.org/", "https://gone.example.com/"]
  });
  assert.equal(response.status, 200);
  const { score } = await response.json();
  assert.equal(score.terms.find((term) => term.term === "heel drop").status, "missing");
  assert.deepEqual(score.unreadable, [{ url: "https://gone.example.com/", reason: "HTTP 404" }]);
  const kept = await (await call(world, "/api/reports/shop-example-com-content/content-score", { session })).json();
  assert.equal(kept.scores[0].keyword, "trail running shoes");

  const key = seedApiKey(world, OWNER);
  const draftCheck = (body) =>
    apiDraftCheck(
      new Request(`${ORIGIN}/v1/draft-check`, {
        method: "POST",
        headers: { authorization: `Bearer ${key}`, "content-type": "application/json" },
        body: JSON.stringify(body)
      }),
      world.env,
      { fetcher, privateAddressResolver: async () => false }
    );
  const draft = { html: "<h1>Trail shoes</h1><p>Our trail running shoes grip.</p>", title: "Trail running shoes" };
  world.env.SEOFIXKIT_TEASER_REPORTS = "true";
  assert.equal((await draftCheck(draft)).status, 402, "drafts are checked on paid plans only");
  world.db.insert("offer_entitlements", {
    id: "ent-draft",
    owner_email: OWNER,
    offer_key: "proof_monitoring",
    status: "active",
    source: "dodo_subscription",
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString()
  });
  const checked = await (
    await draftCheck({
      ...draft,
      keyword: "trail running shoes",
      competitor_urls: ["https://a.example.net/", "https://b.example.org/"]
    })
  ).json();
  assert.equal(checked.checks.title.fits, true);
  assert.equal(checked.checks.placement.title, true);
  assert.equal(checked.score.terms.find((term) => term.term === "heel drop").status, "missing");
  assert.deepEqual(checked.checks.images.images, 0);

  const pictured = await (
    await draftCheck({
      ...draft,
      html: `${draft.html}<p>Grip test <img alt="IMG_2041.jpg"></p><img alt="Trail running shoes on a wet rock"><img>`,
      keyword: "trail running shoes"
    })
  ).json();
  assert.equal(pictured.checks.images.images, 3);
  assert.equal(pictured.checks.images.missing, 1);
  assert.deepEqual(pictured.checks.images.fileNames, ["IMG_2041.jpg"]);
  assert.equal(pictured.checks.images.keywordInAlt, true);
  assert.equal(pictured.checks.images.ok, false);
});

test("an API key builds a content brief once and scores drafts against it live, owner only", async () => {
  const world = createWorld();
  const key = seedApiKey(world, OWNER);
  const words = (seed) => Array.from({ length: 300 }, (_, i) => `w${seed}q${i}`).join(" ");
  const pages = {
    "https://a.example.net/": `<main><h2>Heel drop</h2><p>heel drop grip ${words(1)}</p></main>`,
    "https://b.example.org/": `<main><h2>Heel drop</h2><p>heel drop grip ${words(2)}</p></main>`
  };
  let fetched = 0;
  const fetcher = async (url) => {
    fetched += 1;
    return new Response(pages[url] || "", { status: pages[url] ? 200 : 404, headers: { "content-type": "text/html" } });
  };
  const post = (handler, path, body, secret = key) =>
    handler(
      new Request(`${ORIGIN}${path}`, {
        method: "POST",
        headers: { authorization: `Bearer ${secret}`, "content-type": "application/json" },
        body: JSON.stringify(body)
      }),
      world.env,
      { fetcher, privateAddressResolver: async () => false }
    );
  const input = {
    keyword: "trail running shoes",
    site: "shop.example.com",
    competitorUrls: ["https://a.example.net/", "https://b.example.org/"],
    market: "US",
    title: "Shoes",
    html: "# Shoes\nRoad running shoes."
  };
  const overviewFact = "Trail shoes with a 4 mm lug depth grip loose gravel and wet roots better.";
  world.reports.objects.set(
    `serp-cache/us-en/${createHash("sha256").update(input.keyword).digest("hex")}.json`,
    JSON.stringify({ checkedAt: "2026-01-01T00:00:00Z", organic: [], aiOverview: { shown: true, text: overviewFact } })
  );
  const first = await (await post(apiCreateContentBrief, "/v1/content-briefs", input)).json();
  assert.equal(first.ok, true);
  assert.match(first.brief.id, /^[a-f0-9]{20}$/);
  assert.equal(first.score.terms.find((term) => term.term === "heel drop").status, "missing");
  assert.equal(fetched, 2);
  assert.equal(first.brief.overview, true);
  assert.ok(first.brief.facts.some((fact) => fact.overview && fact.text === overviewFact));
  const overviewRow = (score) => score.factCoverage.facts.find((fact) => fact.text === overviewFact);
  assert.equal(overviewRow(first.score).covered, false);
  const again = await (await post(apiCreateContentBrief, "/v1/content-briefs", input)).json();
  assert.equal(again.brief.cached, true);
  assert.equal(fetched, 2);

  const path = `/v1/content-briefs/${first.brief.id}/score`;
  const better = await (
    await post(apiScoreContentDraft, path, {
      title: "Trail running shoes",
      html: `# Trail running shoes\n## Heel drop\nTrail running shoes: heel drop and grip. ${overviewFact} ${words(1)}`
    })
  ).json();
  assert.ok(better.score.score > first.score.score + 20);
  assert.equal(overviewRow(better.score).covered, true);
  assert.ok(better.score.factCoverage.covered > first.score.factCoverage.covered);
  assert.equal(better.score.terms.find((term) => term.term === "heel drop").status, "covered");
  const stranger = await post(apiScoreContentDraft, path, { html: "x" }, seedApiKey(world, OTHER));
  assert.equal(stranger.status, 404);
});

test("an owner sends problems to GitHub Issues once, and a Sheets feed serves the latest audit", async () => {
  const world = createWorld();
  world.env.FIX_APPLY_ENCRYPTION_KEY = Buffer.from(randomBytes(32)).toString("base64url");
  const session = signIn(world, OWNER);
  seedReport(world, { id: "shop-example-com-trackers", ownerEmail: OWNER });
  const saved = await call(world, "/api/trackers", {
    method: "POST",
    session,
    body: { provider: "github", config: { token: "ghp_secret", repo: "acme/site" } }
  });
  assert.equal((await saved.json()).tracker.label, "acme/site");
  const stored = await world.env.WAITLIST_DB.prepare("SELECT config_sealed FROM tracker_connections").first();
  assert.doesNotMatch(stored.config_sealed, /ghp_secret/);

  const sent = [];
  const fetcher = async (url, init) => {
    sent.push({ url, body: JSON.parse(init.body), auth: init.headers.authorization });
    return Response.json(
      { html_url: `https://github.com/acme/site/issues/${sent.length}`, number: sent.length },
      { status: 201 }
    );
  };
  const push = () =>
    pushToTracker(
      new Request(`${ORIGIN}/api/reports/shop-example-com-trackers/tracker-push`, {
        method: "POST",
        headers: { cookie: `sfk_beta_session=${session}`, "content-type": "application/json" },
        body: JSON.stringify({ provider: "github" })
      }),
      world.env,
      { id: "shop-example-com-trackers" },
      { fetcher }
    );
  const first = await (await push()).json();
  assert.equal(first.created.length, 1);
  assert.equal(sent[0].auth, "Bearer ghp_secret");
  assert.match(sent[0].body.body, /\/beta\/reports\/shop-example-com-trackers/);
  const again = await (await push()).json();
  assert.equal(again.created.length, 0);
  assert.equal(sent.length, 1);

  const feed = await (
    await call(world, "/api/reports/shop-example-com-trackers/feed", { method: "POST", session, body: {} })
  ).json();
  const path = new URL(feed.issuesUrl).pathname;
  const issues = await call(world, path);
  assert.match(issues.headers.get("content-type"), /text\/csv/);
  const rows = (await issues.text()).trim().split("\n");
  assert.equal(rows[0], "priority,severity,issue,page,fix,status,audited_at,report_id");
  assert.equal(rows.length, 2);
  const history = await (await call(world, new URL(feed.historyUrl).pathname)).text();
  assert.match(history, /^date,score,critical/);
  assert.equal((await call(world, "/api/feeds/sfk_feed_wrong/issues.csv")).status, 404);
});

test("an API key subscribes a Zapier hook to critical changes and removes it", async () => {
  const world = createWorld();
  world.env.SEOFIXKIT_API_WEBHOOK_SECRET = "test-webhook-seed";
  const bearer = seedApiKey(world, OWNER);
  const created = await call(world, "/v1/webhooks", {
    method: "POST",
    bearer,
    body: { url: "https://hooks.zapier.com/hooks/standard/1/abc/", events: ["page.critical_change"] }
  });
  assert.equal(created.status, 200);
  const { webhook } = await created.json();
  assert.deepEqual(webhook.events, ["page.critical_change"]);
  assert.equal(
    (await call(world, "/v1/webhooks", { method: "POST", body: { url: "https://x.example/" } })).status,
    401
  );
  const stranger = await call(world, `/v1/webhooks/${webhook.id}`, {
    method: "DELETE",
    bearer: seedApiKey(world, OTHER)
  });
  assert.equal(stranger.status, 404);
  const removed = await call(world, `/v1/webhooks/${webhook.id}`, { method: "DELETE", bearer });
  assert.equal((await removed.json()).status, "revoked");
});

test("chat hooks made before new alerts follow the chat defaults, and any hook's events can be changed", async () => {
  const { deliverApiWebhooks } = await import("../worker/lib/webhooks.js");
  const world = createWorld();
  world.env.SEOFIXKIT_API_WEBHOOK_SECRET = "test-webhook-seed";
  const bearer = seedApiKey(world, OWNER);
  const at = "2026-12-01T00:00:00.000Z";
  const historic = (lists, size) => lists.find((list) => list.split(" ").length === size).split(" ");
  const dashboardDec6 = historic(LEGACY_ALL_EVENT_LISTS, 15);
  assert.ok(dashboardDec6.includes("repair_action.drafted"), "the 6 Dec dashboard list, saved for chat hooks too");
  const rows = {
    slack: { url: "https://hooks.slack.com/services/T/B/x", events: dashboardDec6 },
    oldSlack: { url: "https://hooks.slack.com/services/T/B/z", events: historic(LEGACY_CHAT_DEFAULT_LISTS, 9) },
    everything: { url: "https://hooks.example/all", events: historic(LEGACY_ALL_EVENT_LISTS, 33) },
    picked: { url: "https://hooks.slack.com/services/T/B/y", events: ["rank.dropped"] },
    auditOnly: { url: "https://hooks.slack.com/services/T/B/w", events: ["audit.completed"] },
    big: {
      url: "https://hooks.example/big",
      events: historic(LEGACY_ALL_EVENT_LISTS, 23).filter(
        (event) => !["page.critical_change", "lead.created"].includes(event)
      )
    }
  };
  const ids = {};
  for (const [name, row] of Object.entries(rows)) {
    ids[name] = crypto.randomUUID();
    world.db.insert("api_webhooks", {
      id: ids[name],
      owner_email: OWNER,
      url: row.url,
      events_json: JSON.stringify(row.events),
      sites_json: "[]",
      status: "active",
      created_at: at,
      updated_at: at
    });
  }
  const fetcher = async () => new Response("ok");
  const reached = async (eventType) => {
    const before = new Set(
      (await world.db.prepare(`SELECT id FROM api_webhook_events`).all()).results.map((row) => row.id)
    );
    await deliverApiWebhooks(world.env, OWNER, eventType, WEBHOOK_EVENT_SAMPLES[eventType], {
      fetcher,
      resolvesToPrivateAddress: async () => false
    });
    const rowsAfter = (await world.db.prepare(`SELECT id, webhook_id FROM api_webhook_events`).all()).results;
    return Object.keys(ids)
      .filter((name) => rowsAfter.some((row) => !before.has(row.id) && row.webhook_id === ids[name]))
      .sort();
  };
  const modes = Object.fromEntries(
    world.db
      .rows("SELECT id, url, events_json, events_mode FROM api_webhooks")
      .map((row) => [Object.keys(ids).find((name) => ids[name] === row.id), webhookEventsMode(row)])
  );
  assert.deepEqual(modes, {
    slack: "default",
    oldSlack: "default",
    everything: "all",
    picked: "chosen",
    auditOnly: "chosen",
    big: "chosen"
  });
  assert.deepEqual(
    await reached("link.gained"),
    ["everything", "oldSlack", "slack"],
    "new alerts reach default and all-event hooks"
  );
  assert.deepEqual(await reached("ai_visibility.dropped"), ["everything", "oldSlack", "slack"]);
  assert.deepEqual(await reached("lead.created"), ["everything"], "a hand-picked list never gains events it left out");

  const stranger = await call(world, `/v1/webhooks/${ids.slack}`, {
    method: "PATCH",
    bearer: seedApiKey(world, OTHER),
    body: { events: ["rank.dropped"] }
  });
  assert.equal(stranger.status, 404);
  const narrowed = await call(world, `/v1/webhooks/${ids.slack}`, {
    method: "PATCH",
    bearer,
    body: { events: ["rank.dropped"], sites: ["www.shop.example"] }
  });
  assert.equal(narrowed.status, 200);
  const { webhook } = await narrowed.json();
  assert.deepEqual(webhook.events, ["rank.dropped"]);
  assert.equal(webhook.eventsMode, "chosen");
  assert.deepEqual(webhook.sites, ["shop.example"]);
  assert.deepEqual(await reached("link.gained"), ["everything", "oldSlack"]);
  const restored = await call(world, `/v1/webhooks/${ids.slack}`, {
    method: "PATCH",
    bearer,
    body: { events: "default" }
  });
  assert.equal((await restored.json()).webhook.eventsMode, "default");
  const all = await call(world, `/v1/webhooks/${ids.picked}`, { method: "PATCH", bearer, body: { events: "all" } });
  assert.equal((await all.json()).webhook.events.length, WEBHOOK_EVENTS.length);
  assert.equal((await call(world, `/v1/webhooks/${ids.picked}`, { method: "PATCH", bearer, body: {} })).status, 400);
  const eventsOf = (id) =>
    JSON.parse(world.db.rows("SELECT events_json FROM api_webhooks WHERE id = ?", id)[0].events_json);
  const before = eventsOf(ids.everything);
  for (const events of [["ai_visiblity.dropped"], ["rank.dropped", "link.gaind"], ["RANK.DROPPED"], []]) {
    const typo = await call(world, `/v1/webhooks/${ids.everything}`, { method: "PATCH", bearer, body: { events } });
    assert.equal(typo.status, 400, JSON.stringify(events));
    const refusal = await typo.json();
    if (events.length) {
      assert.deepEqual(
        refusal.unknown,
        events.filter((event) => !WEBHOOK_EVENTS.includes(event))
      );
      assert.match(refusal.error, /^Unknown events?: /);
    } else assert.match(refusal.error, /Pick at least one event/);
  }
  assert.deepEqual(eventsOf(ids.everything), before, "a refused edit leaves the hook's events alone");
  const created = await call(world, "/v1/webhooks", {
    method: "POST",
    bearer,
    body: { url: "https://hooks.zapier.com/hooks/standard/1/typo/", events: ["audit.complete"] }
  });
  assert.equal(created.status, 400);
  assert.deepEqual((await created.json()).unknown, ["audit.complete"]);
  assert.ok(OPENAPI.paths["/v1/webhooks/{webhook_id}"].patch, "the edit route is in OpenAPI");
});

test("webhook limits follow the plan, and a webhook can be limited to chosen sites", async () => {
  const world = createWorld();
  world.env.SEOFIXKIT_API_WEBHOOK_SECRET = "test-webhook-seed";
  const bearer = seedApiKey(world, OWNER);
  const hook = (n, body = {}) =>
    call(world, "/v1/webhooks", {
      method: "POST",
      bearer,
      body: { url: `https://hooks.zapier.com/hooks/standard/1/h${n}/`, events: ["audit.completed"], ...body }
    });
  const site = await hook(0, { sites: ["https://www.Shop.example.com/pricing"] });
  assert.equal(site.status, 200);
  assert.deepEqual((await site.json()).webhook.sites, ["shop.example.com"]);
  assert.equal((await hook(99, { sites: ["not a domain"] })).status, 400);
  for (let n = 1; n < 5; n += 1) assert.equal((await hook(n)).status, 200);
  const sixth = await hook(5);
  assert.equal(sixth.status, 429);
  const refusal = await sixth.json();
  assert.equal(refusal.code, "WEBHOOK_LIMIT");
  assert.equal(refusal.limit, 5);
  const now = new Date().toISOString();
  world.db.insert("offer_entitlements", {
    id: "ent-pro-hooks",
    owner_email: OWNER,
    offer_key: "proof_monitoring",
    status: "active",
    source: "dodo_subscription",
    created_at: now,
    updated_at: now
  });
  assert.equal((await hook(5)).status, 200, "Pro allows more than 5");

  const row = (sites) => ({ sites_json: sites === undefined ? null : JSON.stringify(sites) });
  const shop = webhookEventSite(WEBHOOK_EVENT_SAMPLES["audit.completed"]);
  assert.ok(shop, "audit events name their site");
  assert.equal(webhookCoversSite(row(), shop), true);
  assert.equal(webhookCoversSite(row([shop]), shop), true);
  assert.equal(webhookCoversSite(row(["other.example"]), shop), false);
  const broken = webhookEventSite(WEBHOOK_EVENT_SAMPLES["connection.broken"]);
  assert.equal(broken, "", "the sample break is account-wide");
  assert.equal(webhookCoversSite(row(), broken, "connection.broken"), true, "unfiltered hooks get every break");
  assert.equal(
    webhookCoversSite(row(["other.example"]), broken, "connection.broken"),
    false,
    "an account-wide break never reaches a client's site-scoped hook"
  );
  assert.equal(
    webhookCoversSite(row(["other.example"]), "", "comment.mentioned"),
    true,
    "other siteless events arrive"
  );
  const clientB = webhookEventSite({ site: { host: "clientb.example" }, connection: { service: "CMS" } });
  assert.equal(
    webhookCoversSite(row(["clienta.example"]), clientB, "connection.broken"),
    false,
    "no cross-client leak"
  );
  assert.equal(webhookCoversSite(row(["clientb.example"]), clientB, "connection.broken"), true);
  assert.equal(webhookEventSite({ site: { host: "www.Cafe.example" } }), "cafe.example");
});

test("an API key reads flat audit score rows for Looker Studio, filtered by site and date", async () => {
  const world = createWorld();
  const bearer = seedApiKey(world, OWNER);
  seedReport(world, { id: "shop-example-com-looker-1", ownerEmail: OWNER });
  seedReport(world, { id: "blog-example-com-looker-1", ownerEmail: OWNER, url: "https://blog.example.com/" });
  const history = [
    ["shop-example-com-looker-1", "shop.example.com", OWNER, "2026-11-02T10:00:00.000Z"],
    ["shop-example-com-gone", "shop.example.com", OWNER, "2026-10-01T10:00:00.000Z"],
    ["blog-example-com-looker-1", "blog.example.com", OWNER, "2026-11-03T10:00:00.000Z"],
    ["rival-example-org-looker", "rival.example.org", OTHER, "2026-11-02T10:00:00.000Z"]
  ];
  for (const [reportId, host, ownerEmail, createdAt] of history)
    world.db.insert("score_history", {
      owner_email: ownerEmail,
      report_id: reportId,
      url: `https://${host}/`,
      target_host: host,
      score: 72,
      total_findings: 1,
      created_at: createdAt
    });

  assert.equal((await call(world, "/v1/looker/audits")).status, 401);
  const all = await (await call(world, "/v1/looker/audits", { bearer })).json();
  assert.deepEqual(
    all.rows.map((row) => row.report_id),
    ["shop-example-com-gone", "shop-example-com-looker-1", "blog-example-com-looker-1"]
  );
  assert.deepEqual(all.rows[1], {
    date: "2026-11-02",
    audited_at: "2026-11-02T10:00:00.000Z",
    site: "shop.example.com",
    url: "https://shop.example.com/",
    report_id: "shop-example-com-looker-1",
    report_available: true,
    score: 72,
    total_issues: 1,
    critical: 1,
    warnings: 0,
    notices: 0,
    pages_crawled: 1
  });
  assert.equal(all.rows[0].report_available, false);
  assert.equal(all.rows[0].critical, null);

  const filtered = await (
    await call(world, "/v1/looker/audits?site=https://shop.example.com/&from=2026-11-01&to=2026-11-02", { bearer })
  ).json();
  assert.deepEqual(
    filtered.rows.map((row) => row.report_id),
    ["shop-example-com-looker-1"]
  );
  assert.equal((await call(world, "/v1/looker/audits?from=11/01/2026", { bearer })).status, 400);

  const issues = await (await call(world, "/v1/audits/shop-example-com-looker-1/issues", { bearer })).json();
  assert.equal(issues.issues[0].area, "Search snippets");
});

test("an owner saves content policy rules for a site; bad rules are refused and strangers can't read them", async () => {
  const world = createWorld();
  const session = signIn(world, OWNER);
  seedReport(world, { id: "shop-example-com-policy", ownerEmail: OWNER });
  const path = "/api/reports/shop-example-com-policy/content-policy";
  const bad = await call(world, path, { method: "PUT", session, body: { rules: "never say: cheap" } });
  assert.equal(bad.status, 400);
  assert.match((await bad.json()).error, /ban:, require: or brand:/);
  const saved = await call(world, path, {
    method: "PUT",
    session,
    body: { rules: "# ours\nBAN: guaranteed results\nrequire /blog/ : Affiliate links\nbrand: Shop Example" }
  });
  assert.equal(saved.status, 200);
  assert.equal((await saved.json()).count, 3);
  const read = await (await call(world, path, { session })).json();
  assert.equal(read.rules, "ban: guaranteed results\nrequire /blog/: Affiliate links\nbrand: Shop Example");
  assert.equal((await call(world, path, { session: signIn(world, OTHER) })).status, 404);
});

test("webhooks refuse cleanly when signing is off, and nothing half-made is left behind", async () => {
  const world = createWorld();
  const bearer = seedApiKey(world, OWNER);
  const created = await call(world, "/v1/webhooks", {
    method: "POST",
    bearer,
    body: { url: "https://hooks.zapier.com/hooks/standard/1/abc/", events: ["page.critical_change"] }
  });
  assert.equal(created.status, 503);
  assert.equal((await created.json()).code, "WEBHOOKS_OFF");
  assert.equal(world.db.rows("SELECT id FROM api_webhooks").length, 0);
});

test("Looker audits page past 1,000 rows with a cursor, oldest first, so no audit is dropped", async () => {
  const world = createWorld();
  const bearer = seedApiKey(world, OWNER);
  const stamps = Array.from({ length: 1005 }, (_, day) =>
    new Date(Date.UTC(2024, 0, 1) + day * 86_400_000).toISOString()
  );
  stamps.splice(999, 0, stamps[999]);
  stamps.forEach((createdAt, n) =>
    world.db.insert("score_history", {
      owner_email: OWNER,
      report_id: `r-${String(n).padStart(4, "0")}`,
      url: "https://shop.example.com/",
      target_host: "shop.example.com",
      score: 70,
      total_findings: 1,
      created_at: createdAt
    })
  );
  const first = await (await call(world, "/v1/looker/audits", { bearer })).json();
  assert.equal(first.rows.length, 1000);
  assert.equal(first.rows[0].report_id, "r-0000");
  assert.equal(first.truncated, true);
  assert.ok(first.next_cursor);
  const second = await (
    await call(world, `/v1/looker/audits?cursor=${encodeURIComponent(first.next_cursor)}`, { bearer })
  ).json();
  assert.equal(second.rows.length, 6);
  assert.equal(second.truncated, false);
  assert.equal(second.next_cursor, null);
  const ids = [...first.rows, ...second.rows].map((row) => row.report_id);
  assert.equal(new Set(ids).size, 1006);
  assert.deepEqual(ids, [...ids].sort());
  assert.equal((await call(world, "/v1/looker/audits?cursor=nope", { bearer })).status, 400);
  const short = await (await call(world, "/v1/looker/audits?from=2026-09-01", { bearer })).json();
  assert.equal(short.truncated, false);
});

test("/mcp passes a key's real refusal through instead of calling every key invalid", async () => {
  const world = createWorld();
  const secret = seedApiKey(world, OWNER);
  world.db.sqlite.prepare("UPDATE api_tokens SET scopes_json = ? WHERE owner_email = ?").run('["extension"]', OWNER);
  const { response } = await mcpCall(world, secret, "tools/list");
  const unknown = await mcpCall(world, "sfk_live_not-a-real-key", "tools/list");
  assert.equal(unknown.response.status, 401);
  assert.notEqual(response.status, 401, "an extension-only key is a 403, not an invalid token");
});

test("an owner sets a rank place by city: an ambiguous name offers choices, a full name saves, and empty clears it", async () => {
  const world = createWorld();
  Object.assign(world.env, { DATAFORSEO_LOGIN: "l", DATAFORSEO_PASSWORD: "p" });
  const session = signIn(world, OWNER);
  seedReport(world, { id: "shop-example-com-place", ownerEmail: OWNER });
  const path = "/api/reports/shop-example-com-place/rank-devices";
  const realFetch = globalThis.fetch;
  const asked = [];
  globalThis.fetch = async (url) => {
    asked.push(String(url));
    return Response.json({
      tasks: [
        {
          status_code: 20000,
          result: [
            { location_code: 1016367, location_name: "Springfield,Illinois,United States", location_type: "City" },
            { location_code: 1025197, location_name: "Springfield,Missouri,United States", location_type: "City" }
          ]
        }
      ]
    });
  };
  try {
    const before = await (await call(world, path, { session })).json();
    assert.equal(before.rankDevices.place, null);
    assert.equal(before.rankDevices.businessPlace, null, "no Business Profile, nothing offered");

    const bad = await call(world, path, { method: "PUT", body: { place: 12 }, session });
    assert.equal(bad.status, 400);

    const ambiguous = await call(world, path, { method: "PUT", body: { place: "Springfield" }, session });
    assert.equal(ambiguous.status, 422);
    const { suggestions } = await ambiguous.json();
    assert.deepEqual(suggestions, ["Springfield,Illinois,United States", "Springfield,Missouri,United States"]);
    assert.match(asked[0], /\/serp\/google\/locations\/us$/, "the site's own market is searched");

    const saved = await call(world, path, { method: "PUT", body: { place: suggestions[1] }, session });
    assert.equal(saved.status, 200);
    const got = await (await call(world, path, { session })).json();
    assert.deepEqual(got.rankDevices.place, { code: 1025197, name: "Springfield,Missouri,United States" });

    const cleared = await (await call(world, path, { method: "PUT", body: { place: "" }, session })).json();
    assert.equal(cleared.rankDevices.place, null);

    world.env.RANK_QUEUE = "false";
    const off = await call(world, path, { method: "PUT", body: { place: "Springfield" }, session });
    assert.equal(off.status, 409, "no queue, no place checks");
  } finally {
    globalThis.fetch = realFetch;
  }
});

test("an API key reads AI visibility rows for Looker Studio, per engine, filtered by site and date", async () => {
  const world = createWorld();
  const bearer = seedApiKey(world, OWNER);
  const at = "2026-11-01T00:00:00.000Z";
  for (const [id, owner, host] of [
    ["s-own", OWNER, "shop.example.com"],
    ["s-other", OTHER, "rival.example.org"]
  ]) {
    world.db.insert("ai_visibility_sites", {
      id,
      owner_email: owner,
      target_host: host,
      brand_json: JSON.stringify({ name: "Shop" }),
      next_run_at: at,
      created_at: at,
      updated_at: at
    });
    for (const day of ["2026-11-01", "2026-11-08"])
      world.db.insert("ai_visibility_runs", {
        id: `${id}-${day}`,
        site_id: id,
        owner_email: owner,
        status: "done",
        plan_json: "{}",
        total: 1,
        cursor: 1,
        summary_json: JSON.stringify({
          answers: 4,
          mentionRate: 50,
          citationRate: 25,
          shareOfVoice: [{ name: "Shop", isBrand: true, share: 60 }],
          byProvider: { anthropic: { answers: 4, mentionRate: 50, citationRate: 25 } },
          prompts: [],
          topSources: []
        }),
        started_at: `${day}T00:00:00.000Z`,
        finished_at: `${day}T00:05:00.000Z`
      });
  }
  assert.equal((await call(world, "/v1/looker/ai-visibility")).status, 401);
  const all = await (await call(world, "/v1/looker/ai-visibility", { bearer })).json();
  assert.equal(all.rows.length, 4);
  assert.ok(all.rows.every((row) => row.site === "shop.example.com"));
  assert.deepEqual(all.rows[1], {
    date: "2026-11-01",
    site: "shop.example.com",
    engine: "Claude",
    mention_rate: 50,
    citation_rate: 25,
    share_of_voice: null,
    positive_rate: null,
    negative_rate: null,
    top_negative_aspect: null
  });
  const filtered = await (
    await call(world, "/v1/looker/ai-visibility?site=shop.example.com&from=2026-11-05", { bearer })
  ).json();
  assert.deepEqual(
    filtered.rows.map((row) => [row.date, row.engine, row.share_of_voice]),
    [
      ["2026-11-08", "All engines", 60],
      ["2026-11-08", "Claude", null]
    ]
  );
  assert.equal((await call(world, "/v1/looker/ai-visibility?to=8/11/2026", { bearer })).status, 400);
});

test("Looker Studio rankings are flat rows per keyword check, scoped to the key's owner", async () => {
  const world = createWorld();
  const bearer = seedApiKey(world, OWNER);
  const snapshot = (owner, site, keyword, market, day, position, url = "") =>
    world.db.insert("serp_snapshots", {
      owner_email: owner,
      site_domain: site,
      keyword,
      market,
      checked_at: `${day}T06:00:00.000Z`,
      position,
      url,
      results_json: "[]",
      depth: 100
    });
  snapshot(OWNER, "shop.example.com", "blue widgets", "US", "2026-11-01", 4, "https://shop.example.com/widgets");
  snapshot(OWNER, "shop.example.com", "blue widgets", "US:mobile", "2026-11-01", 7, "https://shop.example.com/widgets");
  snapshot(OWNER, "shop.example.com", "blue widgets", "US:bing", "2026-11-02", 0);
  snapshot(OWNER, "www.blog.example.com", "widget guide", "GB", "2026-11-03", 12, "https://www.blog.example.com/g");
  snapshot(OTHER, "rival.example.org", "blue widgets", "US", "2026-11-01", 1);
  snapshot(
    OWNER,
    "shop.example.com",
    "blue widgets",
    "US:near1006886",
    "2026-11-04",
    2,
    "https://shop.example.com/leeds"
  );
  world.db.insert("rank_device_sites", {
    owner_email: OWNER,
    site_domain: "shop.example.com",
    devices: "desktop",
    place_code: 1006886,
    place_name: "Leeds,England,United Kingdom",
    updated_at: "2026-11-04T00:00:00.000Z"
  });

  assert.equal((await call(world, "/v1/looker/rankings")).status, 401);
  const all = await (await call(world, "/v1/looker/rankings", { bearer })).json();
  assert.equal(all.rows.length, 5);
  assert.deepEqual(all.rows[1], {
    date: "2026-11-01",
    site: "shop.example.com",
    keyword: "blue widgets",
    market: "US",
    location: "Whole country",
    location_code: null,
    device: "mobile",
    engine: "google",
    position: 7,
    ranked: true,
    depth: 100,
    url: "https://shop.example.com/widgets",
    tags: ""
  });
  assert.deepEqual(
    all.rows.map((row) => [row.engine, row.location, row.position, row.ranked]),
    [
      ["google", "Whole country", 4, true],
      ["google", "Whole country", 7, true],
      ["bing", "Whole country", null, false],
      ["google", "Whole country", 12, true],
      ["google", "Leeds,England,United Kingdom", 2, true]
    ]
  );
  assert.equal(all.rows[4].location_code, 1006886, "a city row never reads as a country-wide row");
  assert.equal(all.rows[4].device, "desktop");
  const blog = await (await call(world, "/v1/looker/rankings?site=https://blog.example.com/", { bearer })).json();
  assert.deepEqual(
    blog.rows.map((row) => [row.site, row.keyword]),
    [["blog.example.com", "widget guide"]]
  );
  const ranged = await (await call(world, "/v1/looker/rankings?from=2026-11-02&to=2026-11-02", { bearer })).json();
  assert.deepEqual(
    ranged.rows.map((row) => row.date),
    ["2026-11-02"]
  );
  assert.equal((await call(world, "/v1/looker/rankings?from=2/11/2026", { bearer })).status, 400);
  assert.equal(all.next_cursor, null);
  assert.equal(all.truncated, false);
});

test("Looker rankings page past 5,000 rows with a cursor, so no check is dropped", async () => {
  const world = createWorld();
  const bearer = seedApiKey(world, OWNER);
  const insert = world.db.sqlite.prepare(
    `INSERT INTO serp_snapshots (owner_email, site_domain, keyword, market, checked_at, position, url, results_json,
      depth) VALUES (?, 'shop.example.com', ?, 'US', ?, 3, '', '[]', 100)`
  );
  for (let n = 0; n < 5003; n += 1)
    insert.run(OWNER, `café ${n}`, `2026-11-${String(1 + (n % 20)).padStart(2, "0")}T06:00:00.000Z`);
  const first = await (await call(world, "/v1/looker/rankings", { bearer })).json();
  assert.equal(first.rows.length, 5000);
  assert.equal(first.truncated, true);
  assert.ok(first.next_cursor);
  const second = await (
    await call(world, `/v1/looker/rankings?cursor=${encodeURIComponent(first.next_cursor)}`, { bearer })
  ).json();
  assert.equal(second.rows.length, 3);
  assert.equal(second.next_cursor, null);
  const seen = new Set([...first.rows, ...second.rows].map((row) => `${row.date} ${row.keyword}`));
  assert.equal(seen.size, 5003);
  assert.equal((await call(world, "/v1/looker/rankings?cursor=nope", { bearer })).status, 400);
});

test("an owner picks the search country: the page language suggests one, a change clears the place, and empty goes back", async () => {
  const world = createWorld();
  Object.assign(world.env, { DATAFORSEO_LOGIN: "l", DATAFORSEO_PASSWORD: "p" });
  const session = signIn(world, OWNER);
  const report = seedReport(world, { id: "shop-example-com-market", ownerEmail: OWNER });
  world.reports.objects.set(
    "reports/shop-example-com-market.json",
    JSON.stringify({ ...report, pages: [{ url: "https://shop.example.com/", static: { lang: "en-GB" } }] })
  );
  const path = "/api/reports/shop-example-com-market/rank-devices";
  const realFetch = globalThis.fetch;
  globalThis.fetch = async () =>
    Response.json({
      tasks: [
        {
          status_code: 20000,
          result: [{ location_code: 1006886, location_name: "Leeds,England,United Kingdom", location_type: "City" }]
        }
      ]
    });
  try {
    const before = (await (await call(world, path, { session })).json()).rankDevices;
    assert.deepEqual(
      [before.market, before.marketChosen, before.domainMarket, before.suggestedMarket],
      ["US", false, "US", "GB"]
    );
    assert.ok(before.markets.includes("DE"));

    assert.equal((await call(world, path, { method: "PUT", body: { market: "ZZ" }, session })).status, 400);

    const uk = (await (await call(world, path, { method: "PUT", body: { market: "GB" }, session })).json()).rankDevices;
    assert.deepEqual([uk.market, uk.marketChosen, uk.suggestedMarket], ["GB", true, null]);

    const placed = await (await call(world, path, { method: "PUT", body: { place: "Leeds" }, session })).json();
    assert.equal(placed.rankDevices.place.name, "Leeds,England,United Kingdom");

    const back = (await (await call(world, path, { method: "PUT", body: { market: "" }, session })).json()).rankDevices;
    assert.deepEqual([back.market, back.marketChosen, back.place], ["US", false, null], "the UK place is cleared");
  } finally {
    globalThis.fetch = realFetch;
  }
});

test("Looker local rows: one per site, check day and Maps keyword, scoped to the key's owner", async () => {
  const world = createWorld();
  const bearer = seedApiKey(world, OWNER);
  const snap = (owner, site, day, keywords, reviews) =>
    world.db.insert("local_snapshots", {
      owner_email: owner,
      site,
      checked_at: `${day}T06:00:00.000Z`,
      profile_json: JSON.stringify({ reviews: { yours: reviews, rivals: [] } }),
      grid_json: JSON.stringify({ keywords })
    });
  snap(
    OWNER,
    "plumb.example.com",
    "2026-11-01",
    [{ keyword: "plumber", top3: 12, points: 49, averageRank: 4.2, ranks: [] }],
    80
  );
  snap(
    OWNER,
    "plumb.example.com",
    "2026-11-08",
    [{ keyword: "plumber", top3: 0, points: 0, averageRank: 0, ranks: [] }],
    84
  );
  snap(
    OTHER,
    "rival.example.org",
    "2026-11-01",
    [{ keyword: "plumber", top3: 49, points: 49, averageRank: 1, ranks: [] }],
    300
  );
  assert.equal((await call(world, "/v1/looker/local")).status, 401);
  const all = await (await call(world, "/v1/looker/local", { bearer })).json();
  assert.equal(all.truncated, false);
  assert.deepEqual(all.rows, [
    {
      date: "2026-11-01",
      site: "plumb.example.com",
      reviews: 80,
      keyword: "plumber",
      points: 49,
      top_three: 12,
      top_three_share: 0.245,
      average_rank: 4.2
    },
    {
      date: "2026-11-08",
      site: "plumb.example.com",
      reviews: 84,
      keyword: "plumber",
      points: 0,
      top_three: 0,
      top_three_share: null,
      average_rank: null
    }
  ]);
  const ranged = await (
    await call(world, "/v1/looker/local?site=www.plumb.example.com&from=2026-11-05", { bearer })
  ).json();
  assert.deepEqual(
    ranged.rows.map((row) => row.date),
    ["2026-11-08"]
  );
  assert.equal((await call(world, "/v1/looker/local?to=8/11/2026", { bearer })).status, 400);
});

test("Looker Business Profile rows: one per check that stored the 28-day numbers, scoped to the key's owner", async () => {
  const world = createWorld();
  const bearer = seedApiKey(world, OWNER);
  const snap = (owner, site, day, performance) =>
    world.db.insert("local_snapshots", {
      owner_email: owner,
      site,
      checked_at: `${day}T06:00:00.000Z`,
      profile_json: JSON.stringify({ name: "Plumb", ...(performance ? { performance } : {}) }),
      grid_json: null
    });
  const numbers = (calls) => ({
    through: "2026-10-29",
    days: 28,
    views: 500,
    calls,
    websiteClicks: 20,
    directions: 4,
    messages: 0,
    bookings: 0
  });
  snap(OWNER, "plumb.example.com", "2026-10-25", null);
  snap(OWNER, "plumb.example.com", "2026-11-01", numbers(12));
  snap(OWNER, "plumb.example.com", "2026-11-08", { ...numbers(9), through: "2026-11-05" });
  snap(OTHER, "rival.example.org", "2026-11-01", numbers(99));
  assert.equal((await call(world, "/v1/looker/business-profile")).status, 401);
  const all = await (await call(world, "/v1/looker/business-profile", { bearer })).json();
  assert.equal(all.truncated, false);
  assert.deepEqual(all.rows[0], {
    date: "2026-11-01",
    site: "plumb.example.com",
    through: "2026-10-29",
    days: 28,
    views: 500,
    calls: 12,
    website_clicks: 20,
    directions: 4,
    messages: 0,
    bookings: 0
  });
  assert.deepEqual(
    all.rows.map((row) => row.calls),
    [12, 9],
    "checks without stored numbers have no row"
  );
  const ranged = await (
    await call(world, "/v1/looker/business-profile?site=plumb.example.com&from=2026-11-05", { bearer })
  ).json();
  assert.deepEqual(
    ranged.rows.map((row) => row.through),
    ["2026-11-05"]
  );
  assert.equal((await call(world, "/v1/looker/business-profile?site=%20/", { bearer })).status, 400);
});

test("an API key removes a site only when the id and confirmed domain match, and stops its work", async () => {
  const world = createWorld();
  const bearer = seedApiKey(world, OWNER);
  const id = claimSite(world, OWNER, "shop.example.com");
  const rivalId = claimSite(world, OTHER, "rival.example.org");
  const wrong = await call(world, `/v1/projects/${id}?confirm_host=other.example.com`, { method: "DELETE", bearer });
  assert.equal(wrong.status, 409);
  assert.equal((await wrong.json()).code, "CONFIRM_MISMATCH");
  assert.equal((await call(world, `/v1/projects/${rivalId}`, { method: "DELETE", bearer })).status, 404);
  const removed = await call(world, `/v1/projects/${id}?confirm_host=https://www.Shop.example.com/`, {
    method: "DELETE",
    bearer
  });
  assert.equal(removed.status, 200);
  const body = await removed.json();
  assert.equal(body.host, "shop.example.com");
  assert.equal(typeof body.stopped, "object");
  assert.equal((await call(world, `/v1/projects/${id}`, { method: "DELETE", bearer })).status, 404);
  const listed = await (await call(world, "/v1/projects", { bearer })).json();
  assert.deepEqual(listed.projects, []);
  const { body: mcp } = await mcpCall(world, bearer, "tools/call", {
    name: "remove_site",
    arguments: { site_id: rivalId, confirm_host: "rival.example.org" }
  });
  assert.ok(mcp.result.isError, "another owner's site can't be removed over MCP");
});

test("an API key compares two kept reports of one site, and a free account gets the plan lock", async () => {
  const world = createWorld();
  const bearer = seedApiKey(world, OWNER);
  seedReport(world, { id: "shop-example-com-old", ownerEmail: OWNER });
  world.db.sqlite
    .prepare("UPDATE audit_reports SET created_at = ? WHERE id = ?")
    .run(new Date(Date.now() - DAY).toISOString(), "shop-example-com-old");
  const newer = reportBody("shop-example-com-new", "https://shop.example.com/");
  newer.findings = [];
  newer.score = 90;
  seedReport(world, { id: "shop-example-com-new", ownerEmail: OWNER });
  world.reports.objects.set("reports/shop-example-com-new.json", JSON.stringify(newer));
  seedReport(world, { id: "blog-example-com-other", ownerEmail: OWNER, url: "https://blog.example.com/" });

  const listed = await (await call(world, "/v1/audits/shop-example-com-new/compare", { bearer })).json();
  assert.deepEqual(
    listed.options.map((option) => option.id),
    ["shop-example-com-old"]
  );
  const elsewhere = await call(world, "/v1/audits/shop-example-com-new/compare?with=blog-example-com-other", {
    bearer
  });
  assert.equal(elsewhere.status, 404);
  const compared = await (
    await call(world, "/v1/audits/shop-example-com-old/compare?with=shop-example-com-new", { bearer })
  ).json();
  assert.equal(compared.newer.id, "shop-example-com-new");
  assert.equal(compared.older.id, "shop-example-com-old");
  assert.ok(compared.delta && typeof compared.delta === "object");
  assert.match(JSON.stringify(compared.delta), /Missing title on home/);

  const { body: mcp } = await mcpCall(world, bearer, "tools/call", {
    name: "compare_reports",
    arguments: { audit_id: "shop-example-com-new", with_id: "shop-example-com-old" }
  });
  assert.match(mcp.result.content[0].text, /shop-example-com-old/);

  world.env.SEOFIXKIT_TEASER_REPORTS = "true";
  const locked = await call(world, "/v1/audits/shop-example-com-new/compare", { bearer });
  assert.equal(locked.status, 402);
});

test("Looker review topic rows: one per run and topic, shares from 0 to 1, scoped to the key's owner", async () => {
  const world = createWorld();
  const bearer = seedApiKey(world, OWNER);
  const run = (owner, site, day, rivalsComplaints) =>
    world.db.insert("review_themes", {
      owner_email: owner,
      site,
      checked_at: `${day}T06:00:00.000Z`,
      result_json: JSON.stringify({
        checkedAt: `${day}T06:00:00.000Z`,
        you: { reviews: 40 },
        rows: [
          {
            theme: "speed",
            label: "Speed and wait time",
            you: { mentions: 10, praise: 5, complaints: 20 },
            rivals: { praise: 10, complaints: rivalsComplaints }
          }
        ]
      })
    });
  run(OWNER, "plumb.example.com", "2026-11-01", 5);
  run(OWNER, "plumb.example.com", "2026-11-20", null);
  run(OTHER, "rival.example.org", "2026-11-01", 1);
  assert.equal((await call(world, "/v1/looker/review-themes")).status, 401);
  const all = await (await call(world, "/v1/looker/review-themes", { bearer })).json();
  assert.equal(all.truncated, false);
  assert.deepEqual(all.rows[0], {
    date: "2026-11-01",
    site: "plumb.example.com",
    theme: "Speed and wait time",
    reviews: 40,
    mentions: 10,
    praise: 0.05,
    complaints: 0.2,
    rivals_praise: 0.1,
    rivals_complaints: 0.05
  });
  assert.equal(all.rows.length, 2);
  const ranged = await (
    await call(world, "/v1/looker/review-themes?site=www.plumb.example.com&from=2026-11-05", { bearer })
  ).json();
  assert.deepEqual(
    ranged.rows.map((row) => [row.date, row.rivals_complaints]),
    [["2026-11-20", null]]
  );
  assert.equal((await call(world, "/v1/looker/review-themes?from=1/11/2026", { bearer })).status, 400);
});

test("the reports list narrows to one site, with or without www., when asked for a host", async () => {
  const world = createWorld();
  const session = signIn(world, OWNER);
  seedReport(world, { id: "site-a-home", ownerEmail: OWNER, url: "https://shop.example.com/" });
  seedReport(world, { id: "site-a-www", ownerEmail: OWNER, url: "https://www.shop.example.com/pricing" });
  seedReport(world, { id: "site-b-home", ownerEmail: OWNER, url: "https://other.example.com/" });
  const ids = async (path) => {
    const response = await call(world, path, { session });
    assert.equal(response.status, 200);
    const body = await response.json();
    return { ids: body.reports.map((item) => item.id).sort(), total: body.total };
  };
  assert.deepEqual(await ids("/api/reports"), { ids: ["site-a-home", "site-a-www", "site-b-home"], total: 3 });
  assert.deepEqual(await ids("/api/reports?host=shop.example.com"), { ids: ["site-a-home", "site-a-www"], total: 2 });
  assert.deepEqual(await ids("/api/reports?host=www.other.example.com"), { ids: ["site-b-home"], total: 1 });
});
