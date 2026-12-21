import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import test from "node:test";
import { answerCoverage, coverageRule, isDataAnswer } from "../shared/answer-coverage.js";
import { app } from "../worker/index.js";
import { createTestD1 } from "./support/d1.mjs";

test("coverage names sources, date range, capped rows and missing connections", () => {
  const rows = Array.from({ length: 100 }, (_, index) => ({
    query: `q${index}`,
    date: `2026-11-${String((index % 28) + 1).padStart(2, "0")}`
  }));
  const coverage = answerCoverage({
    path: "/v1/search-console/query",
    query: { limit: "100" },
    body: { rows },
    connections: { google: "needs_reconnect" },
    now: Date.parse("2026-12-01T00:00:00Z")
  });
  assert.deepEqual(coverage.sources, ["Google Search Console"]);
  assert.deepEqual(coverage.dateRange, { from: "2026-11-01", to: "2026-11-28" });
  assert.deepEqual(coverage.rows, { field: "rows", returned: 100, cap: 100, capped: true });
  assert.equal(coverage.missing[0].state, "needs_reconnect");
  assert.match(coverage.note, /Sources: Google Search Console\. Dates 2026-11-01 to 2026-11-28\./);
  assert.match(coverage.note, /100 rows, the most this answer returns/);
  assert.match(coverage.note, /needs reconnecting/);

  const stated = answerCoverage({
    path: "/v1/bing/queries",
    body: { startDate: "2026-10-01", endDate: "2026-10-20", rows: [] },
    connections: {},
    now: Date.parse("2026-12-01T00:00:00Z")
  });
  assert.deepEqual(stated.dateRange, { from: "2026-10-01", to: "2026-10-20" });
  assert.equal(stated.staleDays, 41);
  assert.match(stated.note, /Bing Webmaster Tools is not connected/);
  assert.match(stated.note, /Newest data is 41 days old/);

  const projects = answerCoverage({
    path: "/v1/projects",
    body: { projects: [{ host: "acme.com", createdAt: "2026-02-04T10:00:00Z" }] },
    now: Date.parse("2026-12-01T00:00:00Z")
  });
  assert.equal(projects.dateRange.to, "2026-02-04");
  assert.equal(projects.staleDays, undefined, "a site's created date is not data age");
  assert.doesNotMatch(projects.note, /Newest data/);
  const created = answerCoverage({
    path: "/v1/search-console/query",
    body: { rows: [{ query: "q", createdAt: "2026-02-04T10:00:00Z" }] },
    now: Date.parse("2026-12-01T00:00:00Z")
  });
  assert.equal(created.staleDays, undefined, "created dates never set staleness");
  const notes = answerCoverage({
    path: "/v1/sites/acme.com/notes",
    body: { notes: [{ id: "n1", date: "2026-03-01", label: "Launch" }] },
    now: Date.parse("2026-12-01T00:00:00Z")
  });
  assert.equal(notes.dateRange.from, "2026-03-01");
  assert.equal(notes.staleDays, undefined, "old notes are not stale data");

  const old = "2026-08-03T10:00:00Z";
  const serp = answerCoverage({
    path: "/v1/audits/abc/serp-results",
    body: { ok: true, serp: { keyword: "saw", checkedAt: "2026-11-30T23:00:00Z", rows: [] } },
    auditedAt: old,
    now: Date.parse("2026-12-01T00:00:00Z")
  });
  assert.equal(serp.dateRange.to, "2026-11-30", "a live lookup is dated by its own check");
  assert.equal(serp.staleDays, undefined, "the old crawl never ages a live lookup");
  const research = answerCoverage({
    path: "/v1/audits/abc/keyword-research",
    body: { ok: true, keywords: [{ keyword: "saw" }] },
    auditedAt: old,
    now: Date.parse("2026-12-01T00:00:00Z")
  });
  assert.equal(research.dateRange, null);
  assert.equal(research.staleDays, undefined);
  const issues = answerCoverage({
    path: "/v1/audits/abc/issues",
    body: { ok: true, issues: [{ id: "x" }] },
    auditedAt: old,
    now: Date.parse("2026-12-01T00:00:00Z")
  });
  assert.equal(issues.dateRange.to, "2026-08-03", "crawl answers keep the crawl date");
  assert.ok(issues.staleDays > 100);
  assert.equal(coverageRule("/v1/audits/abc/tag-rules").stale, false);

  assert.deepEqual(coverageRule("/v1/audits/abc/issues").sources, ["Your audit crawl"]);
  assert.deepEqual(coverageRule("/v1/ai-visibility/sites/x/trend").sources, [
    "AI answer engines checked by SEO Fix Kit"
  ]);
  assert.deepEqual(coverageRule("/v1/usage").sources, ["Your SEO Fix Kit account data"]);
  assert.ok(isDataAnswer("POST", "/v1/search-console/query"));
  assert.ok(!isDataAnswer("POST", "/v1/bing/submit-urls"), "actions get no coverage block");
  assert.ok(!isDataAnswer("DELETE", "/v1/webhooks/x"));
});

