import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import { app } from "../worker/index.js";
import { createTestD1 } from "./support/d1.mjs";

const OWNER = "pro@trailco.dev";
const ctx = { waitUntil() {}, passThroughOnException() {} };

function paidWorld() {
  const db = createTestD1();
  const secret = `sfk_test_${crypto.randomUUID().replace(/-/g, "")}`;
  const at = new Date().toISOString();
  db.insert("api_tokens", {
    id: crypto.randomUUID(),
    owner_email: OWNER,
    token_hash: createHash("sha256").update(secret).digest("hex"),
    token_prefix: secret.slice(0, 12),
    label: "test",
    scopes_json: "[]",
    status: "active",
    created_at: at,
    updated_at: at
  });
  db.insert("offer_entitlements", {
    id: "e1",
    owner_email: OWNER,
    offer_key: "proof_monitoring",
    provider: "dodo",
    status: "active",
    created_at: at,
    updated_at: at
  });
  const env = { WAITLIST_DB: db, AI_VISIBILITY_OPENAI_API_KEY: "k" };
  const ask = async (path, init = {}) => {
    const response = await app.fetch(
      new Request(`https://seofixkit.com/v1/ai-visibility${path}`, {
        ...init,
        headers: { authorization: `Bearer ${secret}`, "content-type": "application/json" }
      }),
      env,
      ctx
    );
    return response.json();
  };
  return { db, ask };
}

test("a site due a check says it is queued, and one paused or scheduled later does not", async () => {
  const { db, ask } = paidWorld();
  const added = await ask("/sites", {
    method: "POST",
    body: JSON.stringify({ host: "one.example", prompts: [{ text: "Best trail shoes" }] })
  });
  assert.equal(added.site.queued, true);
  const path = `/sites/${added.site.id}`;
  const paused = await ask(path, { method: "PATCH", body: JSON.stringify({ status: "paused" }) });
  assert.equal(paused.site.queued, false);
  await ask(path, { method: "PATCH", body: JSON.stringify({ status: "active" }) });
  db.prepare("UPDATE ai_visibility_sites SET next_run_at = ?")
    .bind(new Date(Date.now() + 86_400_000).toISOString())
    .run();
  assert.equal((await ask(path)).site.queued, false);
});

test("adding a site already tracked is refused on the address field", async () => {
  const { ask } = paidWorld();
  const body = JSON.stringify({ host: "one.example", prompts: [{ text: "Best trail shoes" }] });
  await ask("/sites", { method: "POST", body });
  assert.equal((await ask("/sites", { method: "POST", body })).field, "url");
});
