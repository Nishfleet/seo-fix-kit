import assert from "node:assert/strict";
import test from "node:test";
import { createBigCommerceAdapter, createMagentoAdapter } from "../shared/fix-apply/commerce.js";
import { applyFixes, previewFixes, rollbackFixes } from "../shared/fix-apply/engine.js";

const SITE = "https://acme-widgets.example";

let seed = 20261226;
const random = (limit) => (seed = (seed * 48271) % 2147483647) % limit;
const WORDS = ["Crème brûlée", "日本語の説明", 'say "hello"', "it's", "Tom &amp; Jerry", "a & b", "{{x}}", "😀"];
const phrase = (max = 12) => Array.from({ length: 1 + random(max) }, () => WORDS[random(WORDS.length)]).join(" ");
const stored = () => [undefined, "", `  ${phrase()}\n${phrase(2)} `][random(3)];

function bigcommerce() {
  const rows = {
    products: [{ id: 1, name: "Steel widget", custom_url: { url: "/steel-widget/" } }],
    categories: [{ id: 2, name: "Widgets", custom_url: { url: "/widgets/" } }],
    pages: [{ id: 3, name: "About", url: "/about/" }]
  };
  const state = { fail: null };
  const adapter = createBigCommerceAdapter({
    request: async (url, init = {}) => {
      const { pathname } = new URL(url);
      const [, kind, id] = /\/(products|categories|pages)(?:\/(\d+))?$/.exec(pathname) || [];
      if (!kind) return Response.json({ title: "no" }, { status: 404 });
      if (!id) return Response.json({ data: rows[kind], meta: { pagination: { total_pages: 1 } } });
      const row = rows[kind].find((each) => each.id === Number(id));
      if (init.method === "PUT") {
        const refused = state.fail?.(kind);
        if (refused) return refused;
        Object.assign(row, JSON.parse(init.body));
      }
      return Response.json({ data: row });
    }
  });
  const fields = [
    ["/steel-widget", rows.products[0], "page_title", "meta_description"],
    ["/widgets", rows.categories[0], "page_title", "meta_description"],
    ["/about", rows.pages[0], "meta_title", "meta_description"]
  ];
  return {
    state,
    adapter,
    connection: { meta: { storeHash: "abc12" }, credentials: { token: "t" } },
    seedValues() {
      for (const [, row, ...names] of fields) for (const name of names) row[name] = stored() || "";
    },
    urls: fields.map(([path]) => `${SITE}${path}`),
    snapshot: () => fields.map(([, row, ...names]) => names.map((name) => row[name] || ""))
  };
}

function magento() {
  const product = { sku: "SW 1", name: "Steel widget", custom_attributes: [] };
  const category = { id: 2, name: "Home", custom_attributes: [] };
  const page = { id: 3, title: "Home page", identifier: "home" };
  const state = { fail: null };
  const setAttributes = (row, next) => {
    for (const { attribute_code: code, value } of next) {
      row.custom_attributes = row.custom_attributes.filter((each) => each.attribute_code !== code);
      if (value !== "") row.custom_attributes.push({ attribute_code: code, value });
    }
  };
  const adapter = createMagentoAdapter({
    request: async (url, init = {}) => {
      const { pathname, searchParams } = new URL(url);
      const path = pathname.replace("/rest/V1", "");
      const wanted = searchParams.get("searchCriteria[filter_groups][0][filters][0][value]");
      if (path === "/store/storeConfigs")
        return Response.json([{ id: 1, code: "default", secure_base_url: `${SITE}/` }]);
      if (path === "/store/storeGroups") return Response.json([{ id: 1, default_store_id: 1 }]);
      if (path === "/store/websites") return Response.json([{ id: 1, code: "base", default_group_id: 1 }]);
      if (path === "/products") return Response.json({ items: wanted === "steel-widget" ? [product] : [] });
      if (path === "/categories/list") return Response.json({ items: wanted === "home" ? [category] : [] });
      if (path === "/cmsPage/search") return Response.json({ items: wanted === "home" ? [page] : [] });
      const body = init.method === "PUT" ? JSON.parse(init.body) : null;
      if (body) {
        const refused = state.fail?.(path);
        if (refused) return refused;
      }
      if (path === "/products/SW%201") {
        if (body) setAttributes(product, body.product.custom_attributes);
        return Response.json(product);
      }
      if (path === "/categories/2") {
        if (body) setAttributes(category, body.category.custom_attributes);
        return Response.json(category);
      }
      if (path === "/cmsPage/3") {
        if (body) Object.assign(page, body.page);
        return Response.json(page);
      }
      return Response.json({ message: "No such entity." }, { status: 404 });
    }
  });
  const read = (row, code) =>
    (row.custom_attributes ? row.custom_attributes.find((each) => each.attribute_code === code)?.value : row[code]) ||
    "";
  return {
    state,
    adapter,
    connection: { meta: { baseUrl: SITE }, credentials: { token: "t" } },
    seedValues() {
      for (const code of ["meta_title", "meta_description"]) {
        for (const row of [product, category]) {
          row.custom_attributes = row.custom_attributes.filter((each) => each.attribute_code !== code);
          const value = stored();
          if (value) row.custom_attributes.push({ attribute_code: code, value });
        }
        page[code] = stored() || "";
      }
    },
    urls: [`${SITE}/steel-widget.html`, `${SITE}/home.html`, `${SITE}/`],
    snapshot: () => [product, category, page].map((row) => [read(row, "meta_title"), read(row, "meta_description")])
  };
}