test("/v1 answers and MCP tool results carry the coverage block, errors don't", async () => {
  const db = createTestD1();
  const owner = "owner@cover.example";
  const stamp = new Date().toISOString();
  const secret = `sfk_live_${randomBytes(24).toString("hex")}`;
  db.insert("api_tokens", {
    id: "t1",
    owner_email: owner,
    token_hash: createHash("sha256").update(secret).digest("hex"),
    token_prefix: secret.slice(0, 12),
    label: "agent",
    scopes_json: "[]",
    status: "active",
    created_at: stamp,
    updated_at: stamp
  });
  const env = { WAITLIST_DB: db };
  const ctx = { waitUntil() {}, passThroughOnException() {} };
  const call = (path, body) =>
    app.fetch(
      new Request(`https://seofixkit.com${path}`, {
        method: body ? "POST" : "GET",
        headers: {
          authorization: `Bearer ${secret}`,
          accept: "application/json, text/event-stream",
          ...(body ? { "content-type": "application/json" } : {})
        },
        body: body ? JSON.stringify(body) : undefined
      }),
      env,
      ctx
    );
  const usage = await (await call("/v1/usage")).json();
  assert.deepEqual(usage.coverage.sources, ["Your SEO Fix Kit account data"]);
  const missing = await (await call("/v1/audits/nope")).json();
  assert.equal(missing.coverage, undefined);

  const response = await call("/mcp", {
    jsonrpc: "2.0",
    id: 1,
    method: "tools/call",
    params: { name: "get_usage", arguments: {} }
  });
  const text = await response.text();
  const data = text
    .split("\n")
    .filter((line) => line.startsWith("data:"))
    .map((line) => line.slice(5).trim())
    .join("");
  const result = JSON.parse(JSON.parse(data || text).result.content[0].text);
  assert.match(result.coverage.note, /^Sources: Your SEO Fix Kit account data\./);
});

test("Agency MCP read tools and POST read answers carry coverage too", async () => {
  for (const path of [
    "/v1/bing/url-info",
    "/v1/bing/ai-citations",
    "/v1/content-briefs/b1/score",
    "/v1/audits/a1/post-stacks/check",
    "/v1/audits/a1/gbp-edits/preview",
    "/v1/audits/a1/cms-fixes/preview",
    "/v1/agency/leads"
  ])
    assert.ok(isDataAnswer("POST", path), path);
  assert.deepEqual(coverageRule("/v1/bing/ai-citations").needs, []);
  assert.ok(!isDataAnswer("POST", "/v1/audits/a1/cms-fixes/apply"));

  const db = createTestD1();
  const owner = "agency@cover.example";
  const stamp = new Date().toISOString();
  const secret = `sfk_live_${randomBytes(24).toString("hex")}`;
  db.insert("api_tokens", {
    id: "t1",
    owner_email: owner,
    token_hash: createHash("sha256").update(secret).digest("hex"),
    token_prefix: secret.slice(0, 12),
    label: "agent",
    scopes_json: "[]",
    status: "active",
    created_at: stamp,
    updated_at: stamp
  });
  db.insert("offer_entitlements", {
    id: "e1",
    owner_email: owner,
    offer_key: "agency_workspace",
    status: "active",
    created_at: stamp,
    updated_at: stamp
  });
  const env = { WAITLIST_DB: db };
  const ctx = { waitUntil() {}, passThroughOnException() {} };
  const tool = async (name) => {
    const response = await app.fetch(
      new Request("https://seofixkit.com/mcp", {
        method: "POST",
        headers: {
          authorization: `Bearer ${secret}`,
          accept: "application/json, text/event-stream",
          "content-type": "application/json"
        },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: {} } })
      }),
      env,
      ctx
    );
    const text = await response.text();
    const data = text
      .split("\n")
      .filter((line) => line.startsWith("data:"))
      .map((line) => line.slice(5).trim())
      .join("");
    return JSON.parse(data || text).result;
  };
  for (const name of ["list_clients", "list_prospects", "list_proposals"]) {
    const result = await tool(name);
    assert.ok(!result.isError, `${name}: ${result.content[0].text.slice(0, 200)}`);
    assert.ok(JSON.parse(result.content[0].text).coverage?.note, `${name} carries coverage`);
  }
});

