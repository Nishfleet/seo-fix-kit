import assert from "node:assert/strict";
import test from "node:test";
import { createBigCommerceAdapter, createMagentoAdapter } from "../shared/fix-apply/commerce.js";
import { applyFixes, rollbackFixes } from "../shared/fix-apply/engine.js";
import { createDudaAdapter, createStoryblokAdapter, createStrapiAdapter } from "../shared/fix-apply/headless.js";
import { detectSitePlatform, guidedSteps } from "../shared/fix-apply/site-tools.js";

const SITE = "https://acme-widgets.example";
const OPS = [
  { pageUrl: `${SITE}/steel-widget`, key: "title", value: "Steel widget | Acme" },
  { pageUrl: `${SITE}/steel-widget`, key: "description", value: "Rust-proof steel widgets, shipped in two days." }
];
const body = (init) => JSON.parse(init.body);

async function roundTrip(adapter, connection, read) {
  const before = read();
  const result = await applyFixes(adapter, connection, OPS);
  assert.equal(result.ok, true, result.error);
  assert.deepEqual(read(), { title: OPS[0].value, description: OPS[1].value }, `${adapter.label} wrote both fields`);
  const back = await rollbackFixes(adapter, connection, result.changes);
  assert.equal(back.ok, true, back.error);
  assert.deepEqual(read(), before, `${adapter.label} undo restores the old values`);
}

test("BigCommerce and Magento adapters find the product by URL, write meta fields and undo", async () => {
  const product = {
    id: 7,
    name: "Steel widget",
    custom_url: { url: "/steel-widget/" },
    page_title: "Old",
    meta_description: ""
  };
  const bigcommerce = createBigCommerceAdapter({
    request: async (url, init = {}) => {
      const { pathname } = new URL(url);
      assert.equal(init.headers["x-auth-token"], "bc-token");
      if (pathname.endsWith("/catalog/products"))
        return Response.json({ data: [product], meta: { pagination: { total_pages: 1 } } });
      if (pathname.endsWith("/catalog/products/7")) {
        if (init.method === "PUT") Object.assign(product, body(init));
        return Response.json({ data: product });
      }
      return Response.json({ data: [], meta: { pagination: { total_pages: 1 } } });
    }
  });
  await roundTrip(bigcommerce, { meta: { storeHash: "abc12" }, credentials: { token: "bc-token" } }, () => ({
    title: product.page_title || null,
    description: product.meta_description || null
  }));

  const item = {
    sku: "SW-1",
    name: "Steel widget",
    custom_attributes: [{ attribute_code: "meta_title", value: "Old" }]
  };
  const attr = (code) => item.custom_attributes.find((entry) => entry.attribute_code === code)?.value || null;
  const magento = createMagentoAdapter({
    request: async (url, init = {}) => {
      const { pathname, searchParams } = new URL(url);
      if (pathname.endsWith("/V1/products"))
        return Response.json({
          items: Object.values(Object.fromEntries(searchParams)).includes("steel-widget") ? [item] : []
        });
      if (pathname.endsWith("/V1/products/SW-1")) {
        if (init.method === "PUT")
          for (const next of body(init).product.custom_attributes) {
            item.custom_attributes = item.custom_attributes.filter(
              (entry) => entry.attribute_code !== next.attribute_code
            );
            item.custom_attributes.push(next);
          }
        return Response.json(item);
      }
      return Response.json({ items: [] });
    }
  });
  await roundTrip(magento, { meta: { baseUrl: SITE }, credentials: { token: "m" } }, () => ({
    title: attr("meta_title"),
    description: attr("meta_description")
  }));
});

test("Strapi, Storyblok and Duda adapters write the SEO component or page SEO and undo", async () => {
  const entry = {
    documentId: "doc1",
    title: "Steel widget",
    seo: { id: 3, metaTitle: "Old", metaDescription: "Old desc" }
  };
  const strapi = createStrapiAdapter({
    request: async (url, init = {}) => {
      const { pathname, searchParams } = new URL(url);
      if (pathname === "/api/articles")
        return Response.json({ data: searchParams.get("filters[slug][$eq]") === "steel-widget" ? [entry] : [] });
      if (init.method === "PUT") {
        assert.equal("id" in body(init).data.seo, false, "the component id is not sent back");
        entry.seo = { id: 4, ...body(init).data.seo };
      }
      return Response.json({ data: entry });
    }
  });
  await roundTrip(
    strapi,
    { meta: { baseUrl: "https://cms.example", collections: ["pages", "articles"] }, credentials: { token: "s" } },
    () => ({
      title: entry.seo.metaTitle || null,
      description: entry.seo.metaDescription || null
    })
  );

  const story = {
    id: 99,
    name: "Steel widget",
    published: true,
    unpublished_changes: false,
    content: { component: "page", seo: { title: "Old", description: "" } }
  };
  const publishes = [];
  const storyblok = createStoryblokAdapter({
    request: async (url, init = {}) => {
      const { pathname, searchParams, hostname } = new URL(url);
      assert.equal(hostname, "api-us.storyblok.com");
      if (pathname.endsWith("/stories"))
        return Response.json({ stories: searchParams.get("with_slug") === "steel-widget" ? [story] : [] });
      if (init.method === "PUT") {
        story.content = body(init).story.content;
        publishes.push(body(init).publish);
      }
      return Response.json({ story });
    }
  });
  await roundTrip(storyblok, { meta: { spaceId: "123", region: "us" }, credentials: { token: "sb" } }, () => ({
    title: story.content.seo.title || null,
    description: story.content.seo.description || null
  }));
  assert.deepEqual(publishes.slice(0, 1), [1], "a published story with no pending edits is republished");

  const page = { uuid: "p1", path: "steel-widget", title: "Steel widget", seo: { title: "Old" } };
  const duda = createDudaAdapter({
    request: async (url, init = {}) => {
      const { pathname } = new URL(url);
      assert.match(init.headers.authorization, /^Basic /);
      if (pathname.endsWith("/pages")) return Response.json({ results: [page] });
      if (init.method === "PATCH") page.seo = body(init).seo;
      return Response.json(page);
    }
  });
  await roundTrip(duda, { meta: { siteName: "a1b2c3" }, credentials: { user: "u", password: "p" } }, () => ({
    title: page.seo.title || null,
    description: page.seo.description || null
  }));
});

test("Framer sites get guided steps", () => {
  assert.equal(
    detectSitePlatform({ pages: [{ static: { images: [{ src: "https://framerusercontent.com/images/a.png" }] } }] }),
    "framer"
  );
  const [page] = guidedSteps("framer", OPS);
  assert.ok(page.steps.some((step) => step.includes('"Title" to: Steel widget | Acme')));
});
