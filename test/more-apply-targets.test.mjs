import assert from "node:assert/strict";
import test from "node:test";
import { createBigCommerceAdapter, createMagentoAdapter } from "../shared/fix-apply/commerce.js";
import { applyFixes, rollbackFixes } from "../shared/fix-apply/engine.js";
import {
  createDatoCmsAdapter,
  createDudaAdapter,
  createPayloadAdapter,
  createStoryblokAdapter,
  createStrapiAdapter
} from "../shared/fix-apply/headless.js";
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
      if (pathname.endsWith("/store/storeConfigs"))
        return Response.json([
          { id: 1, code: "default", secure_base_url: `${SITE}/`, secure_base_link_url: `${SITE}/` }
        ]);
      if (pathname.endsWith("/store/storeGroups")) return Response.json([{ id: 1, default_store_id: 1 }]);
      if (pathname.endsWith("/store/websites")) return Response.json([{ id: 1, code: "base", default_group_id: 1 }]);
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

test("Payload and DatoCMS adapters write SEO fields, keep draft or publish state, and undo", async () => {
  const doc = { id: 42, slug: "steel-widget", title: "Steel widget", _status: "published", meta: { title: "Old" } };
  const patches = [];
  const payload = createPayloadAdapter({
    request: async (url, init = {}) => {
      const { pathname, searchParams } = new URL(url);
      assert.equal(init.headers.authorization, "editors API-Key pk");
      if (pathname === "/api/pages")
        return Response.json({ docs: searchParams.get("where[slug][equals]") === "steel-widget" ? [doc] : [] });
      if (init.method === "PATCH") {
        patches.push({ status: body(init)._status, draft: searchParams.get("draft") });
        doc.meta = body(init).meta;
      }
      return Response.json(doc);
    }
  });
  await roundTrip(
    payload,
    {
      meta: { baseUrl: "https://cms.example", collections: ["posts", "pages"], authCollection: "editors" },
      credentials: { token: "pk" }
    },
    () => ({ title: doc.meta.title || null, description: doc.meta.description || null })
  );
  assert.deepEqual(patches[0], { status: "published", draft: null }, "a published document stays published");

  const record = {
    id: "rec1",
    attributes: { slug: "steel-widget", seo: { "en-GB": { title: "Old", description: null, image: null } } },
    meta: { status: "published" }
  };
  const published = [];
  const dato = createDatoCmsAdapter({
    request: async (url, init = {}) => {
      const { pathname, searchParams, hostname } = new URL(url);
      assert.equal(hostname, "site-api.datocms.com");
      assert.equal(init.headers["x-api-version"], "3");
      if (pathname === "/items") {
        const hit =
          searchParams.get("filter[type]") === "m2" && searchParams.get("filter[fields][slug][eq]") === "steel-widget";
        return Response.json({ data: hit ? [record] : [] });
      }
      if (pathname.endsWith("/publish")) {
        published.push(record.id);
        record.meta.status = "published";
      } else if (init.method === "PUT") {
        record.attributes.seo = body(init).data.attributes.seo;
        record.meta.status = "updated";
      }
      return Response.json({ data: record });
    }
  });
  await roundTrip(
    dato,
    {
      meta: {
        locale: "en-GB",
        models: [
          { id: "m1", name: "Post", slug: "slug", seo: "seo", localized: true },
          { id: "m2", name: "Page", slug: "slug", seo: "seo", localized: true }
        ]
      },
      credentials: { token: "dt" }
    },
    () => ({
      title: record.attributes.seo["en-GB"].title || null,
      description: record.attributes.seo["en-GB"].description || null
    })
  );
  assert.ok(published.length >= 1, "a published record is published again after the edit");
  assert.equal(record.attributes.seo["en-GB"].image, null, "other SEO keys are kept");
});

