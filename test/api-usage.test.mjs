import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import { test } from "node:test";
import { app } from "../worker/index.js";
import { createTestD1 } from "./support/d1.mjs";

const at = new Date().toISOString();
const ctx = { waitUntil() {}, passThroughOnException() {} };

function seedKey(db, owner, monthlyLimit = null) {
  const secret = `sfk_live_${randomBytes(24).toString("hex")}`;
  db.insert("api_tokens", {
    id: crypto.randomUUID(),
    owner_email: owner,
    token_hash: createHash("sha256").update(secret).digest("hex"),
    token_prefix: secret.slice(0, 12),
    label: "agent",
    scopes_json: "[]",
    status: "active",
    monthly_limit: monthlyLimit,
    created_at: at,
    updated_at: at
  });
  return secret;
}

test("an API key sees its usage, capped keys get RateLimit headers and a Retry-After when the cap is hit", async () => {
  const db = createTestD1();
  const env = { WAITLIST_DB: db };
  const get = (secret, path = "/v1/usage") =>
    app.fetch(
      new Request(`https://seofixkit.com${path}`, { headers: { authorization: `Bearer ${secret}` } }),
      env,
      ctx
    );

  const open = seedKey(db, "owner@acme.dev");
  await get(open, "/v1/projects");
  const free = await get(open);
  assert.equal(free.headers.get("ratelimit-limit"), null);
  const freeBody = await free.json();
  assert.equal(freeBody.key.used, 2);
  assert.equal(freeBody.key.monthly_limit, null);
  assert.equal(freeBody.key.remaining, null);
  assert.equal(freeBody.data_allowance.plan, null);

  const capped = seedKey(db, "owner@acme.dev", 2);
  const first = await get(capped);
  assert.equal(first.headers.get("ratelimit-limit"), "2");
  assert.equal(first.headers.get("ratelimit-remaining"), "1");
  assert.ok(Number(first.headers.get("ratelimit-reset")) > 0);
  assert.equal((await first.json()).key.remaining, 1);
  const second = await get(capped, "/v1/projects");
  assert.equal(second.headers.get("ratelimit-remaining"), "0");
  const third = await get(capped);
  assert.equal(third.status, 429);
  assert.ok(Number(third.headers.get("retry-after")) > 0);
  assert.equal((await third.json()).code, "API_KEY_MONTHLY_LIMIT");
});

test("/v1/usage splits this month's paid data by feature, like the Billing page", async () => {
  const db = createTestD1();
  const env = { WAITLIST_DB: db };
  const owner = "pro@acme.dev";
  db.insert("offer_entitlements", {
    id: "e1",
    owner_email: owner,
    offer_key: "proof_monitoring",
    status: "active",
    created_at: at,
    updated_at: at
  });
  const month = at.slice(0, 7);
  for (const [vendor, usd] of [
    ["dataforseo-ai-lookups", 0.6],
    ["dataforseo-serp-results", 0.2],
    ["dataforseo", 0.4]
  ])
    db.insert("vendor_spend", { owner_email: owner, month, vendor, calls: 2, usd, updated_at: at });
  const secret = seedKey(db, owner);
  const response = await app.fetch(
    new Request("https://seofixkit.com/v1/usage", { headers: { authorization: `Bearer ${secret}` } }),
    env,
    ctx
  );
  const body = await response.json();
  assert.equal(body.data_allowance.plan, "proof_monitoring");
  assert.deepEqual(body.data_allowance.by_feature, [
    { feature: "AI answers", usd: 0.6, calls: 2 },
    { feature: "Rank checks and AI Overviews", usd: 0.4, calls: 2 },
    { feature: "Keyword and traffic research", usd: 0.2, calls: 2 }
  ]);
});