test("AI visibility answers date the last check, flag a 40-day-old one and name the real list", async () => {
  const db = createTestD1();
  const owner = "pro@cover.example";
  const now = Date.now();
  const stamp = new Date(now).toISOString();
  const old = (days) => new Date(now - days * 86_400_000).toISOString();
  const site = "7a1d2c3b-4a5e-4f60-8a7b-9c0d1e2f3a4b";
  const secret = `sfk_live_${randomBytes(24).toString("hex")}`;
  db.insert("api_tokens", {
    id: "t1",
    owner_email: owner,
    token_hash: createHash("sha256").update(secret).digest("hex"),
    token_prefix: secret.slice(0, 12),
    label: "agent",
    scopes_json: "[]",
    status: "active",
    created_at: stamp,
    updated_at: stamp
  });
  db.insert("offer_entitlements", {
    id: "e1",
    owner_email: owner,
    offer_key: "proof_monitoring",
    status: "active",
    created_at: stamp,
    updated_at: stamp
  });
  db.insert("ai_visibility_sites", {
    id: site,
    owner_email: owner,
    target_host: "acme.com",
    brand_json: JSON.stringify({ name: "Acme", aliases: [] }),
    competitors_json: "[]",
    prompts_json: JSON.stringify([{ text: "Best saw?" }]),
    next_run_at: "2099-01-01T00:00:00.000Z",
    created_at: old(60),
    updated_at: old(60)
  });
  const summary = JSON.stringify({ mentionRate: 50, citationRate: 20, shareOfVoice: [], sentiment: null });
  for (const [id, days] of [
    ["r1", 47],
    ["r2", 40]
  ])
    db.insert("ai_visibility_runs", {
      id,
      site_id: site,
      owner_email: owner,
      status: "done",
      plan_json: "{}",
      total: 1,
      cursor: 1,
      summary_json: summary,
      started_at: old(days),
      finished_at: old(days)
    });
  db.insert("ai_visibility_samples", {
    run_id: "r2",
    item_index: 0,
    site_id: site,
    provider: "openai",
    model: "gpt-5",
    prompt: "Best saw?",
    answer_excerpt: "Rival saws.",
    citations_json: "[]",
    mentioned: 0,
    cited: 0,
    competitors_json: "[]",
    cited_hosts_json: "[]",
    created_at: old(40),
    analysis_json: JSON.stringify({ via: "app", fanOut: ["best hand saw 2026"] })
  });
  const env = { WAITLIST_DB: db, AI_VISIBILITY_OPENAI_API_KEY: "k" };
  const ctx = { waitUntil() {}, passThroughOnException() {} };
  const call = (path, body) =>
    app.fetch(
      new Request(`https://seofixkit.com${path}`, {
        method: body ? "POST" : "GET",
        headers: {
          authorization: `Bearer ${secret}`,
          accept: "application/json, text/event-stream",
          ...(body ? { "content-type": "application/json" } : {})
        },
        body: body ? JSON.stringify(body) : undefined
      }),
      env,
      ctx
    );
  const trend = (await (await call(`/v1/ai-visibility/sites/${site}/trend`)).json()).coverage;
  assert.equal(trend.rows.field, "trend");
  assert.equal(trend.dateRange.to, old(40).slice(0, 10));
  assert.ok(trend.staleDays >= 39 && trend.staleDays <= 40, `staleDays ${trend.staleDays}`);
  assert.match(trend.note, /Newest data is (39|40) days old/);
  const sentiment = (await (await call(`/v1/ai-visibility/sites/${site}/sentiment`)).json()).coverage;
  assert.equal(sentiment.rows, null, "sentiment has no answer list");
  assert.equal(sentiment.dateRange.to, old(40).slice(0, 10));
  const detail = await (await call(`/v1/ai-visibility/sites/${site}`)).json();
  assert.deepEqual(
    detail.site.latest.summary.chatgptVerdicts.rows.map((row) => [row.prompt, row.verdict, row.searches]),
    [["Best saw?", "not_found", ["best hand saw 2026"]]]
  );
  assert.ok(detail.coverage, "the detail read keeps its coverage block");
  const sites = (await (await call("/v1/ai-visibility/sites")).json()).coverage;
  assert.equal(sites.rows.field, "sites");
  assert.equal(sites.rows.returned, 1);
  assert.ok(sites.staleDays >= 39);

  const response = await call("/mcp", {
    jsonrpc: "2.0",
    id: 1,
    method: "tools/call",
    params: { name: "get_ai_visibility_trend", arguments: { site_id: site } }
  });
  const text = await response.text();
  const data = text
    .split("\n")
    .filter((line) => line.startsWith("data:"))
    .map((line) => line.slice(5).trim())
    .join("");
  const viaMcp = JSON.parse(JSON.parse(data || text).result.content[0].text).coverage;
  assert.ok(viaMcp.staleDays >= 39, "MCP flags the old check too");

  const topics = await (await call(`/v1/ai-visibility/sites/${site}/topics`)).json();
  assert.equal(topics.checkedAt, old(40));
  assert.ok(
    topics.coverage.staleDays >= 39 && topics.coverage.staleDays <= 40,
    `staleDays ${topics.coverage.staleDays}`
  );
  assert.match(topics.coverage.note, /Newest data is (39|40) days old/);
  const topicsResponse = await call("/mcp", {
    jsonrpc: "2.0",
    id: 2,
    method: "tools/call",
    params: { name: "get_ai_visibility_topics", arguments: { site_id: site } }
  });
  const topicsText = await topicsResponse.text();
  const topicsData = topicsText
    .split("\n")
    .filter((line) => line.startsWith("data:"))
    .map((line) => line.slice(5).trim())
    .join("");
  const topicsMcp = JSON.parse(JSON.parse(topicsData || topicsText).result.content[0].text).coverage;
  assert.ok(topicsMcp.staleDays >= 39, "MCP topics flag the old check too");
});