test("BigCommerce finds products past the first 2,000, scans once per batch, and prefers the storefront route", async () => {
  const products = Array.from({ length: 3000 }, (_, index) => ({
    id: index + 1,
    name: `Widget ${index + 1}`,
    custom_url: { url: `/widget-${index + 1}/` },
    page_title: "",
    meta_description: ""
  }));
  const calls = [];
  let limited = false;
  const store = (routes) =>
    createBigCommerceAdapter({
      request: async (url, init = {}) => {
        const { hostname, pathname, searchParams } = new URL(url);
        calls.push(`${init.method || "GET"} ${hostname}${pathname}`);
        if (pathname.endsWith("/v3/storefront/api-token"))
          return Response.json({ title: "Standard tokens no longer work server to server" }, { status: 422 });
        if (pathname.endsWith("/v3/storefront/api-token-private")) {
          assert.deepEqual(body(init).scopes, ["Unauthenticated"]);
          assert.equal(body(init).channel_id, 1);
          return routes
            ? Response.json({ data: { token: "sf-token" } })
            : Response.json({ title: "Missing scope" }, { status: 403 });
        }
        if (pathname.endsWith("/v3/sites"))
          return Response.json({ data: [{ channel_id: 1, url: "https://other.example" }] });
        if (hostname === "store-abc12.mybigcommerce.com") {
          assert.equal(init.headers.authorization, "Bearer sf-token");
          const { path } = body(init).variables;
          const match = products.find((row) => row.custom_url.url === path);
          return Response.json({
            data: {
              site: { route: { node: match ? { __typename: "Product", entityId: match.id, name: match.name } : null } }
            }
          });
        }
        if (pathname.endsWith("/catalog/products")) {
          const page = Number(searchParams.get("page"));
          if (page === 3 && !limited) {
            limited = true;
            return new Response("{}", { status: 429, headers: { "x-rate-limit-time-reset-ms": "5" } });
          }
          return Response.json({
            data: products.slice((page - 1) * 250, page * 250),
            meta: { pagination: { total_pages: 12 } }
          });
        }
        const one = pathname.match(/\/catalog\/products\/(\d+)$/);
        if (one) {
          const row = products[Number(one[1]) - 1];
          if (init.method === "PUT") Object.assign(row, body(init));
          return Response.json({ data: row });
        }
        return Response.json({ data: [], meta: { pagination: { total_pages: 1 } } });
      }
    });
  const connection = { meta: { storeHash: "abc12" }, credentials: { token: "bc-token" } };
  const ops = [2500, 2999].map((n) => ({ pageUrl: `${SITE}/widget-${n}/`, key: "title", value: `Widget ${n} | Acme` }));

  const result = await applyFixes(store(false), connection, ops);
  assert.equal(result.ok, true, result.error);
  assert.equal(products[2499].page_title, "Widget 2500 | Acme");
  assert.equal(products[2998].page_title, "Widget 2999 | Acme");
  assert.equal(
    calls.filter((call) => call.endsWith("/catalog/products")).length,
    13,
    "without the storefront scope the catalogue is listed once for the whole batch, plus one retry after a 429"
  );
  assert.ok(limited, "a rate-limited page is retried after the reset time");
  assert.equal(
    calls.filter((call) => call.endsWith("/v3/storefront/api-token-private")).length,
    1,
    "a refused storefront token is asked for once per batch, not once per URL"
  );
  assert.equal(calls.filter((call) => call.endsWith("/v3/storefront/api-token")).length, 0, "no standard token");

  calls.length = 0;
  const early = await store(false).resolve(connection, `${SITE}/widget-120/`);
  assert.equal(early.ok, true);
  assert.equal(
    calls.filter((call) => call.endsWith("/catalog/products")).length,
    1,
    "the scan stops at the page that holds the URL"
  );

  calls.length = 0;
  const routed = await applyFixes(store(true), connection, [
    { pageUrl: `${SITE}/widget-2750/`, key: "description", value: "Found by its route." }
  ]);
  assert.equal(routed.ok, true, routed.error);
  assert.equal(products[2749].meta_description, "Found by its route.");
  assert.equal(calls.filter((call) => call.endsWith("/catalog/products")).length, 0, "the route answers in one call");

  const missing = await store(false).resolve(connection, `${SITE}/no-such-widget/`);
  assert.equal(missing.ok, false);
  assert.match(missing.reason, /couldn't match this URL/);
});

test("Magento refuses a URL key that more than one category or CMS page shares instead of writing to the first", async () => {
  const writes = [];
  const magento = createMagentoAdapter({
    request: async (url, init = {}) => {
      const { pathname, searchParams } = new URL(url);
      const searched = Object.values(Object.fromEntries(searchParams));
      if (init.method && init.method !== "GET") writes.push(`${init.method} ${pathname}`);
      if (pathname.endsWith("/store/storeConfigs"))
        return Response.json([
          { id: 1, code: "default", secure_base_url: `${SITE}/`, secure_base_link_url: `${SITE}/` }
        ]);
      if (pathname.endsWith("/store/storeGroups")) return Response.json([{ id: 1, default_store_id: 1 }]);
      if (pathname.endsWith("/store/websites")) return Response.json([{ id: 1, code: "base", default_group_id: 1 }]);
      if (pathname.endsWith("/categories/list") && searched.includes("tops"))
        return Response.json({
          items: [
            { id: 11, name: "Tops (Men)" },
            { id: 21, name: "Tops (Women)" }
          ]
        });
      if (pathname.endsWith("/cmsPage/search"))
        return Response.json({
          items: [
            { id: 4, title: "A propos", identifier: "about-us" },
            { id: 2, title: "About us", identifier: "about-us" }
          ]
        });
      return Response.json({ items: [] });
    }
  });
  const connection = { id: "mg-dupes", meta: { baseUrl: SITE }, credentials: { token: "m" } };
  const tops = await magento.resolve(connection, `${SITE}/women/tops.html`);
  assert.equal(tops.ok, false);
  assert.match(tops.reason, /More than one Magento category has the URL key "tops"/);
  const about = await magento.resolve(connection, `${SITE}/about-us`);
  assert.equal(about.ok, false);
  assert.match(about.reason, /More than one Magento CMS page has the URL key "about-us"/);
  const result = await applyFixes(magento, connection, [
    { pageUrl: `${SITE}/women/tops.html`, key: "title", value: "Women's tops | Acme" }
  ]);
  assert.equal(result.changes?.length || 0, 0);
  assert.deepEqual(writes, []);
});
