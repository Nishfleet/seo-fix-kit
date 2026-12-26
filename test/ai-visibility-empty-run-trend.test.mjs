import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import { app } from "../worker/index.js";
import { createTestD1 } from "./support/d1.mjs";

test("a check where no engine answered is left off the trend, not drawn as a fall to 0%", async () => {
  const owner = "agency@trailco.dev";
  const db = createTestD1();
  const siteId = crypto.randomUUID();
  const secret = `sfk_test_${crypto.randomUUID().replace(/-/g, "")}`;
  const now = new Date().toISOString();
  db.insert("api_tokens", {
    id: "t1",
    owner_email: owner,
    token_hash: createHash("sha256").update(secret).digest("hex"),
    token_prefix: secret.slice(0, 12),
    label: "test",
    scopes_json: "[]",
    status: "active",
    created_at: now,
    updated_at: now
  });
  db.insert("offer_entitlements", {
    id: "e1",
    owner_email: owner,
    offer_key: "agency_workspace",
    provider: "dodo",
    status: "active",
    created_at: now,
    updated_at: now
  });
  db.insert("ai_visibility_sites", {
    id: siteId,
    owner_email: owner,
    target_host: "acme.example",
    brand_json: JSON.stringify({ name: "Acme", aliases: [] }),
    competitors_json: "[]",
    prompts_json: JSON.stringify([{ text: "Best trail shoes" }]),
    engines_json: JSON.stringify(["openai"]),
    next_run_at: new Date(Date.now() + 86_400_000).toISOString(),
    created_at: now,
    updated_at: now
  });
  for (const [id, day, answers, mentionRate] of [
    ["r1", "01", 4, 50],
    ["r2", "08", 0, 0]
  ])
    db.insert("ai_visibility_runs", {
      id,
      site_id: siteId,
      owner_email: owner,
      kind: "full",
      status: "done",
      total: 4,
      cursor: 4,
      plan_json: "{}",
      summary_json: JSON.stringify({ answers, mentionRate, shareOfVoice: [] }),
      started_at: `2026-11-${day}T00:00:00.000Z`,
      finished_at: `2026-11-${day}T00:00:00.000Z`
    });
  const response = await app.fetch(
    new Request(`https://seofixkit.com/v1/ai-visibility/sites/${siteId}`, {
      headers: { authorization: `Bearer ${secret}` }
    }),
    { WAITLIST_DB: db },
    { waitUntil() {}, passThroughOnException() {} }
  );
  const body = await response.json();
  assert.equal(response.status, 200, JSON.stringify(body));
  const trend = body.trend || body.site?.trend;
  assert.deepEqual(
    trend.map((point) => point.mentionRate),
    [50]
  );
});