test("audit answers carry the crawl date and flag a 120-day-old crawl over /v1 and MCP", async () => {
  const db = createTestD1();
  const owner = "audit@cover.example";
  const now = Date.now();
  const stamp = new Date(now).toISOString();
  const crawled = new Date(now - 120 * 86_400_000).toISOString();
  const job = "3b6f2a1c-8d4e-4f5a-9b7c-1d2e3f4a5b6c";
  const reportId = "9c8b7a6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d";
  const secret = `sfk_live_${randomBytes(24).toString("hex")}`;
  db.insert("api_tokens", {
    id: "t1",
    owner_email: owner,
    token_hash: createHash("sha256").update(secret).digest("hex"),
    token_prefix: secret.slice(0, 12),
    label: "agent",
    scopes_json: "[]",
    status: "active",
    created_at: stamp,
    updated_at: stamp
  });
  db.insert("offer_entitlements", {
    id: "e1",
    owner_email: owner,
    offer_key: "proof_monitoring",
    status: "active",
    created_at: stamp,
    updated_at: stamp
  });
  db.insert("audit_jobs", {
    id: job,
    owner_email: owner,
    target_url: "https://shop.example.com/",
    target_host: "shop.example.com",
    status: "completed",
    report_id: reportId,
    created_at: crawled,
    updated_at: crawled,
    started_at: crawled,
    completed_at: crawled
  });
  const report = {
    id: reportId,
    url: "https://shop.example.com/",
    targetHost: "shop.example.com",
    score: 70,
    summary: { critical: 1, warnings: 0, notices: 0, pagesScanned: 1 },
    findings: [
      {
        id: "missing-title-home",
        severity: "critical",
        title: "Missing title on home",
        pageUrl: "https://shop.example.com/",
        evidence: "No title.",
        fix: "Add a title.",
        confidence: "verified",
        source: "rendered"
      }
    ],
    repairPlan: []
  };
  db.insert("audit_reports", {
    id: reportId,
    url: report.url,
    origin: "https://shop.example.com",
    score: 70,
    summary_json: JSON.stringify(report.summary),
    report_json: JSON.stringify(report),
    created_at: crawled,
    updated_at: crawled,
    owner_email: owner,
    owner_session_hash: "seeded",
    target_host: "shop.example.com",
    expires_at: null
  });
  const env = { WAITLIST_DB: db };
  const ctx = { waitUntil() {}, passThroughOnException() {} };
  const call = (path, body) =>
    app.fetch(
      new Request(`https://seofixkit.com${path}`, {
        method: body ? "POST" : "GET",
        headers: {
          authorization: `Bearer ${secret}`,
          accept: "application/json, text/event-stream",
          "content-type": "application/json"
        },
        body: body ? JSON.stringify(body) : undefined
      }),
      env,
      ctx
    );
  const day = crawled.slice(0, 10);
  for (const path of [
    "/v1/audits",
    `/v1/audits/${job}`,
    `/v1/audits/${job}/issues`,
    `/v1/audits/${job}/report`,
    `/v1/audits/${job}/compare`
  ]) {
    const response = await call(path);
    assert.equal(response.status, 200, path);
    const { coverage } = await response.json();
    assert.equal(coverage.dateRange?.to, day, `${path} dates the crawl`);
    assert.ok(coverage.staleDays >= 119 && coverage.staleDays <= 120, `${path} staleDays ${coverage.staleDays}`);
    assert.match(coverage.note, /Newest data is (119|120) days old/);
  }

  for (const path of [`/v1/audits/${job}/rank-keywords`, `/v1/audits/${job}/link-opportunities`]) {
    const response = await call(path);
    assert.equal(response.status, 200, path);
    const { coverage } = await response.json();
    assert.equal(coverage.staleDays, undefined, `${path} is not dated by the old crawl`);
  }

  for (const keyword of ["pipes", "drains"])
    db.insert("serp_snapshots", {
      owner_email: owner,
      site_domain: "example.com",
      keyword,
      market: "US",
      checked_at: stamp,
      position: 3,
      url: "https://shop.example.com/",
      results_json: JSON.stringify([[1, "https://rival.com/"]])
    });
  const found = await call(`/v1/audits/${job}/competitors`, { source: "stored" });
  assert.equal(found.status, 200);
  const competitors = await found.json();
  assert.equal(competitors.competitors.checkedAt, stamp);
  assert.deepEqual(competitors.coverage.sources, [
    "Stored search result checks",
    "Keyword data providers (pay-per-call)"
  ]);
  assert.equal(competitors.coverage.dateRange.to, stamp.slice(0, 10), "dated by today's checks, not the crawl");
  assert.equal(competitors.coverage.staleDays, undefined);

  const response = await call("/mcp", {
    jsonrpc: "2.0",
    id: 1,
    method: "tools/call",
    params: { name: "get_audit_issues", arguments: { audit_id: job } }
  });
  const text = await response.text();
  const data = text
    .split("\n")
    .filter((line) => line.startsWith("data:"))
    .map((line) => line.slice(5).trim())
    .join("");
  const viaMcp = JSON.parse(JSON.parse(data || text).result.content[0].text);
  assert.equal(viaMcp.auditedAt, crawled);
  assert.ok(viaMcp.coverage.staleDays >= 119, "MCP flags the old crawl too");
});
