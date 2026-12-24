import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import test, { mock } from "node:test";
import { app } from "../worker/index.js";
import { apiKeyMinuteBucket, apiKeyUsageBucket } from "../worker/lib/api-key-caps.js";
import { createTestD1 } from "./support/d1.mjs";

const OWNER = "agency@example.com";

/** @description Each test runs at half past one fixed minute, so its requests never straddle a new minute. */
test.beforeEach(() => {
  const now = Date.now();
  mock.timers.enable({ apis: ["Date"], now: now - (now % 60_000) + 30_000 });
});
test.afterEach(() => mock.timers.reset());
const sha256 = (value) => createHash("sha256").update(String(value)).digest("hex");

function world(perMinute) {
  const db = createTestD1();
  const now = new Date().toISOString();
  const keys = ["first", "second"].map((label) => {
    const secret = `sfk_live_${randomBytes(24).toString("hex")}`;
    const id = crypto.randomUUID();
    db.insert("api_tokens", {
      id,
      owner_email: OWNER,
      token_hash: sha256(secret),
      token_prefix: secret.slice(0, 12),
      label,
      scopes_json: "[]",
      status: "active",
      created_at: now,
      updated_at: now
    });
    return { id, secret };
  });
  return { db, env: { WAITLIST_DB: db, API_KEY_PER_MINUTE: String(perMinute) }, keys };
}

async function call(w, path, { method = "GET", body, bearer, headers = {} } = {}) {
  const response = await app.fetch(
    new Request(`https://seofixkit.com${path}`, {
      method,
      headers: {
        "content-type": "application/json",
        "cf-connecting-ip": "203.0.113.9",
        authorization: `Bearer ${bearer}`,
        ...headers
      },
      body: body === undefined ? undefined : JSON.stringify(body)
    }),
    w.env,
    { waitUntil() {}, passThroughOnException() {} }
  );
  return { status: response.status, headers: response.headers, text: await response.text() };
}

const mcpTool = (w, bearer, name) =>
  call(w, "/mcp", {
    method: "POST",
    bearer,
    headers: { accept: "application/json, text/event-stream" },
    body: { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: {} } }
  });

const minuteCount = (w, id) =>
  Number(w.db.rows("SELECT count FROM audit_usage WHERE bucket = ?", apiKeyMinuteBucket(id))[0]?.count || 0);

test("a key that sends more than its per-minute limit gets 429 with retry-after, and other keys keep working", async () => {
  const w = world(3);
  const [first, second] = w.keys;
  for (let index = 0; index < 3; index += 1)
    assert.equal((await call(w, "/v1/projects", { bearer: first.secret })).status, 200);
  const limited = await call(w, "/v1/projects", { bearer: first.secret });
  assert.equal(limited.status, 429);
  const body = JSON.parse(limited.text);
  assert.equal(body.code, "API_KEY_RATE_LIMIT");
  assert.match(body.error, /more than 3 requests in one minute/);
  const wait = Number(limited.headers.get("retry-after"));
  assert.equal(wait, 30, "the seconds left in the minute");
  assert.equal((await call(w, "/v1/projects", { bearer: second.secret })).status, 200);
});

test("a caller can't skip the per-minute limit by sending the MCP tool header itself", async () => {
  const w = world(2);
  const [key] = w.keys;
  const forged = { "x-seofixkit-mcp-tool": "1" };
  assert.equal((await call(w, "/v1/projects", { bearer: key.secret, headers: forged })).status, 200);
  assert.equal((await call(w, "/v1/projects", { bearer: key.secret, headers: forged })).status, 200);
  assert.equal((await call(w, "/v1/projects", { bearer: key.secret, headers: forged })).status, 429);
});

test("an MCP tool call counts once against the per-minute limit, and the bare /mcp request counts too", async () => {
  const w = world(10);
  const [key] = w.keys;
  const tool = await mcpTool(w, key.secret, "list_sites");
  assert.equal(tool.status, 200, tool.text);
  assert.equal(minuteCount(w, key.id), 1, "the outer /mcp request, not the /v1 call it makes");
  assert.equal(
    Number(w.db.rows("SELECT count FROM audit_usage WHERE bucket = ?", apiKeyUsageBucket(key.id))[0].count),
    1,
    "the tool's /v1 call still spends its monthly unit"
  );
  const limitedWorld = world(1);
  const [limitedKey] = limitedWorld.keys;
  assert.equal((await mcpTool(limitedWorld, limitedKey.secret, "list_sites")).status, 200);
  assert.equal((await mcpTool(limitedWorld, limitedKey.secret, "list_sites")).status, 429);
});

test("a request refused for its input gives its API unit back, and a served one keeps it", async () => {
  const w = world(50);
  const [key] = w.keys;
  const units = () =>
    Number(w.db.rows("SELECT count FROM audit_usage WHERE bucket = ?", apiKeyUsageBucket(key.id))[0]?.count || 0);
  assert.equal((await call(w, "/v1/projects", { bearer: key.secret })).status, 200);
  assert.equal(units(), 1);
  const missing = await call(w, `/v1/content-briefs/${crypto.randomUUID()}`, { bearer: key.secret });
  assert.equal(missing.status, 404, missing.text);
  assert.equal(units(), 1, "a 404 is not charged");
  const invalid = await call(w, "/v1/projects", { method: "POST", bearer: key.secret, body: { host: "" } });
  assert.equal(invalid.status, 400, invalid.text);
  assert.equal(units(), 1, "a 400 is not charged");
});
