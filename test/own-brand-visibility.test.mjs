import assert from "node:assert/strict";
import test from "node:test";
import { OWN_BRAND, ensureOwnBrandTracking } from "../worker/lib/own-brand-visibility.js";
import { createTestD1 } from "./support/d1.mjs";

function fakeR2() {
  const store = new Map();
  return {
    store,
    async head(key) {
      return store.has(key) ? { key } : null;
    },
    async put(key, value) {
      store.set(key, value);
    }
  };
}

test("our own brand is tracked once on the founder account and never re-added after removal", async () => {
  const db = createTestD1();
  const at = "2026-12-05T00:00:00.000Z";
  const env = { WAITLIST_DB: db, REPORTS: fakeR2() };
  assert.deepEqual(await ensureOwnBrandTracking(env, at), { skipped: "no-founder" });
  db.insert("beta_sessions", {
    token_hash: "t1",
    owner_email: "Founder@Example.com",
    access_mode: "founder-override",
    created_at: at,
    last_seen_at: at,
    expires_at: "2027-01-01T00:00:00.000Z"
  });
  assert.deepEqual(await ensureOwnBrandTracking(env, at), { ownerEmail: "founder@example.com", created: true });
  const [site] = db.rows("SELECT * FROM ai_visibility_sites");
  assert.equal(site.target_host, "seofixkit.com");
  assert.equal(site.access_mode, "founder-override");
  assert.equal(site.next_run_at, at);
  assert.equal(JSON.parse(site.brand_json).name, "SEO Fix Kit");
  assert.equal(JSON.parse(site.prompts_json).length, OWN_BRAND.prompts.length);
  assert.deepEqual(
    JSON.parse(site.competitors_json).map((entry) => entry.host),
    ["semrush.com", "ahrefs.com", "screamingfrog.co.uk", "sitebulb.com", "seranking.com"]
  );
  await db.prepare("DELETE FROM ai_visibility_sites").run();
  assert.deepEqual(await ensureOwnBrandTracking(env, at), { skipped: "seeded" });
  assert.equal(db.rows("SELECT * FROM ai_visibility_sites").length, 0);
  assert.deepEqual(await ensureOwnBrandTracking({ ...env, OWN_BRAND_TRACKING: "off" }, at), { skipped: "off" });
});
