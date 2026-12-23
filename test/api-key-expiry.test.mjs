import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import { test } from "node:test";
import { app } from "../worker/index.js";
import { sha256Hex } from "../worker/lib/security.js";
import { sendLifecycleEmails } from "../worker/lib/lifecycle-emails.js";
import { createTestD1 } from "./support/d1.mjs";

const ctx = { waitUntil() {}, passThroughOnException() {} };
const OWNER = "keys@acme.dev";
const days = (n) => new Date(Date.now() + n * 86_400_000).toISOString();

function seedKey(db, expiresAt, label = "agent") {
  const secret = `sfk_live_${randomBytes(24).toString("hex")}`;
  const at = new Date().toISOString();
  db.insert("api_tokens", {
    id: crypto.randomUUID(),
    owner_email: OWNER,
    token_hash: createHash("sha256").update(secret).digest("hex"),
    token_prefix: secret.slice(0, 12),
    label,
    scopes_json: "[]",
    status: "active",
    expires_at: expiresAt,
    created_at: at,
    updated_at: at
  });
  return secret;
}

const fetchWith = (env, path, init = {}) => app.fetch(new Request(`https://seofixkit.com${path}`, init), env, ctx);

test("an expired key gets a 401 with API_KEY_EXPIRED, a live one shows its expiry in /v1/usage", async () => {
  const db = createTestD1();
  const env = { WAITLIST_DB: db };
  const old = seedKey(db, days(-1));
  const denied = await fetchWith(env, "/v1/usage", { headers: { authorization: `Bearer ${old}` } });
  assert.equal(denied.status, 401);
  const body = await denied.json();
  assert.equal(body.code, "API_KEY_EXPIRED");
  assert.match(body.error, /expired on \d{4}-\d{2}-\d{2}/);

  const soon = days(30);
  const live = seedKey(db, soon);
  const usage = await fetchWith(env, "/v1/usage", { headers: { authorization: `Bearer ${live}` } });
  assert.equal(usage.status, 200);
  assert.equal((await usage.json()).key.expires_at, soon);
});

test("keys are created with a chosen expiry, and expired keys don't count toward the five-key limit", async () => {
  const db = createTestD1();
  const env = { WAITLIST_DB: db };
  const token = `session-${randomBytes(16).toString("hex")}`;
  const now = new Date().toISOString();
  db.insert("beta_sessions", {
    token_hash: await sha256Hex(token),
    owner_email: OWNER,
    access_mode: "self-serve",
    created_at: now,
    last_seen_at: now,
    expires_at: days(1)
  });
  for (let index = 0; index < 5; index += 1) seedKey(db, days(-2), `old ${index}`);
  const create = (body) =>
    fetchWith(env, "/api/developer/tokens", {
      method: "POST",
      headers: { "content-type": "application/json", "x-beta-session": token },
      body: JSON.stringify(body)
    });
  const made = await create({ label: "CI", expires_in_days: 90 });
  assert.equal(made.status, 200);
  const created = (await made.json()).token;
  const ms = Date.parse(created.expiresAt) - Date.now();
  assert.ok(ms > 89 * 86_400_000 && ms <= 90 * 86_400_000);
  assert.equal((await create({ label: "odd", expires_in_days: 7 })).status, 400, "only 30, 90 or 365 days");
  const forever = await create({ label: "never" });
  assert.equal((await forever.json()).token.expiresAt, "");
});

test("the owner gets one email a week before a key expires", async () => {
  const db = createTestD1();
  seedKey(db, days(5), "Zapier");
  seedKey(db, days(20), "later");
  const sent = [];
  const env = {
    WAITLIST_DB: db,
    SEOFIXKIT_EMAIL_FROM: "hello@seofixkit.com",
    EMAIL: { send: async (message) => sent.push(message) }
  };
  await sendLifecycleEmails(env);
  await sendLifecycleEmails(env);
  const expiring = sent.filter((m) => m.headers?.["X-SEOFIXKIT-Tag"] === "api-key-expiring");
  assert.equal(expiring.length, 1);
  assert.match(expiring[0].subject, /“Zapier” expires on/);
});

