import assert from "node:assert/strict";
import test from "node:test";
import { indexKey, LINK_GRAPH_MANIFEST_KEY } from "../shared/link-graph.js";
import { linkGraphReady, resetLinkGraphCache } from "../worker/lib/link-graph.js";
import { publicPlans } from "../worker/lib/plan-pricing.js";
import { pricingHtml } from "../worker/routes/pages.js";

const ROW = "Backlinks: authority score";

function bucket(objects) {
  return {
    async get(key) {
      if (!(key in objects)) return null;
      const value = objects[key];
      return { json: async () => value, arrayBuffer: async () => new ArrayBuffer(8) };
    }
  };
}

test("pricing lists backlinks only while the link graph is published", () => {
  const off = pricingHtml("https://seofixkit.com", publicPlans({}));
  assert.equal(off.includes(ROW), false);
  const on = pricingHtml("https://seofixkit.com", { ...publicPlans({}), backlinksOn: true });
  assert.equal(on.includes(ROW), true);
});

test("the link graph counts as ready only with a manifest and its index", async () => {
  resetLinkGraphCache();
  assert.equal(await linkGraphReady({ REPORTS: bucket({}) }), false);
  resetLinkGraphCache();
  const release = "cc-main-2026-may-jun-jul";
  const env = { REPORTS: bucket({ [LINK_GRAPH_MANIFEST_KEY]: { release }, [indexKey(release)]: true }) };
  assert.equal(await linkGraphReady(env), true);
  resetLinkGraphCache();
  assert.equal(await linkGraphReady({}), false);
});

test("a storage read that never answers counts as not ready", async () => {
  resetLinkGraphCache();
  const env = { REPORTS: { get: () => new Promise(() => {}) } };
  assert.equal(await linkGraphReady(env), false);
  resetLinkGraphCache();
});
