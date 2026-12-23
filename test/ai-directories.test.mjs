import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import test from "node:test";
import { AGENT_SKILLS } from "../shared/agent-skills.js";
import { PROMPT_LIBRARY } from "../shared/mcp-prompts.js";
import { app } from "../worker/index.js";
import { createTestD1 } from "./support/d1.mjs";

const ORIGIN = "https://seofixkit.com";
const ADMIN = "admin-token-for-tests";
const sha256 = (value) => createHash("sha256").update(String(value)).digest("hex");
const ctx = { waitUntil() {}, passThroughOnException() {} };

function world(extraEnv = {}) {
  const db = createTestD1();
  const env = { WAITLIST_DB: db, ADMIN_EXPORT_TOKEN: ADMIN, ...extraEnv };
  const call = (path, { method = "GET", body, headers = {} } = {}) => {
    const init = { method, headers: { "cf-connecting-ip": "203.0.113.9", ...headers } };
    if (body !== undefined) {
      init.headers["content-type"] = "application/json";
      init.body = JSON.stringify(body);
    }
    return app.fetch(new Request(`${ORIGIN}${path}`, init), env, ctx);
  };
  return { db, env, call };
}

function apiKey(db, ownerEmail) {
  const secret = `sfk_live_${randomBytes(24).toString("hex")}`;
  const now = new Date().toISOString();
  db.insert("api_tokens", {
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

async function mcp(call, bearer, method, params = {}) {
  const response = await call("/mcp", {
    method: "POST",
    headers: { authorization: `Bearer ${bearer}`, accept: "application/json, text/event-stream" },
    body: { jsonrpc: "2.0", id: 1, method, params }
  });
  const text = await response.text();
  const data = text
    .split("\n")
    .filter((line) => line.startsWith("data:"))
    .map((line) => line.slice(5).trim())
    .join("");
  return JSON.parse(data || text);
}

test("Claude and ChatGPT callbacks register through dynamic client registration", async () => {
  const { call } = world();
  for (const uri of [
    "https://claude.ai/api/mcp/auth_callback",
    "https://claude.com/api/mcp/auth_callback",
    "https://chatgpt.com/connector_platform_oauth_redirect",
    "https://chatgpt.com/connector/oauth/abc123"
  ]) {
    const response = await call("/oauth/register", {
      method: "POST",
      body: { client_name: "Directory client", redirect_uris: [uri] }
    });
    assert.equal(response.status, 201, uri);
    assert.equal(response.headers.get("access-control-allow-origin"), "*");
    assert.deepEqual((await response.json()).redirect_uris, [uri]);
  }
});

test("OAuth metadata names one authorization server, issuer identification and the policies", async () => {
  const { call } = world();
  const resource = await (await call("/.well-known/oauth-protected-resource")).json();
  assert.equal(resource.resource, `${ORIGIN}/mcp`);
  assert.deepEqual(resource.authorization_servers, [ORIGIN]);
  assert.equal(resource.resource_policy_uri, `${ORIGIN}/privacy`);
  assert.equal(resource.resource_tos_uri, `${ORIGIN}/terms`);
  const server = await (await call("/.well-known/oauth-authorization-server")).json();
  assert.equal(server.issuer, ORIGIN);
  assert.equal(server.authorization_response_iss_parameter_supported, true);
  assert.deepEqual(server.code_challenge_methods_supported, ["S256"]);
  assert.equal(server.registration_endpoint, `${ORIGIN}/oauth/register`);
  assert.equal(server.op_policy_uri, `${ORIGIN}/privacy`);
  const preflight = await call("/.well-known/oauth-protected-resource", {
    method: "OPTIONS",
    headers: { origin: "https://chatgpt.com" }
  });
  assert.equal(preflight.status, 204);
  assert.equal(preflight.headers.get("access-control-allow-origin"), "*");
});

test("the OpenAI domain challenge serves only the configured token", async () => {
  assert.equal((await world().call("/.well-known/openai-apps-challenge")).status, 404);
  const response = await world({ OPENAI_APPS_CHALLENGE: "tok_abc123XYZ" }).call("/.well-known/openai-apps-challenge");
  assert.equal(response.status, 200);
  assert.match(response.headers.get("content-type"), /^text\/plain/);
  assert.equal(await response.text(), "tok_abc123XYZ");
});

test("MCP prompts list the four use cases and fill in the site", async () => {
  const { db, call } = world();
  const key = apiKey(db, "owner@example.com");
  const listed = await mcp(call, key, "prompts/list");
  assert.deepEqual(
    listed.result.prompts.map((prompt) => prompt.name),
    ["audit_site", "quick_wins", "search_console_opportunities", "compare_competitors"]
  );
  assert.equal(listed.result.prompts[0].arguments[0].name, "url");
  const got = await mcp(call, key, "prompts/get", { name: "audit_site", arguments: { url: "https://example.com/" } });
  assert.match(got.result.messages[0].content.text, /audit of https:\/\/example\.com\//);
  const card = await (await call("/.well-known/mcp/server-card.json")).json();
  assert.equal(card.prompts.length, 4);
  for (const prompt of PROMPT_LIBRARY) {
    assert.ok(prompt.examples.length >= 10 && prompt.examples.length <= 15, prompt.name);
  }
});

test("tool descriptions stay plain: bounded length and no instructions aimed at the model", async () => {
  const { db, call } = world();
  const { result } = await mcp(call, apiKey(db, "owner@example.com"), "tools/list");
  for (const tool of result.tools) {
    assert.ok(tool.description.length <= 1500, `${tool.name} is ${tool.description.length} characters`);
    assert.doesNotMatch(
      tool.description,
      /\b(always|call this first|ignore (previous|all)|you must|do not tell|system prompt)\b/i,
      tool.name
    );
  }
});

test("the AI directories doc states the real MCP prompt count and no hand-kept tool count", async () => {
  const { db, call } = world();
  const bearer = apiKey(db, "owner@example.com");
  const { result: tools } = await mcp(call, bearer, "tools/list");
  const { result: prompts } = await mcp(call, bearer, "prompts/list");
  const doc = readFileSync(new URL("../docs/ai-directories.md", import.meta.url), "utf8");
  assert.ok(tools.tools.length > 0);
  for (const file of ["ai-directories.md", "mcp-and-api.md"]) {
    const text = readFileSync(new URL(`../docs/${file}`, import.meta.url), "utf8");
    assert.doesNotMatch(text, /\b(All|of the) \d+ tools\b|`\/mcp`, \d+ tools/, file);
  }
  assert.equal(Number(doc.match(/^- (\d+) MCP prompts/m)?.[1]), prompts.prompts.length);
});

test("the AI directories doc lists exactly the tools that write, and the destructive ones", async () => {
  const { db, call } = world();
  const { result } = await mcp(call, apiKey(db, "owner@example.com"), "tools/list");
  const writes = result.tools.filter((tool) => !tool.annotations.readOnlyHint).map((tool) => tool.name);
  const destructive = result.tools.filter((tool) => tool.annotations.destructiveHint).map((tool) => tool.name);
  const doc = readFileSync(new URL("../docs/ai-directories.md", import.meta.url), "utf8");
  const names = (text) => [...text.matchAll(/`([a-z][a-z0-9_]*)`/g)].map((match) => match[1]);
  const sorted = (list) => [...list].sort();

  const listing = doc.slice(doc.indexOf("- Long description:"), doc.indexOf("\n- Category:"));
  assert.doesNotMatch(listing, /read-only by default|the only tools that change/i);
  const marked = listing.match(/The (\d+)\s+marked destructive[^:]*:([\s\S]*?)\. Free/);
  assert.ok(marked, "the long description names the destructive tools");
  assert.equal(Number(marked[1]), destructive.length);
  assert.deepEqual(sorted(names(marked[2])), sorted(destructive), "long description");

  const block = doc.slice(doc.indexOf("- Writes:"), doc.indexOf("\n- Subprocessors:"));
  assert.match(block, /^- Writes: these tools are not read-only/);
  const listed = names(block);
  assert.equal(new Set(listed).size, listed.length, "each write tool is listed once");
  assert.deepEqual(sorted(listed), sorted(writes), "Data handling: Writes");
  const group = block.slice(
    block.indexOf("\n  - Destructive"),
    block.indexOf("\n  - ", block.indexOf("\n  - Destructive") + 1)
  );
  assert.deepEqual(sorted(names(group)), sorted(destructive), "Data handling: destructive group");
});

test("the prompt library page is public and in the sitemap", async () => {
  const { call } = world();
  const page = await call("/ai-prompts");
  assert.equal(page.status, 200);
  const html = await page.text();
  assert.match(html, /Find quick wins/);
  assert.match(html, /search_console_opportunities/);
  assert.match(await (await call("/sitemap.xml")).text(), /\/ai-prompts</);
});

test("reviewer access gives a paid test login with a verified demo site, and can be revoked", async () => {
  const { db, call } = world();
  const denied = await call("/admin/reviewer-access", { method: "POST", body: { email: "review@anthropic.example" } });
  assert.equal(denied.status, 401);
  const auth = { authorization: `Bearer ${ADMIN}` };
  const granted = await call("/admin/reviewer-access", {
    method: "POST",
    headers: auth,
    body: { email: "Review@Anthropic.example" }
  });
  assert.equal(granted.status, 200);
  const { reviewer } = await granted.json();
  assert.equal(reviewer.email, "review@anthropic.example");
  assert.equal(reviewer.demoHost, "seofixkit.com");
  assert.match(reviewer.signInUrl, /\/beta\?email=review%40anthropic\.example&invite=[a-f0-9]{24}/);

  const login = await call("/api/beta/login", {
    method: "POST",
    body: { email: reviewer.email, inviteCode: reviewer.inviteCode }
  });
  assert.equal(login.status, 200);
  const cookie = login.headers.get("set-cookie").split(";")[0];
  assert.ok(cookie);
  assert.deepEqual(
    db
      .rows(
        "SELECT offer_key, status, source FROM offer_entitlements WHERE owner_email = ? ORDER BY offer_key",
        reviewer.email
      )
      .map((row) => [row.offer_key, row.status, row.source]),
    [
      ["agency_workspace", "active", "directory-reviewer"],
      ["proof_monitoring", "active", "directory-reviewer"]
    ]
  );
  assert.equal(
    db.rows("SELECT status FROM site_claims WHERE owner_email = ? AND host = 'seofixkit.com'", reviewer.email)[0]
      .status,
    "verified"
  );
  await call("/admin/reviewer-access", { method: "POST", headers: auth, body: { email: reviewer.email } });
  assert.equal(db.rows("SELECT * FROM site_claims WHERE owner_email = ?", reviewer.email).length, 1);

  const revoked = await call("/admin/reviewer-access", {
    method: "DELETE",
    headers: auth,
    body: { email: reviewer.email }
  });
  assert.equal((await revoked.json()).revokedPlans, 2);
  assert.equal(
    db.rows(
      "SELECT COUNT(*) AS n FROM offer_entitlements WHERE owner_email = ? AND revoked_at IS NULL",
      reviewer.email
    )[0].n,
    0
  );
  const again = await call("/api/beta/login", {
    method: "POST",
    body: { email: reviewer.email, inviteCode: reviewer.inviteCode }
  });
  assert.equal(again.status, 401);
});

test("the agent skills page lists every skill we ship, with install steps, and is linked from the prompt library", async () => {
  const shipped = readdirSync(new URL("../plugins/seofixkit/skills/", import.meta.url)).sort();
  assert.deepEqual(AGENT_SKILLS.map((skill) => skill.name).sort(), shipped);
  const { call } = world();
  const page = await call("/agent-skills");
  assert.equal(page.status, 200);
  const html = await page.text();
  assert.match(html, /npx skills add seofixkit\.com/);
  assert.match(html, /\/plugin install seofixkit@seofixkit/);
  for (const name of shipped) assert.match(html, new RegExp(`agent-skills/${name}/SKILL\\.md`));
  assert.match(await (await call("/sitemap.xml")).text(), /\/agent-skills</);
  assert.match(await (await call("/ai-prompts")).text(), /href="[^"]*\/agent-skills"/);
  assert.match(await (await call("/llms.txt")).text(), /\/agent-skills\)/);
});
