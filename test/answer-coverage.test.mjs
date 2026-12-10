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
