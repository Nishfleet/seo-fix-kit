import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import test from "node:test";
import { app } from "../worker/index.js";
import { createTestD1 } from "./support/d1.mjs";

const ORIGIN = "https://seofixkit.com";
const OWNER = "owner@example.com";
const ctx = { waitUntil() {}, passThroughOnException() {} };
const now = () => new Date().toISOString();

function world() {
  const db = createTestD1();
  const queued = [];
  const secret = `sfk_live_${randomBytes(24).toString("hex")}`;
  db.insert("api_tokens", {
    id: crypto.randomUUID(),
    owner_email: OWNER,
    token_hash: createHash("sha256").update(secret).digest("hex"),
    token_prefix: secret.slice(0, 12),
    label: "agent",
    scopes_json: "[]",
    status: "active",
    created_at: now(),
    updated_at: now()
  });
  for (const host of ["example.com", "other.example"])
    db.insert("site_claims", {
      id: crypto.randomUUID(),
      owner_email: OWNER,
      host,
      verification_token: "sfk-x",
      status: "verified",
      verification_method: "dns",
      created_at: now(),
      updated_at: now(),
      verified_at: now()
    });
  const env = { WAITLIST_DB: db, AUDIT_QUEUE: { send: async (message) => queued.push(message) } };
  const startAudit = async (args) => {
    const response = await app.fetch(
      new Request(`${ORIGIN}/mcp`, {
        method: "POST",
        headers: {
          authorization: `Bearer ${secret}`,
          accept: "application/json, text/event-stream",
          "content-type": "application/json"
        },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 1,
          method: "tools/call",
          params: { name: "start_audit", arguments: args }
        })
      }),
      env,
      ctx
    );
    const raw = await response.text();
    const payload = JSON.parse(raw.startsWith("event:") ? raw.match(/^data: (.*)$/m)[1] : raw);
    const text = payload.result?.content?.[0]?.text || JSON.stringify(payload);
    const json = (() => {
      try {
        return JSON.parse(text);
      } catch {
        return {};
      }
    })();
    return { isError: Boolean(payload.result?.isError), text, json };
  };
  const rest = (body, headers = {}) =>
    app.fetch(
      new Request(`${ORIGIN}/v1/audits`, {
        method: "POST",
        headers: { authorization: `Bearer ${secret}`, "content-type": "application/json", ...headers },
        body: JSON.stringify(body)
      }),
      env,
      ctx
    );
  return { db, queued, startAudit, rest };
}

test("start_audit with the same idempotency key returns the same audit instead of a second one", async () => {
  const { db, queued, startAudit } = world();
  const first = await startAudit({ url: "https://example.com/", idempotency_key: "agent-run-42" });
  assert.equal(first.isError, false, first.text);
  assert.ok(first.json.audit_id, first.text);
  db.prepare("UPDATE audit_jobs SET status = 'completed', completed_at = ? WHERE id = ?")
    .bind(now(), first.json.audit_id)
    .run();

  const retry = await startAudit({ url: "https://example.com/", idempotency_key: "agent-run-42" });
  assert.equal(retry.isError, false, retry.text);
  assert.equal(retry.json.audit_id, first.json.audit_id, "the retry gets the same audit");
  assert.equal(retry.json.idempotent_replay, true);
  assert.equal(db.rows("SELECT id FROM audit_jobs").length, 1, "no second audit was created");
  assert.equal(queued.length, 1, "the audit was queued once");

  const reused = await startAudit({ url: "https://other.example/", idempotency_key: "agent-run-42" });
  assert.equal(reused.isError, true);
  assert.equal(reused.json.code, "IDEMPOTENCY_KEY_REUSED", reused.text);

  const fresh = await startAudit({ url: "https://example.com/", idempotency_key: "agent-run-43" });
  assert.equal(fresh.isError, false, fresh.text);
  assert.notEqual(fresh.json.audit_id, first.json.audit_id, "a new key starts a new audit");
  assert.equal(db.rows("SELECT id FROM audit_jobs").length, 2);
});

test("without a key start_audit works as before, and a malformed key is refused", async () => {
  const { db, startAudit } = world();
  const plain = await startAudit({ url: "https://example.com/" });
  assert.equal(plain.isError, false, plain.text);
  assert.equal(db.rows("SELECT idempotency_key FROM audit_jobs")[0].idempotency_key, null);
  const bad = await startAudit({ url: "https://example.com/", idempotency_key: "has spaces and ✓" });
  assert.equal(bad.isError, true);
});

test("the REST API takes the same key in an Idempotency-Key header", async () => {
  const { db, rest } = world();
  const first = await rest({ url: "https://example.com/" }, { "idempotency-key": "ci-build-7" });
  assert.equal(first.status, 202);
  const { audit_id } = await first.json();
  db.prepare("UPDATE audit_jobs SET status = 'completed' WHERE id = ?").bind(audit_id).run();
  const again = await rest({ url: "https://example.com/" }, { "idempotency-key": "ci-build-7" });
  const body = await again.json();
  assert.equal(body.audit_id, audit_id);
  assert.equal(body.idempotent_replay, true);
  const bad = await rest({ url: "https://example.com/" }, { "idempotency-key": "bad key" });
  assert.equal(bad.status, 400);
  assert.equal((await bad.json()).code, "IDEMPOTENCY_KEY_INVALID");
});