const opsFor = (urls) =>
  urls.flatMap((pageUrl) => [
    { pageUrl, key: "title", value: phrase(5) },
    { pageUrl, key: "description", value: phrase() }
  ]);

for (const [name, make] of [
  ["BigCommerce", bigcommerce],
  ["Magento", magento]
]) {
  test(`${name}: every kind of page applies what was previewed and undoes exactly`, async () => {
    for (let run = 0; run < 40; run += 1) {
      const shop = make();
      shop.seedValues();
      const before = shop.snapshot();
      const ops = opsFor(shop.urls);
      const preview = await previewFixes(shop.adapter, shop.connection, ops);
      assert.deepEqual(preview.unsupported, []);
      const result = await applyFixes(shop.adapter, shop.connection, ops, { expectedBefore: preview.rows });
      assert.equal(result.ok, true, result.error);
      for (const change of result.changes) assert.equal(change.requested, undefined);
      assert.deepEqual(
        shop.snapshot().flat(),
        preview.rows.map((row) => row.after)
      );
      const back = await rollbackFixes(shop.adapter, shop.connection, structuredClone(result.changes));
      assert.equal(back.ok, true, JSON.stringify(back.failed));
      assert.deepEqual(shop.snapshot(), before);
    }
  });

  test(`${name}: a write refused partway through a batch is reported and earlier pages are put back`, async () => {
    const shop = make();
    shop.seedValues();
    const before = shop.snapshot();
    let writes = 0;
    shop.state.fail = () => (++writes === 3 ? Response.json({ message: "refused" }, { status: 422 }) : null);
    const result = await applyFixes(shop.adapter, shop.connection, opsFor(shop.urls));
    assert.equal(result.ok, false);
    assert.equal(result.rolledBack, true);
    assert.deepEqual(shop.snapshot(), before);
  });

  test(`${name}: a customer's edit after preview or after apply is never overwritten`, async () => {
    const shop = make();
    const ops = opsFor(shop.urls.slice(0, 1));
    const preview = await previewFixes(shop.adapter, shop.connection, ops);
    const theirs = [{ pageUrl: shop.urls[0], key: "title", value: "Mine" }];
    assert.equal((await applyFixes(shop.adapter, shop.connection, theirs)).ok, true);
    const held = await applyFixes(shop.adapter, shop.connection, ops, { expectedBefore: preview.rows });
    assert.equal(held.code, "CMS_CHANGED_SINCE_PREVIEW");
    const result = await applyFixes(shop.adapter, shop.connection, ops);
    await applyFixes(shop.adapter, shop.connection, [{ ...theirs[0], value: "Mine again" }]);
    const back = await rollbackFixes(shop.adapter, shop.connection, result.changes);
    assert.equal(back.changedSince.length, 1);
    assert.equal(shop.snapshot()[0][0], "Mine again");
  });
}

test("Magento: the home page address is the CMS home page, not a category whose URL key is home", async () => {
  const shop = magento();
  const result = await applyFixes(shop.adapter, shop.connection, [
    { pageUrl: `${SITE}/`, key: "title", value: "Welcome" }
  ]);
  assert.equal(result.ok, true, result.error);
  assert.equal(result.changes[0].target.kind, "page");
  assert.deepEqual(shop.snapshot()[1], ["", ""]);
});
