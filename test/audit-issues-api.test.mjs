import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import test from "node:test";
import { app } from "../worker/index.js";
import { createTestD1 } from "./support/d1.mjs";

const ORIGIN = "https://seofixkit.com";
const OWNER = "owner@issues.example";
const ctx = { waitUntil() {}, passThroughOnException() {} };

function finding(id, severity, title, pageUrl, extra = {}) {
  return {
    id,
    severity,
    title,
    pageUrl,
    pageLabel: new URL(pageUrl).pathname,
    evidence: `Evidence for ${id}.`,
    fix: `Fix for ${id}.`,
    acceptance: `Done when ${id} is gone.`,
    confidence: "verified",
    source: "rendered",
    ...extra
  };
}

function world({ paid = true } = {}) {
  const db = createTestD1();
  const stamp = new Date().toISOString();
  const secret = `sfk_live_${randomBytes(24).toString("hex")}`;
  db.insert("api_tokens", {
    id: "t1",
    owner_email: OWNER,
    token_hash: createHash("sha256").update(secret).digest("hex"),
    token_prefix: secret.slice(0, 12),
    label: "agent",
    scopes_json: "[]",
    status: "active",
    created_at: stamp,
    updated_at: stamp
  });
  if (paid)
    db.insert("offer_entitlements", {
      id: "e1",
      owner_email: OWNER,
      offer_key: "proof_monitoring",
      status: "active",
      created_at: stamp,
      updated_at: stamp
    });
  const url = "https://shop.example.com/";
  const report = {
    id: "shop-example-com-issues",
    url,
    origin: "https://shop.example.com",
    score: 61,
    createdAt: stamp,
    summary: { pagesScanned: 2, maxPages: 2, critical: 2, warnings: 1, notices: 1, totalFindings: 5 },
    pages: [{ url, static: { framework: { id: "nuxt", name: "Nuxt", family: "vue", evidence: "__NUXT__" } } }],
    findings: [
      finding("notice-1", "notice", "Images missing alt text", `${url}about`),
      finding("desc-home", "warning", "Missing meta description", url, {
        snippet: '<meta name="description" content="Hand-made oak furniture for small homes, built to order.">'
      }),
      finding("title-home", "critical", "Missing title", url, { snippet: "<title>Oak furniture | Shop</title>" }),
      finding("canonical-about", "critical", "Missing canonical", `${url}about`),
      finding("good-1", "good", "HTTPS is on", url)
    ],
    repairPlan: [],
    repairBrief: "",
    retention: { expiresAt: new Date(Date.now() + 30 * 86_400_000).toISOString(), days: 30 }
  };
  db.insert("audit_reports", {
    id: report.id,
    url,
    origin: report.origin,
    score: report.score,
    summary_json: JSON.stringify(report.summary),
    report_json: JSON.stringify(report),
    created_at: stamp,
    updated_at: stamp,
    owner_email: OWNER,
    owner_session_hash: "seeded",
    target_host: "shop.example.com",
    expires_at: report.retention.expiresAt
  });
  const env = { WAITLIST_DB: db, SEOFIXKIT_TEASER_REPORTS: "true" };
  const get = (path) =>
    app.fetch(new Request(`${ORIGIN}${path}`, { headers: { authorization: `Bearer ${secret}` } }), env, ctx);
  const tool = async (name, args) => {
    const response = await app.fetch(
      new Request(`${ORIGIN}/mcp`, {
        method: "POST",
        headers: {
          authorization: `Bearer ${secret}`,
          accept: "application/json, text/event-stream",
          "content-type": "application/json"
        },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } })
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
    const result = JSON.parse(data || text).result;
    return { isError: result.isError, body: JSON.parse(result.content[0].text) };
  };
  return { get, tool, path: `/v1/audits/${report.id}/issues` };
}

