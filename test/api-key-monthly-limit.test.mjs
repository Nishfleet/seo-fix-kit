import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import test from "node:test";
import { app } from "../worker/index.js";
import { apiKeyUsageBucket } from "../worker/lib/api-key-caps.js";
import { createTestD1 } from "./support/d1.mjs";

const OWNER = "agency@example.com";
const sha256 = (value) => createHash("sha256").update(String(value)).digest("hex");

function world() {
  const db = createTestD1();
  return { db, env: { WAITLIST_DB: db } };
}

async function call(w, path, { method = "GET", body, bearer, session, mcp = false } = {}) {
  const headers = { "content-type": "application/json", "cf-connecting-ip": "203.0.113.9" };
  if (bearer) headers.authorization = `Bearer ${bearer}`;
  if (session) headers.cookie = `sfk_beta_session=${session}`;
  if (mcp) headers["x-seofixkit-mcp-tool"] = "1";
  const ctx = { waitUntil() {}, passThroughOnException() {} };
  const response = await app.fetch(
    new Request(`https://seofixkit.com${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body)
    }),
    w.env,
    ctx
  );
  return { status: response.status, body: await response.json() };
}

test("an owner caps one API key's monthly units and the API and MCP stop at the cap", async () => {
  const w = world();
  const now = new Date().toISOString();
  const session = randomBytes(32).toString("hex");
  w.db.insert("beta_sessions", {
    token_hash: sha256(session),
    owner_email: OWNER,
    created_at: now,
    expires_at: new Date(Date.now() + 86_400_000).toISOString(),
    last_seen_at: now,
    access_mode: "self-serve"
  });
  const keys = ["capped", "free"].map((label) => {
    const secret = `sfk_live_${randomBytes(24).toString("hex")}`;
    const id = crypto.randomUUID();
    w.db.insert("api_tokens", {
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
  const [capped, free] = keys;

  const set = await call(w, `/api/developer/tokens/${capped.id}`, {
    method: "PATCH",
    body: { monthly_limit: 2 },
    session
  });
  assert.equal(set.status, 200, JSON.stringify(set.body));
  assert.equal(set.body.token.monthlyLimit, 2);
  assert.equal(
    (await call(w, `/api/developer/tokens/${capped.id}`, { method: "PATCH", body: { monthly_limit: -1 }, session }))
      .status,
    400
  );
  assert.equal(
    (
      await call(w, `/api/developer/tokens/${crypto.randomUUID()}`, {
        method: "PATCH",
        body: { monthly_limit: 5 },
        session
      })
    ).status,
    404
  );

  assert.equal((await call(w, "/v1/projects", { bearer: capped.secret })).status, 200);
  assert.equal((await call(w, "/v1/projects", { bearer: capped.secret, mcp: true })).status, 200);
  const blocked = await call(w, "/v1/projects", { bearer: capped.secret, mcp: true });
  assert.equal(blocked.status, 429);
  assert.equal(blocked.body.code, "API_KEY_MONTHLY_LIMIT");
  assert.match(blocked.body.error, /2 API units/);
  assert.ok(blocked.body.reset_at);
  assert.equal((await call(w, "/v1/projects", { bearer: capped.secret })).status, 429);
  assert.equal((await call(w, "/v1/projects", { bearer: free.secret })).status, 200);

  const summary = await call(w, "/api/developer", { session });
  const row = summary.body.tokens.find((token) => token.id === capped.id);
  assert.equal(row.unitsThisMonth, 2);
  assert.equal(row.monthlyLimit, 2);
  assert.equal(w.db.rows("SELECT count FROM audit_usage WHERE bucket = ?", apiKeyUsageBucket(capped.id))[0].count, 2);

  const lifted = await call(w, `/api/developer/tokens/${capped.id}`, {
    method: "PATCH",
    body: { monthly_limit: null },
    session
  });
  assert.equal(lifted.body.token.monthlyLimit, null);
  assert.equal((await call(w, "/v1/projects", { bearer: capped.secret })).status, 200);
});

test("capping an API key that is deleted before it is read back answers 404, not a crash", async () => {
  const w = world();
  const now = new Date().toISOString();
  const session = randomBytes(32).toString("hex");
  w.db.insert("beta_sessions", {
    token_hash: sha256(session),
    owner_email: OWNER,
    created_at: now,
    expires_at: new Date(Date.now() + 86_400_000).toISOString(),
    last_seen_at: now,
    access_mode: "self-serve"
  });
  const id = crypto.randomUUID();
  w.db.insert("api_tokens", {
    id,
    owner_email: OWNER,
    token_hash: sha256("secret"),
    token_prefix: "sfk_live_abc",
    label: "doomed",
    scopes_json: "[]",
    status: "active",
    created_at: now,
    updated_at: now
  });
  w.db.beforeStatement = (sql) => {
    if (sql !== "SELECT * FROM api_tokens WHERE id = ?") return;
    w.db.beforeStatement = null;
    w.db.sqlite.prepare("DELETE FROM api_tokens WHERE id = ?").run(id);
  };
  const capped = await call(w, `/api/developer/tokens/${id}`, { method: "PATCH", body: { monthly_limit: 5 }, session });
  w.db.beforeStatement = null;
  assert.equal(capped.status, 404, "the key went away after its cap was saved");
  assert.deepEqual(capped.body, { error: "API key not found." });
});