test("a read-only key reads and looks things up but is refused every write over REST and MCP", async () => {
  const db = createTestD1();
  const env = { WAITLIST_DB: db };
  const token = `session-${randomBytes(16).toString("hex")}`;
  const now = new Date().toISOString();
  db.insert("beta_sessions", {
    token_hash: await sha256Hex(token),
    owner_email: OWNER,
    access_mode: "self-serve",
    created_at: now,
    last_seen_at: now,
    expires_at: days(1)
  });
  const made = await fetchWith(env, "/api/developer/tokens", {
    method: "POST",
    headers: { "content-type": "application/json", "x-beta-session": token },
    body: JSON.stringify({ expires_in_days: 90, access: "read_only" })
  });
  assert.equal(made.status, 200);
  const created = await made.json();
  assert.equal(created.token.readOnly, true);
  assert.ok(!created.token.scopes.some((scope) => scope.endsWith(":write")));
  const auth = { authorization: `Bearer ${created.tokenSecret}`, "content-type": "application/json" };
  const send = (path, method = "POST", body = {}) =>
    fetchWith(env, path, { method, headers: auth, body: method === "GET" ? undefined : JSON.stringify(body) });

  assert.equal((await send("/v1/usage", "GET")).status, 200);
  for (const [path, method] of [
    ["/v1/audits/r1/cms-fixes/apply", "POST"],
    ["/v1/audits/r1/cms-fixes/app1/rollback", "POST"],
    ["/v1/audits", "POST"],
    ["/v1/projects", "POST"],
    ["/v1/projects/p1", "DELETE"],
    ["/v1/sites/example.com/settings", "PATCH"],
    ["/v1/audits/r1/gbp-edits/apply", "POST"]
  ]) {
    const refused = await send(path, method);
    assert.equal(refused.status, 403, `${method} ${path}`);
    assert.equal((await refused.json()).code, "READ_ONLY_KEY");
  }
  for (const path of ["/v1/audits/r1/cms-fixes/preview", "/v1/audits/r1/keyword-research", "/v1/page-check"]) {
    assert.notEqual((await send(path)).status, 403, `${path} is a lookup, so a read-only key reaches the route`);
  }

  const response = await fetchWith(env, "/mcp", {
    method: "POST",
    headers: { ...auth, accept: "application/json, text/event-stream" },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: 1,
      method: "tools/call",
      params: {
        name: "apply_cms_fixes",
        arguments: {
          audit_id: "r1",
          connection_id: "c1",
          ops: [{ pageUrl: "https://example.com/", key: "title", value: "New" }],
          confirm: true
        }
      }
    })
  });
  const text = await response.text();
  const data = text
    .split("\n")
    .filter((line) => line.startsWith("data:"))
    .map((line) => line.slice(5).trim())
    .join("");
  const reply = JSON.parse(data || text);
  const refusal = reply.error?.message || reply.result?.content?.[0]?.text || "";
  assert.ok(reply.error || reply.result?.isError, "a read-only key can't call apply_cms_fixes");
  assert.match(refusal, /apply_cms_fixes|READ_ONLY_KEY/);
});

