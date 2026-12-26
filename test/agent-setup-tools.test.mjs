import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import { test } from "node:test";
import { app } from "../worker/index.js";
import { createTestD1 } from "./support/d1.mjs";

const at = new Date().toISOString();
const ctx = { waitUntil() {}, passThroughOnException() {} };

function seedKey(db, owner) {
  const secret = `sfk_live_${randomBytes(24).toString("hex")}`;
  db.insert("api_tokens", {
    id: crypto.randomUUID(),
    owner_email: owner,
    token_hash: createHash("sha256").update(secret).digest("hex"),
    token_prefix: secret.slice(0, 12),
    label: "agent",
    scopes_json: "[]",
    status: "active",
    created_at: at,
    updated_at: at
  });
  return secret;
}

function world() {
  const db = createTestD1();
  const env = { WAITLIST_DB: db, AI_VISIBILITY_OPENAI_API_KEY: "k" };
  const call = (path, secret, { method = "GET", body } = {}) =>
    app.fetch(
      new Request(`https://seofixkit.com${path}`, {
        method,
        headers: { authorization: `Bearer ${secret}`, ...(body ? { "content-type": "application/json" } : {}) },
        body: body ? JSON.stringify(body) : undefined
      }),
      env,
      ctx
    );
  return { db, call };
}

test("an agent adds a site, checks its verification and sees what is missing until it is live", async (t) => {
  const realFetch = globalThis.fetch;
  let live = false;
  globalThis.fetch = async (input) => {
    const url = new URL(String(input instanceof Request ? input.url : input));
    if (url.hostname === "cloudflare-dns.com") return Response.json({ Answer: [{ type: 1, data: "93.184.215.14" }] });
    if (url.hostname === "acme.dev" && url.pathname === "/" && live)
      return new Response(`<html><head><meta name="seofixkit-site-verification" content="${token}"></head></html>`, {
        headers: { "content-type": "text/html" }
      });
    return new Response("not here", { status: 404 });
  };
  t.after(() => {
    globalThis.fetch = realFetch;
  });
  const { db, call } = world();
  const key = seedKey(db, "owner@acme.dev");
  const added = await call("/v1/projects", key, { method: "POST", body: { host: "https://acme.dev/" } });
  assert.equal(added.status, 201);
  const { project } = await added.json();
  const token = db.rows("SELECT verification_token FROM site_claims")[0].verification_token;
  const stranger = seedKey(db, "someone@else.dev");
  assert.equal((await call(`/v1/projects/${project.id}/verify`, stranger, { method: "POST", body: {} })).status, 404);
  const pending = await (await call(`/v1/projects/${project.id}/verify`, key, { method: "POST", body: {} })).json();
  assert.equal(pending.verified, false);
  assert.match(pending.message, /DNS record, meta tag or file/);
  assert.ok(pending.project.verification);
  live = true;
  const done = await (await call(`/v1/projects/${project.id}/verify`, key, { method: "POST", body: {} })).json();
  assert.equal(done.verified, true);
  assert.equal(done.project.status, "verified");
});

