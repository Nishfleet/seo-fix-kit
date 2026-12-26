import assert from "node:assert/strict";
import test from "node:test";
import { applyFixes, previewFixes, rollbackFixes } from "../shared/fix-apply/engine.js";
import { createShopifyAdapter } from "../shared/fix-apply/shopify.js";

const SHOP = "https://acme-widgets.example";
const CONNECTION = {
  siteHost: "acme-widgets.example",
  meta: { shop: "acme.myshopify.com" },
  credentials: { accessToken: "t" }
};
const TITLE = "global.title_tag";

/** @description A fake store whose metafields carry digests and refuse a stale one, writing all or nothing. */
function store() {
  const state = { metafields: {}, redirects: [], alt: "old", beforeSet: null, beforeCreate: null, sent: [] };
  const digestOf = (name) => (state.metafields[name] ? `d:${state.metafields[name].value}` : null);
  const request = async (url, init) => {
    const { query, variables: v } = JSON.parse(init.body);
    const answer = (data) => Response.json({ data });
    if (/productByIdentifier/.test(query)) return answer({ item: { id: "gid://shopify/Product/1", title: "Widget" } });
    if (/HasMetafields/.test(query)) {
      const node = {};
      for (const [, alias, ns, key] of query.matchAll(/(f\d+): metafield\(namespace: "([^"]+)", key: "([^"]+)"\)/g)) {
        const found = state.metafields[`${ns}.${key}`];
        node[alias] = found ? { ...found, compareDigest: digestOf(`${ns}.${key}`) } : null;
      }
      return answer({ node });
    }
    if (/metafieldsSet/.test(query)) {
      state.beforeSet?.();
      state.beforeSet = null;
      state.sent.push(v.metafields);
      const names = v.metafields.map((m) => `${m.namespace}.${m.key}`);
      if (v.metafields.some((m, i) => "compareDigest" in m && m.compareDigest !== digestOf(names[i])))
        return answer({ metafieldsSet: { userErrors: [{ message: "stale", code: "STALE_OBJECT" }] } });
      v.metafields.forEach((m, i) => (state.metafields[names[i]] = { value: m.value, type: m.type }));
      const metafields = v.metafields.map((m, i) => ({
        namespace: m.namespace,
        key: m.key,
        compareDigest: digestOf(names[i])
      }));
      return answer({ metafieldsSet: { metafields, userErrors: [] } });
    }
    if (/metafieldsDelete/.test(query)) {
      for (const m of v.metafields) delete state.metafields[`${m.namespace}.${m.key}`];
      return answer({ metafieldsDelete: { userErrors: [] } });
    }
    if (/media\(first/.test(query))
      return answer({
        node: {
          media: { nodes: [{ id: "m1", alt: state.alt, image: { url: "https://cdn.shopify.com/s/files/a.jpg" } }] }
        }
      });
    if (/fileUpdate/.test(query)) {
      state.alt = v.files[0].alt;
      return answer({ fileUpdate: { userErrors: [] } });
    }
    if (/urlRedirects\(/.test(query)) return answer({ urlRedirects: { nodes: state.redirects } });
    if (/urlRedirectCreate/.test(query)) {
      state.beforeCreate?.();
      state.beforeCreate = null;
      if (state.redirects.some((item) => item.path === v.urlRedirect.path))
        return answer({ result: { userErrors: [{ message: "Path has already been taken" }] } });
      state.redirects.push({ id: "r1", ...v.urlRedirect });
      return answer({ result: { userErrors: [] } });
    }
    if (/urlRedirectDelete/.test(query)) {
      state.redirects = state.redirects.filter((item) => item.id !== v.id);
      return answer({ result: { userErrors: [] } });
    }
    throw new Error(`unexpected query ${query}`);
  };
  return { state, adapter: createShopifyAdapter({ request }) };
}

const op = (key, value, path = "/products/widget") => ({ pageUrl: `${SHOP}${path}`, key, value });
const theirs = { value: "Mine", type: "single_line_text_field" };

test("Shopify: an edit made between our read and our write is kept, and nothing else on the page is written", async () => {
  for (const before of [undefined, { value: "Old", type: "single_line_text_field" }]) {
    const { state, adapter } = store();
    if (before) state.metafields[TITLE] = before;
    state.beforeSet = () => (state.metafields[TITLE] = { ...theirs });
    const result = await applyFixes(adapter, CONNECTION, [
      op("title", "New"),
      op("description", "About"),
      op("alt:https://cdn.shopify.com/s/files/a.jpg", "new alt")
    ]);
    assert.equal(result.code, "CMS_CHANGED_SINCE_PREVIEW", result.error);
    assert.deepEqual(state.metafields, { [TITLE]: theirs });
    assert.equal(state.alt, "old");
  }
});

test("Shopify: an edit made while undo writes is kept and reported", async () => {
  const { state, adapter } = store();
  state.metafields[TITLE] = { value: "Old", type: "single_line_text_field" };
  const applied = await applyFixes(adapter, CONNECTION, [op("title", "New")]);
  state.beforeSet = () => (state.metafields[TITLE] = { ...theirs });
  const back = await rollbackFixes(adapter, CONNECTION, structuredClone(applied.changes));
  assert.equal(back.ok, false);
  assert.match(back.failed[0].error, /while we were undoing/);
  assert.equal(state.metafields[TITLE].value, "Mine");
});

test("Shopify: two addresses of one product don't refuse each other", async () => {
  const { state, adapter } = store();
  const ops = [op("title", "New"), op("title", "New", "/collections/all/products/widget")];
  const preview = await previewFixes(adapter, CONNECTION, ops);
  const applied = await applyFixes(adapter, CONNECTION, ops, { expectedBefore: preview.rows });
  assert.equal(applied.ok, true, applied.error);
  assert.equal(state.sent.length, 2);
  const back = await rollbackFixes(adapter, CONNECTION, structuredClone(applied.changes));
  assert.equal(back.ok, true, JSON.stringify(back.failed));
  assert.deepEqual(state.metafields, {});
});

test("Shopify: a redirect the customer added after our read is not replaced or removed", async () => {
  const { state, adapter } = store();
  const mine = { id: "c1", path: "/old", target: "/theirs" };
  state.beforeCreate = () => state.redirects.push(mine);
  const result = await applyFixes(adapter, CONNECTION, [op("redirect", `${SHOP}/new`, "/old")]);
  assert.equal(result.code, "CMS_CHANGED_SINCE_PREVIEW", result.error);
  assert.deepEqual(state.redirects, [mine]);
});
