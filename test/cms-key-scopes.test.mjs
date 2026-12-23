import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import test from "node:test";
import { app } from "../worker/index.js";
import { cmsScopeFor } from "../shared/cms-scopes.js";
import { createTestD1 } from "./support/d1.mjs";

const ORIGIN = "https://seofixkit.com";
const OWNER = "owner@example.com";
const ctx = { waitUntil() {}, passThroughOnException() {} };
const sha256 = (value) => createHash("sha256").update(value).digest("hex");

function world() {
  const db = createTestD1();
  const env = { WAITLIST_DB: db };
  const now = new Date().toISOString();
  const key = (scopes) => {
    const secret = `sfk_live_${randomBytes(24).toString("hex")}`;
    db.insert("api_tokens", {
      id: crypto.randomUUID(),
      owner_email: OWNER,
      token_hash: sha256(secret),
      token_prefix: secret.slice(0, 12),
      label: "test",
      scopes_json: JSON.stringify(scopes),
      status: "active",
      created_at: now,
      updated_at: now
    });
    return secret;
  };
  const session = randomBytes(32).toString("hex");
  db.insert("beta_sessions", {
    token_hash: sha256(session),
    owner_email: OWNER,
    created_at: now,
    expires_at: new Date(Date.now() + 86_400_000).toISOString(),
    last_seen_at: now,
    access_mode: "self-serve"
  });
  const call = (path, { method = "GET", body, bearer = "", headers = {} } = {}) =>
    app.fetch(
      new Request(`${ORIGIN}${path}`, {
        method,
        headers: {
          ...(body ? { "content-type": "application/json" } : {}),
          ...(bearer ? { authorization: `Bearer ${bearer}` } : { cookie: `sfk_beta_session=${session}` }),
          ...headers
        },
        body: body ? JSON.stringify(body) : undefined
      }),
      env,
      ctx
    );
  return { db, key, call };
}

test("CMS routes map to cms:read or cms:write, and nothing else needs either", () => {
  const audit = "/v1/audits/a1";
  assert.equal(cmsScopeFor("POST", `${audit}/cms-fixes/apply`), "cms:write");
  assert.equal(cmsScopeFor("POST", `${audit}/cms-fixes/app1/rollback`), "cms:write");
  assert.equal(cmsScopeFor("POST", `${audit}/redirects`), "cms:write");
  assert.equal(cmsScopeFor("POST", "/v1/fix-connections/c1/revert-all"), "cms:write");
  assert.equal(cmsScopeFor("DELETE", "/v1/fix-connections/c1"), "cms:write");
  assert.equal(cmsScopeFor("PUT", `${audit}/autopilot`), "cms:write");
  assert.equal(cmsScopeFor("GET", `${audit}/cms-fixes`), "cms:read");
  assert.equal(cmsScopeFor("POST", `${audit}/cms-fixes/preview`), "cms:read");
  assert.equal(cmsScopeFor("POST", `${audit}/cms-fixes/app1/verify`), "cms:read");
  assert.equal(cmsScopeFor("GET", `${audit}/redirects`), "cms:read");
  assert.equal(cmsScopeFor("POST", `${audit}/redirects/preview`), "cms:read");
  assert.equal(cmsScopeFor("POST", "/v1/audits"), "");
  assert.equal(cmsScopeFor("GET", "/v1/redirects/trace"), "");
  assert.equal(cmsScopeFor("POST", "/api/reports/r1/cms-fixes/apply"), "", "signed-in routes don't use key scopes");
});

test("a key without cms:write gets 403 API_KEY_SCOPE on apply, undo and setting a redirect", async () => {
  const { key, call } = world();
  const reader = key(["audits:read", "audits:write", "cms:read"]);
  for (const path of [
    "/v1/audits/a1/cms-fixes/apply",
    "/v1/audits/a1/cms-fixes/app1/rollback",
    "/v1/audits/a1/redirects"
  ]) {
    const response = await call(path, { method: "POST", body: {}, bearer: reader });
    assert.equal(response.status, 403, path);
    const body = await response.json();
    assert.equal(body.code, "API_KEY_SCOPE", path);
    assert.match(body.error, /cms:write/);
  }
  const reads = await call("/v1/audits/a1/cms-fixes", { bearer: reader });
  assert.notEqual(reads.status, 403, "cms:read is enough to read");
});

test("a key without any cms scope can't read connected sites either, and cms:write covers reads", async () => {
  const { key, call } = world();
  const none = key(["audits:read", "audits:write"]);
  const blocked = await call("/v1/audits/a1/cms-fixes", { bearer: none });
  assert.equal(blocked.status, 403);
  assert.equal((await blocked.json()).code, "API_KEY_SCOPE");
  const writer = key(["cms:write"]);
  assert.notEqual((await call("/v1/audits/a1/cms-fixes", { bearer: writer })).status, 403);
  assert.notEqual(
    (await call("/v1/audits/a1/cms-fixes/apply", { method: "POST", body: {}, bearer: writer })).status,
    403
  );
});

test("keys from Developers get cms:read, cms:write only when asked, and never on a read-only key", async () => {
  const { db, call } = world();
  const scopesOf = async (body) => {
    const response = await call("/api/developer/tokens", { method: "POST", body });
    assert.equal(response.status, 200, JSON.stringify(body));
    const { token } = await response.json();
    return {
      token,
      scopes: JSON.parse(db.rows(`SELECT scopes_json FROM api_tokens WHERE id = '${token.id}'`)[0].scopes_json)
    };
  };
  const plain = await scopesOf({ label: "plain" });
  assert.ok(plain.scopes.includes("cms:read"));
  assert.ok(!plain.scopes.includes("cms:write"));
  assert.equal(plain.token.cmsWrite, false);
  const writer = await scopesOf({ label: "writer", cms_write: true });
  assert.ok(writer.scopes.includes("cms:write"));
  assert.equal(writer.token.cmsWrite, true);
  const reader = await scopesOf({ label: "reader", access: "read_only" });
  assert.ok(reader.scopes.includes("cms:read") && !reader.scopes.includes("cms:write"));
  const both = await call("/api/developer/tokens", {
    method: "POST",
    body: { label: "both", access: "read_only", cms_write: true }
  });
  assert.equal(both.status, 400);
});

async function toolNames(call, bearer) {
  const response = await call("/mcp", {
    method: "POST",
    bearer,
    headers: { accept: "application/json, text/event-stream" },
    body: { jsonrpc: "2.0", id: 1, method: "tools/list", params: {} }
  });
  const text = await response.text();
  const data = text
    .split("\n")
    .filter((line) => line.startsWith("data:"))
    .map((line) => line.slice(5).trim())
    .join("");
  return JSON.parse(data || text).result.tools.map((tool) => tool.name);
}

test("the MCP server lists the CMS change tools only for a key with cms:write", async () => {
  const { key, call } = world();
  const reader = await toolNames(call, key(["cms:read"]));
  assert.ok(reader.includes("get_cms_fix_preview"));
  for (const name of ["apply_cms_fixes", "rollback_cms_fix", "set_redirect"]) assert.ok(!reader.includes(name), name);
  const none = await toolNames(call, key([]));
  assert.ok(!none.includes("get_cms_fixes"));
  const writer = await toolNames(call, key(["cms:write"]));
  for (const name of ["apply_cms_fixes", "rollback_cms_fix", "set_redirect", "get_cms_fixes"])
    assert.ok(writer.includes(name), name);
});