test("issues come critical first with the code to apply, where to apply it and a check command", async () => {
  const { get, path } = world();
  const body = await (await get(path)).json();
  assert.equal(body.teaser, undefined);
  assert.equal(body.framework, "Nuxt");
  assert.deepEqual(
    body.issues.map((issue) => issue.severity),
    ["critical", "critical", "warning", "notice"]
  );
  assert.equal(body.total, 4);
  assert.equal(body.next_offset, null);
  const title = body.issues.find((issue) => issue.id === "title-home");
  assert.equal(title.snippet, "<title>Oak furniture | Shop</title>");
  assert.match(title.fix_location, /useSeoMeta|useHead/);
  assert.match(title.verify_command, /^curl -sL 'https:\/\/shop\.example\.com\/' \| grep -ioE /);
  assert.match(title.verify_command, /title/);
  const canonical = body.issues.find((issue) => issue.id === "canonical-about");
  assert.equal(canonical.snippet, "");
  assert.match(canonical.verify_command, /shop\.example\.com\/about/);
});

test("issues filter by severity and page, and page through with next_offset", async () => {
  const { get, path } = world();
  const critical = await (await get(`${path}?severity=critical`)).json();
  assert.deepEqual(critical.issues.map((issue) => issue.id).sort(), ["canonical-about", "title-home"]);
  assert.equal(critical.total, 2);
  const mixed = await (await get(`${path}?severity=warning,notice`)).json();
  assert.deepEqual(
    mixed.issues.map((issue) => issue.id),
    ["desc-home", "notice-1"]
  );
  const about = await (await get(`${path}?page_url=${encodeURIComponent("https://shop.example.com/about/")}`)).json();
  assert.deepEqual(about.issues.map((issue) => issue.id).sort(), ["canonical-about", "notice-1"]);

  const seen = [];
  let offset = 0;
  for (let pages = 0; offset !== null && pages < 5; pages += 1) {
    const page = await (await get(`${path}?limit=3&offset=${offset}`)).json();
    assert.ok(page.issues.length <= 3);
    assert.equal(page.total, 4);
    assert.equal(page.offset, offset);
    seen.push(...page.issues.map((issue) => issue.id));
    offset = page.next_offset;
  }
  assert.equal(offset, null);
  assert.equal(new Set(seen).size, 4, "every issue once, none twice");
});

test("bad issue filters are refused with a clear error", async () => {
  const { get, path } = world();
  for (const query of ["severity=urgent", "limit=0", "limit=ten", "offset=-1"]) {
    const response = await get(`${path}?${query}`);
    assert.equal(response.status, 400, query);
    const body = await response.json();
    assert.equal(body.code, "invalid_request", query);
    assert.ok(body.error, query);
  }
});

test("the get_audit_issues tool pages 25 at a time and passes filters through", async () => {
  const { tool } = world();
  const result = await tool("get_audit_issues", {
    audit_id: "shop-example-com-issues",
    severity: ["critical"],
    limit: 1
  });
  assert.equal(result.isError, false);
  assert.equal(result.body.issues.length, 1);
  assert.equal(result.body.total, 2);
  assert.equal(result.body.next_offset, 1);
  assert.ok(result.body.issues[0].verify_command);
  const all = await tool("get_audit_issues", { audit_id: "shop-example-com-issues" });
  assert.equal(all.body.issues.length, 4);
});

test("tool errors carry status, a stable code and whether a retry can help", async () => {
  const { tool } = world();
  const missing = await tool("get_audit_issues", { audit_id: "no-such-audit" });
  assert.equal(missing.isError, true);
  assert.equal(missing.body.status, 404);
  assert.equal(typeof missing.body.code, "string");
  assert.ok(missing.body.code.length > 0);
  assert.equal(missing.body.retryable, false);
  assert.ok(missing.body.error);
});

test("without a paid plan the issues answer is still the locked teaser", async () => {
  const { get, path } = world({ paid: false });
  const body = await (await get(`${path}?severity=critical`)).json();
  assert.equal(body.teaser, true);
  assert.equal(body.issues[0]?.snippet, undefined);
});
