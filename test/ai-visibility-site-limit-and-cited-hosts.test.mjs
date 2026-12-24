import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import { app } from "../worker/index.js";
import { citationHost } from "../shared/ai-visibility.js";
import { createTestD1 } from "./support/d1.mjs";

const OWNER = "pro@trailco.dev";
const at = new Date().toISOString();

/** @param {any} db @param {number} callers @returns {any} the database, with each owner's site count held back until
 * that many requests have read it, so they all decide on the same count */
function countsMeetUp(db, callers) {
  let arrived = 0;
  let release = () => {};
  const together = new Promise((resolve) => (release = resolve));
  const held = (bound) => ({
    async first() {
      const row = await bound.first();
      arrived += 1;
      if (arrived >= callers) release();
      await together;
      return row;
    }
  });
  return new Proxy(db, {
    get(target, key) {
      if (key !== "prepare") return Reflect.get(target, key);
      return (sql) => {
        const statement = target.prepare(sql);
        if (!/^SELECT COUNT\(\*\) AS n FROM ai_visibility_sites/.test(sql)) return statement;
        return { bind: (...values) => held(statement.bind(...values)) };
      };
    }
  });
}

function paidWorld(existingSites, { racing = 1 } = {}) {
  const db = createTestD1();
  const secret = `sfk_test_${crypto.randomUUID().replace(/-/g, "")}`;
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
  for (const host of existingSites)
    db.insert("ai_visibility_sites", {
      id: crypto.randomUUID(),
      owner_email: OWNER,
      target_host: host,
      brand_json: JSON.stringify({ name: "Trailco", aliases: [] }),
      competitors_json: "[]",
      prompts_json: "[]",
      engines_json: "[]",
      next_run_at: at,
      created_at: at,
      updated_at: at
    });
  const env = { WAITLIST_DB: racing > 1 ? countsMeetUp(db, racing) : db, AI_VISIBILITY_OPENAI_API_KEY: "k" };
  const add = (host) =>
    app.fetch(
      new Request("https://seofixkit.com/v1/ai-visibility/sites", {
        method: "POST",
        headers: { authorization: `Bearer ${secret}`, "content-type": "application/json" },
        body: JSON.stringify({ host, prompts: [{ text: "Best trail shoes" }] })
      }),
      env,
      { waitUntil() {}, passThroughOnException() {} }
    );
  return { db, add };
}

test("two sites added at once with one slot left add one site, and the other is told the plan's limit", async () => {
  const { db, add } = paidWorld(["one.example", "two.example"], { racing: 2 });
  const answers = await Promise.all([add("three.example"), add("four.example")]);
  const statuses = answers.map((response) => response.status).sort();
  assert.deepEqual(statuses, [201, 409]);
  const refused = await answers.find((response) => response.status === 409).json();
  assert.equal(refused.code, "SITE_LIMIT");
  assert.equal(db.rows("SELECT id FROM ai_visibility_sites WHERE owner_email = ?", OWNER).length, 3);
});

test("a site already tracked is still named as already tracked below the limit", async () => {
  const { add } = paidWorld(["one.example"]);
  const answer = await add("one.example");
  assert.equal(answer.status, 409);
  assert.equal((await answer.json()).code, "ALREADY_TRACKED");
});

test("a page titled like a domain counts for the site that hosts it, not the domain in its title", () => {
  assert.equal(citationHost({ url: "https://blog.example.org/review", title: "rival.com" }), "blog.example.org");
  assert.equal(
    citationHost({
      url: "https://vertexaisearch.cloud.google.com/grounding-api-redirect/abc",
      title: "rival.com"
    }),
    "rival.com",
    "an unresolved Gemini grounding link names its site only in the title"
  );
  assert.equal(citationHost({ url: "", title: "rival.com" }), "rival.com");
  assert.equal(citationHost({ url: "https://www.rival.com/a", title: "Best saws" }), "rival.com");
});