test("a read-only key's MCP server lists only tools the key may call, says so, and usage names the access", async () => {
  const { readFileSync } = await import("node:fs");
  const { READ_ONLY_KEY_TOOLS, READ_ONLY_KEY_VARIANTS, readOnlyKeyAllows } =
    await import("../shared/read-only-keys.js");
  const { OPENAPI } = await import("../shared/openapi.js");
  const db = createTestD1();
  const env = { WAITLIST_DB: db };
  const secret = `sfk_live_${randomBytes(24).toString("hex")}`;
  const at = new Date().toISOString();
  db.insert("api_tokens", {
    id: crypto.randomUUID(),
    owner_email: OWNER,
    token_hash: createHash("sha256").update(secret).digest("hex"),
    token_prefix: secret.slice(0, 12),
    label: "loop",
    scopes_json: JSON.stringify(["audits:read", "cms:read", "projects:read", "read_only"]),
    status: "active",
    created_at: at,
    updated_at: at
  });
  const headers = {
    authorization: `Bearer ${secret}`,
    "content-type": "application/json",
    accept: "application/json, text/event-stream"
  };
  const rpc = async (method, params = {}) => {
    const text = await (
      await fetchWith(env, "/mcp", {
        method: "POST",
        headers,
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 1,
          method,
          params:
            method === "initialize"
              ? { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "t", version: "1" } }
              : params
        })
      })
    ).text();
    const data = text
      .split("\n")
      .filter((line) => line.startsWith("data:"))
      .map((line) => line.slice(5).trim())
      .join("");
    const reply = JSON.parse(data || text);
    return reply.result || { error: reply.error };
  };
  const { tools } = await rpc("tools/list");
  const names = tools.map((tool) => tool.name);
  for (const name of ["apply_cms_fixes", "rollback_cms_fix", "remove_site", "start_audit", "post_review_reply"])
    assert.ok(!names.includes(name), `${name} is hidden`);
  for (const name of ["get_cms_fix_preview", "keyword_research", "get_usage", "gsc_query"])
    assert.ok(names.includes(name), `${name} stays`);
  for (const tool of tools)
    assert.ok(tool.annotations?.readOnlyHint !== false || READ_ONLY_KEY_TOOLS.has(tool.name), tool.name);
  for (const [name, variant] of Object.entries(READ_ONLY_KEY_VARIANTS)) {
    const tool = tools.find((listed) => listed.name === name);
    assert.ok(tool, `${name} stays listed for its reads`);
    for (const key of variant.drop) assert.ok(!(key in tool.inputSchema.properties), `${name} drops ${key}`);
    const base = name === "do_not_contact" ? { action: "list" } : { audit_id: "a1" };
    const read = await rpc("tools/call", { name, arguments: base });
    assert.doesNotMatch(JSON.stringify(read), /Input validation error|READ_ONLY_KEY/, `${name} still reads`);
    for (const key of variant.drop) {
      const refused = await rpc("tools/call", { name, arguments: { ...base, [key]: ["x"] } });
      assert.ok(refused.error || refused.isError, `${name} refuses ${key}`);
      assert.match(
        JSON.stringify(refused),
        new RegExp(`Unrecognized key[^"]*\\\\"${key}`),
        `${name} refuses ${key} by schema`
      );
    }
  }
  assert.deepEqual(tools.find((tool) => tool.name === "do_not_contact").inputSchema.properties.action.enum, [
    "list",
    "check"
  ]);
  const added = await rpc("tools/call", { name: "do_not_contact", arguments: { action: "add" } });
  assert.ok(added.error || added.isError, "do_not_contact add is refused");
  const checked = await rpc("tools/call", {
    name: "do_not_contact",
    arguments: { action: "check", to: "editor@blog.com" }
  });
  assert.ok(!checked.error, "do_not_contact check is a known tool");
  assert.doesNotMatch(JSON.stringify(checked), /not found|READ_ONLY_KEY/);

  const source = readFileSync(new URL("../worker/routes/mcp.js", import.meta.url), "utf8");
  const starts = [...source.matchAll(/registerTool\(\s*"([a-z_]+)"/g)];
  starts.forEach((match, index) => {
    if (!names.includes(match[1]) || match[1] in READ_ONLY_KEY_VARIANTS) return;
    const block = source.slice(match.index, starts[index + 1]?.index ?? source.length);
    const methods = [...block.matchAll(/method: "([A-Z]+)"/g)].map((found) => found[1]);
    for (const method of methods)
      assert.ok(
        method === "POST" || method === "GET",
        `${match[1]} keeps a ${method} call a read-only key would be refused`
      );
  });

  const init = await rpc("initialize");
  assert.match(init.instructions, /This key is read-only/);
  const usage = await (await fetchWith(env, "/v1/usage", { headers: { authorization: `Bearer ${secret}` } })).json();
  assert.equal(usage.key.access, "read_only");
  const usageKey =
    OPENAPI.paths["/v1/usage"].get.responses["200"].content["application/json"].schema.properties.key.properties;
  assert.deepEqual(usageKey.access.enum, ["read_only", "read_write"]);
  assert.equal(OPENAPI.paths["/v1/audits/{audit_id}/cms-fixes/apply"]?.post?.["x-read-only-key"] ?? false, false);
  const preview = Object.entries(OPENAPI.paths).find(([path]) => path.endsWith("/cms-fixes/preview"));
  assert.equal(preview?.[1].post["x-read-only-key"], true);
  assert.equal(readOnlyKeyAllows("POST", "/v1/audits"), false);
});