test("an agent on Pro starts AI visibility tracking for a site and changes its questions", async () => {
  const { db, call } = world();
  const owner = "pro@acme.dev";
  const key = seedKey(db, owner);
  const create = { url: "acme.dev", competitors: ["rival.dev"], prompts: ["best widget for teams"] };
  assert.equal((await call("/v1/ai-visibility/sites", key, { method: "POST", body: create })).status, 402);
  db.insert("offer_entitlements", {
    id: "e1",
    owner_email: owner,
    offer_key: "proof_monitoring",
    provider: "dodo",
    status: "active",
    created_at: at,
    updated_at: at
  });
  const created = await call("/v1/ai-visibility/sites", key, { method: "POST", body: create });
  assert.equal(created.status, 201);
  const { site } = await created.json();
  assert.equal((await call("/v1/ai-visibility/sites", key, { method: "POST", body: create })).status, 409);
  const updated = await call(`/v1/ai-visibility/sites/${site.id}`, key, {
    method: "PATCH",
    body: { prompts: ["best widget for startups"], status: "paused" }
  });
  assert.equal(updated.status, 200);
  const row = db.rows("SELECT prompts_json, status FROM ai_visibility_sites")[0];
  assert.deepEqual(
    JSON.parse(row.prompts_json).map((prompt) => prompt.text),
    ["best widget for startups"]
  );
  assert.equal(row.status, "paused");
  const other = seedKey(db, "someone@else.dev");
  assert.equal(
    (await call(`/v1/ai-visibility/sites/${site.id}`, other, { method: "PATCH", body: { status: "active" } })).status,
    402
  );

  const patch = (body) => call(`/v1/ai-visibility/sites/${site.id}`, key, { method: "PATCH", body });
  const alias = await patch({ engines: ["ChatGPT"] });
  assert.equal(alias.status, 200);
  assert.equal(db.rows("SELECT engines_json FROM ai_visibility_sites")[0].engines_json, '["openai"]');
  const unknown = await patch({ engines: ["chatgpt", "bard"] });
  assert.equal(unknown.status, 400);
  const refused = await unknown.json();
  assert.equal(refused.code, "UNKNOWN_ENGINE");
  assert.match(refused.error, /bard/);
  assert.deepEqual(refused.engines, ["openai"]);
  const off = await (await patch({ engines: ["claude"] })).json();
  assert.equal(off.code, "ENGINES_OFF");
  assert.equal(db.rows("SELECT engines_json FROM ai_visibility_sites")[0].engines_json, '["openai"]');
  assert.equal(
    (await patch({ dailyTop: 1, local: { category: "plumber", areas: ["Austin,Texas,United States"] } })).status,
    200
  );
  const saved = db.rows("SELECT daily_top, local_json FROM ai_visibility_sites")[0];
  assert.equal(saved.daily_top, 1);
  assert.equal(JSON.parse(saved.local_json).category, "plumber");
  assert.equal((await call(`/v1/ai-visibility/sites/${site.id}/ideas`, key)).status, 200);
  assert.equal((await call(`/v1/ai-visibility/sites/${site.id}/topics`, key)).status, 200);
  const empty = await (await call(`/v1/ai-visibility/sites/${site.id}/sentiment`, key)).json();
  assert.deepEqual([empty.sentiment, empty.aspects, empty.objections], [null, null, []]);
  const aspects = { brands: ["Acme", "Rival"], rows: [], drivers: [{ aspect: "price", negativeRate: 60 }] };
  db.insert("ai_visibility_runs", {
    id: "run-sentiment",
    site_id: site.id,
    owner_email: "pro@acme.dev",
    status: "done",
    plan_json: "{}",
    total: 1,
    cursor: 1,
    summary_json: JSON.stringify({ answers: 3, sentiment: { positive: 1, byEngine: {} }, aspects, objections: [] }),
    started_at: "2026-12-01T00:00:00.000Z",
    finished_at: "2026-12-01T00:10:00.000Z"
  });
  const sentiment = await (await call(`/v1/ai-visibility/sites/${site.id}/sentiment`, key)).json();
  assert.equal(sentiment.checkedAt, "2026-12-01T00:10:00.000Z");
  assert.deepEqual(sentiment.aspects, aspects);
  assert.equal((await call(`/v1/ai-visibility/sites/${site.id}/sentiment`, other)).status, 402);
  assert.equal((await call(`/v1/ai-visibility/sites/${site.id}`, other, { method: "DELETE" })).status, 404);
  assert.equal((await call(`/v1/ai-visibility/sites/${site.id}`, key, { method: "DELETE" })).status, 200);
  assert.equal(db.rows("SELECT COUNT(*) AS n FROM ai_visibility_sites")[0].n, 0);
});

test("an agent verifying a site that is deleted mid-request gets 404, not a crash", async () => {
  const { db, call } = world();
  const key = seedKey(db, "owner@acme.dev");
  const id = crypto.randomUUID();
  db.seed("site_claims", {
    id,
    owner_email: "owner@acme.dev",
    host: "acme.dev",
    status: "verified",
    verification_token: "tok123"
  });
  db.beforeStatement = (sql) => {
    if (sql !== "SELECT * FROM site_claims WHERE id = ? LIMIT 1") return;
    db.beforeStatement = null;
    db.sqlite.prepare("DELETE FROM site_claims WHERE id = ?").run(id);
  };
  const response = await call(`/v1/projects/${id}/verify`, key, { method: "POST", body: {} });
  db.beforeStatement = null;
  assert.equal(response.status, 404, "the site went away after it was checked");
  assert.deepEqual(await response.json(), { error: "Site not found." });
});
