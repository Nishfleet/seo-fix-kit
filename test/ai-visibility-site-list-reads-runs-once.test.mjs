import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import { app } from "../worker/index.js";
import { createTestD1 } from "./support/d1.mjs";

const OWNER = "agency@trailco.dev";
const DAY = 86_400_000;
const now = Date.now();
const iso = (ms) => new Date(ms).toISOString();

function world(siteCount) {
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
    created_at: iso(now),
    updated_at: iso(now)
  });
  db.insert("offer_entitlements", {
    id: "e1",
    owner_email: OWNER,
    offer_key: "agency_workspace",
    provider: "dodo",
    status: "active",
    created_at: iso(now),
    updated_at: iso(now)
  });
  const ids = [];
  for (let site = 0; site < siteCount; site += 1) {
    const id = crypto.randomUUID();
    ids.push(id);
    db.insert("ai_visibility_sites", {
      id,
      owner_email: OWNER,
      target_host: `site${site}.example`,
      brand_json: JSON.stringify({ name: `Site${site}`, aliases: [] }),
      competitors_json: "[]",
      prompts_json: JSON.stringify([{ text: "Best trail shoes" }]),
      engines_json: JSON.stringify(["openai"]),
      next_run_at: iso(now + DAY),
      created_at: iso(now - 60 * DAY),
      updated_at: iso(now)
    });
    for (const [kind, count] of [
      ["full", 15],
      ["daily", 10]
    ])
      for (let run = 0; run < count; run += 1) {
        const at = iso(now - (run + 1) * (kind === "full" ? 3 : 1) * DAY - site * 60_000);
        db.insert("ai_visibility_runs", {
          id: `${id}-${kind}-${run}`,
          site_id: id,
          owner_email: OWNER,
          kind,
          status: "done",
          total: 1,
          cursor: 1,
          plan_json: "{}",
          summary_json: JSON.stringify({ mentionRate: (site * 100 + run) / 1000, answers: 1, shareOfVoice: [] }),
          started_at: at,
          finished_at: at
        });
      }
  }
  let runQueries = 0;
  const counted = new Proxy(db, {
    get(target, key) {
      if (key !== "prepare") return Reflect.get(target, key);
      return (sql) => {
        if (/FROM ai_visibility_runs/.test(sql)) runQueries += 1;
        return target.prepare(sql);
      };
    }
  });
  const get = async (path) =>
    (
      await app.fetch(
        new Request(`https://seofixkit.com${path}`, { headers: { authorization: `Bearer ${secret}` } }),
        { WAITLIST_DB: counted, AI_VISIBILITY_OPENAI_API_KEY: "k" },
        { waitUntil() {}, passThroughOnException() {} }
      )
    ).json();
  return { ids, get, runQueries: () => runQueries, reset: () => (runQueries = 0) };
}

test("the AI visibility site list reads every site's runs in one query and matches each site's own page", async () => {
  const { ids, get, runQueries, reset } = world(4);
  const list = await get("/v1/ai-visibility/sites");
  assert.equal(list.sites.length, 4);
  assert.equal(runQueries(), 1, "one runs query for the whole list, however many sites");
  for (const [index, id] of ids.entries()) {
    const listed = list.sites.find((site) => site.id === id);
    assert.equal(listed.latest.id, `${id}-full-0`, "the newest full check is the latest");
    assert.equal(listed.trend.length, 12, "the trend keeps the 12 newest full checks");
    assert.equal(listed.trend.at(-1).mentionRate, (index * 100) / 1000);
    reset();
    const own = await get(`/v1/ai-visibility/sites/${id}`);
    assert.deepEqual(
      [own.site.latest.id, own.site.trend, own.site.daily],
      [listed.latest.id, listed.trend, listed.daily],
      `site ${index} reads the same on its own page`
    );
  }
});
