import assert from "node:assert/strict";
import test from "node:test";
import { edgeSnippetScript, edgeWorkerScript } from "../shared/fix-apply/edge.js";
import { applyFixes, previewFixes, rollbackFixes, verifyLive } from "../shared/fix-apply/engine.js";
import { createShopifyAdapter, shopifyPathTarget } from "../shared/fix-apply/shopify.js";
import { createWixAdapter } from "../shared/fix-apply/wix.js";
import { createMagentoAdapter } from "../shared/fix-apply/commerce.js";
import { createContentfulAdapter } from "../shared/fix-apply/contentful.js";
import { createGhostAdapter } from "../shared/fix-apply/ghost.js";
import { createDatoCmsAdapter, createPayloadAdapter, createStrapiAdapter } from "../shared/fix-apply/headless.js";
import { translatedLocale } from "../shared/fix-apply/locale.js";
import { createSanityAdapter } from "../shared/fix-apply/sanity.js";
import { liveFieldMatches, readHeadFields, validateOp } from "../shared/fix-apply/ops.js";
import { suggestedSiteOps } from "../shared/fix-apply/site-tools.js";
import {
  WEBFLOW_JSONLD_ATTR,
  createWebflowAdapter,
  mergeWebflowSchema,
  ourWebflowSchema,
  splitWebflowSchema,
  webflowFieldNote
} from "../shared/fix-apply/webflow.js";
import { schemaVocabProblems } from "../shared/schema-vocab-rules.js";
import { connectorOlderThan, createWordPressAdapter } from "../shared/fix-apply/wordpress.js";
import { WORDPRESS_PLUGIN_PHP } from "../shared/fix-apply/wordpress-plugin.js";
import { fakeWordPress } from "./support/fake-wordpress.mjs";

const SITE = "https://acme-widgets.example";
const WP = {
  meta: { restRoot: `${SITE}/wp-json/`, pluginInstalled: true },
  credentials: { userLogin: "editor", appPassword: "abcd efgh ijkl" }
};
const valid = (op) => {
  const checked = validateOp(op, "acme-widgets.example");
  assert.equal(checked.ok, true, checked.error);
  return checked.op;
};

test("WordPress: noindex goes into the page's SEO fields and a redirect on a gone page into the plugin, both undo", async () => {
  const wp = fakeWordPress(SITE);
  const adapter = createWordPressAdapter({ request: wp.handle });
  const ops = [
    valid({ pageUrl: `${SITE}/about`, key: "robots", value: "NOINDEX" }),
    valid({ pageUrl: `${SITE}/old-about-us`, key: "redirect", value: `${SITE}/about` })
  ];
  assert.equal(ops[0].value, "noindex, follow");
  const result = await applyFixes(adapter, WP, ops);
  assert.equal(result.ok, true, result.error);
  assert.equal(wp.posts[12].fields.robots, "noindex, follow");
  assert.deepEqual(wp.site.redirects["/old-about-us"], { to: `${SITE}/about`, code: 301 });
  const verified = await verifyLive(
    async () => "<html><head></head></html>",
    result.changes.filter((c) => c.key === "redirect"),
    {
      redirectTarget: async (url) => (url.endsWith("/old-about-us") ? `${SITE}/about` : "")
    }
  );
  assert.equal(verified.ok, true, JSON.stringify(verified.results));
  const back = await rollbackFixes(adapter, WP, result.changes);
  assert.equal(back.ok, true, back.error);
  assert.equal(wp.posts[12].fields.robots, undefined);
  assert.equal(wp.site.redirects["/old-about-us"], undefined);
});

test("robots and redirect values are checked, read back from live HTML, and served by the edge worker", () => {
  assert.equal(validateOp({ pageUrl: `${SITE}/a`, key: "robots", value: "noarchive" }).ok, false);
  assert.equal(validateOp({ pageUrl: `${SITE}/a`, key: "redirect", value: "https://evil.example/" }).ok, false);
  assert.equal(validateOp({ pageUrl: `${SITE}/a`, key: "redirect", value: `${SITE}/a` }).ok, false);
  assert.equal(valid({ pageUrl: `${SITE}/a`, key: "robots", value: "none" }).value, "noindex, nofollow");
  const live = readHeadFields(
    `<head><meta name="robots" content="noindex,follow"><script ${WEBFLOW_JSONLD_ATTR}="{&quot;@type&quot;:&quot;Organization&quot;}"></script></head>`,
    `${SITE}/a`
  );
  assert.equal(live.robots, "noindex,follow");
  assert.deepEqual(live.jsonLdBlocks, [{ "@type": "Organization" }]);
  const ops = [
    { pageUrl: `${SITE}/old`, key: "redirect", value: `${SITE}/new` },
    { pageUrl: `${SITE}/search`, key: "robots", value: "noindex, follow" }
  ];
  const worker = edgeWorkerScript(ops, { siteHost: "acme-widgets.example" });
  assert.match(worker, /status: 301,\s*headers: \{ location: fields\.redirect/);
  assert.match(worker, /robots: \["name", "robots"\]/);
  assert.match(edgeSnippetScript(ops, { siteHost: "acme-widgets.example" }), /\["robots", "name"\]/);
});

test("suggested fixes: broken internal links get a redirect to the closest page, search and filter pages get noindex", () => {
  const ops = suggestedSiteOps({
    pages: [
      {
        url: `${SITE}/`,
        ok: true,
        status: 200,
        linkChecks: [
          { kind: "internal", url: `${SITE}/widgets-steel.html`, status: 404 },
          { kind: "internal", url: `${SITE}/zzz`, status: 404 },
          { kind: "external", url: "https://other.example/x", status: 404 }
        ]
      },
      { url: `${SITE}/widgets/steel`, ok: true, status: 200 },
      { url: `${SITE}/?s=widgets`, ok: true, status: 200 },
      { url: `${SITE}/tag/steel/page/3`, ok: true, status: 200, indexability: { indexable: false } }
    ]
  });
  assert.deepEqual(
    ops.map((op) => [op.key, op.pageUrl, op.value]),
    [
      ["redirect", `${SITE}/widgets-steel.html`, `${SITE}/widgets/steel`],
      ["robots", `${SITE}/?s=widgets`, "noindex, follow"]
    ]
  );
});

test("Webflow: without the schema markup API, structured data goes onto the page as a registered script and keeps the app's other scripts", async () => {
  const state = { registered: [], scripts: [{ id: "other", location: "footer", version: "2.0.0" }], calls: [] };
  const adapter = createWebflowAdapter({
    request: async (url, init = {}) => {
      const { pathname } = new URL(url);
      const method = init.method || "GET";
      state.calls.push(`${method} ${pathname}`);
      if (pathname === "/beta/pages/p1/schema-markup") return Response.json({ message: "Not found" }, { status: 404 });
      if (pathname === "/v2/sites/site1/pages")
        return Response.json({ pages: [{ id: "p1", publishedPath: "/about", title: "About" }] });
      if (pathname === "/v2/sites/site1/registered_scripts")
        return Response.json({ registeredScripts: state.registered });
      if (pathname === "/v2/sites/site1/registered_scripts/inline") {
        const body = JSON.parse(init.body);
        assert.ok(body.sourceCode.length <= 2000);
        const made = { id: "seofixkitjsonld", displayName: body.displayName, version: body.version };
        state.registered.push(made);
        return Response.json(made);
      }
      if (pathname === "/v2/pages/p1/custom_code") {
        if (method === "PUT") state.scripts = JSON.parse(init.body).scripts;
        return Response.json({ scripts: state.scripts });
      }
      return Response.json({ seo: {}, openGraph: {} });
    }
  });
  const connection = { id: "c1", meta: { siteId: "site1" }, credentials: { accessToken: "t" } };
  const op = valid({ pageUrl: `${SITE}/about`, key: "jsonLd", value: '{"@type":"AboutPage","name":"About"}' });
  const result = await applyFixes(adapter, connection, [op]);
  assert.equal(result.ok, true, result.error);
  const ours = state.scripts.find((item) => item.id === "seofixkitjsonld");
  assert.equal(JSON.parse(ours.attributes[WEBFLOW_JSONLD_ATTR]).name, "About");
  assert.ok(
    state.scripts.some((item) => item.id === "other"),
    "other scripts stay on the page"
  );
  const back = await rollbackFixes(adapter, connection, result.changes);
  assert.equal(back.ok, true, back.error);
  assert.deepEqual(
    state.scripts.map((item) => item.id),
    ["other"]
  );
  assert.equal(state.calls.filter((call) => call.endsWith("/inline")).length, 1, "the script is registered once");
});

test("Webflow: structured data is merged into the page's own schema markup, keeps the owner's schema, and undo restores it", async () => {
  const article = { "@type": "Article", headline: "Owner's article" };
  const state = {
    schema: { "@context": "https://schema.org", ...article },
    puts: [],
    scripts: [
      { id: "other", location: "footer", version: "2.0.0" },
      {
        id: "seofixkitjsonld",
        location: "header",
        version: "1.0.0",
        attributes: { [WEBFLOW_JSONLD_ATTR]: '{"@context":"https://schema.org","@type":"Thing"}' }
      }
    ],
    calls: []
  };
  const adapter = createWebflowAdapter({
    request: async (url, init = {}) => {
      const { pathname } = new URL(url);
      const method = init.method || "GET";
      state.calls.push(`${method} ${pathname}`);
      if (pathname === "/beta/pages/p1/schema-markup") {
        if (method === "PUT") {
          state.schema = JSON.parse(init.body).jsonLdSchema;
          state.puts.push(state.schema);
        }
        return Response.json({ id: "p1", jsonLdSchema: state.schema, rawJsonLdSchema: null, isInherited: false });
      }
      if (pathname === "/v2/sites/site1/pages")
        return Response.json({ pages: [{ id: "p1", publishedPath: "/about", title: "About" }] });
      if (pathname === "/v2/sites/site1/registered_scripts")
        return Response.json({
          registeredScripts: [{ id: "seofixkitjsonld", displayName: "SEOFixKitJsonLd", version: "1.0.0" }]
        });
      if (pathname === "/v2/pages/p1/custom_code") {
        if (method === "PUT") state.scripts = JSON.parse(init.body).scripts;
        return Response.json({ scripts: state.scripts });
      }
      return Response.json({ seo: {}, openGraph: {} });
    }
  });
  const connection = { id: "c1", meta: { siteId: "site1" }, credentials: { accessToken: "t" } };
  const resolved = await adapter.resolve(connection, `${SITE}/about`);
  assert.deepEqual(
    await adapter.read(connection, resolved.target, ["jsonLd"]),
    { jsonLd: '{"@context":"https://schema.org","@type":"Thing"}' },
    "the owner's schema is not read as ours; our earlier script copy is"
  );
  const value = '{"@context":"https://schema.org","@type":"BreadcrumbList","name":"Trail"}';
  const result = await applyFixes(adapter, connection, [valid({ pageUrl: `${SITE}/about`, key: "jsonLd", value })]);
  assert.equal(result.ok, true, result.error);
  assert.equal(result.changes[0].requested, undefined, "the stored value reads back exactly as written");
  assert.deepEqual(state.schema, {
    "@context": "https://schema.org",
    "@graph": [article, { "@type": "BreadcrumbList", name: "Trail", "@index": "seofixkit" }]
  });
  assert.deepEqual(
    state.scripts.map((item) => item.id),
    ["other"],
    "the earlier script copy is taken off the page"
  );
  assert.ok(!state.calls.some((call) => call.endsWith("/inline")), "no script is registered");
  assert.deepEqual(await adapter.read(connection, resolved.target, ["jsonLd"]), { jsonLd: value });

  const back = await rollbackFixes(adapter, connection, result.changes);
  assert.equal(back.ok, true, back.error);
  assert.deepEqual(state.schema["@graph"], [article, { "@type": "Thing", "@index": "seofixkit" }]);

  await adapter.write(connection, resolved.target, { jsonLd: null });
  assert.deepEqual(state.schema, { "@context": "https://schema.org", ...article }, "only the owner's schema is left");
  const puts = state.puts.length;
  await adapter.write(connection, resolved.target, { jsonLd: null });
  assert.equal(state.puts.length, puts, "nothing of ours to clear, so the owner's value isn't rewritten");

  state.schema = null;
  await adapter.write(connection, resolved.target, { jsonLd: value });
  assert.deepEqual(state.schema, {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    name: "Trail",
    "@index": "seofixkit"
  });
  assert.deepEqual(await adapter.read(connection, resolved.target, ["jsonLd"]), { jsonLd: value });
});

test("Webflow: our graph keeps its own context when the owner's differs, and a multi-block raw value falls back to the script", async () => {
  const split = splitWebflowSchema({
    jsonLdSchema: { "@context": "http://schema.org/", "@type": "Product", name: "Mug" }
  });
  const ours = '{"@context":"https://schema.org","@graph":[{"@type":"Organization","name":"A"}]}';
  const merged = mergeWebflowSchema(split, ours);
  assert.equal(merged["@context"], "http://schema.org/");
  assert.equal(merged["@graph"][1]["@context"], "https://schema.org");
  assert.equal(ourWebflowSchema(splitWebflowSchema({ jsonLdSchema: merged })), ours);
  assert.deepEqual(
    schemaVocabProblems([JSON.stringify(merged)]),
    [],
    "the tag is a JSON-LD keyword, so schema checks ignore it"
  );
  const raw = splitWebflowSchema({ jsonLdSchema: null, rawJsonLdSchema: "<script>{}</script><script>{}</script>" });
  assert.ok(raw.raw);
});

test("Webflow: a CMS item page is resolved by its template prefix, its SEO fields are written and published, and undo restores them", async () => {
  const image = "https://cdn.prod.website-files.com/site1/hero.png";
  const item = {
    id: "i1",
    isArchived: false,
    fieldData: {
      name: "Steel widgets",
      slug: "steel-widgets",
      "seo-title": "Old title",
      "summary-text": "",
      "main-image": { fileId: "f1", url: image, alt: "" }
    }
  };
  const state = { calls: [], published: [] };
  const adapter = createWebflowAdapter({
    request: async (url, init = {}) => {
      const { pathname, searchParams } = new URL(url);
      const method = init.method || "GET";
      state.calls.push(`${method} ${pathname}`);
      if (pathname === "/v2/sites/site1/pages")
        return Response.json({
          pages: [
            { id: "p1", publishedPath: "/about", title: "About" },
            { id: "t1", publishedPath: "/blog/detail_post", collectionId: "c-blog", title: "Post template" }
          ]
        });
      if (pathname === "/v2/sites/site1/collections")
        return Response.json({ collections: [{ id: "c-blog", displayName: "Blog Posts", slug: "post" }] });
      if (pathname === "/v2/collections/c-blog")
        return Response.json({
          fields: [
            { slug: "name", displayName: "Name", type: "PlainText" },
            { slug: "seo-title", displayName: "SEO Title", type: "PlainText" },
            { slug: "summary-text", displayName: "Meta Description", type: "PlainText" },
            { slug: "main-image", displayName: "Main Image", type: "Image" }
          ]
        });
      if (pathname === "/v2/collections/c-blog/items")
        return Response.json({ items: searchParams.get("slug") === item.fieldData.slug ? [item] : [] });
      if (pathname === "/v2/collections/c-blog/items/i1") {
        if (method === "PATCH") Object.assign(item.fieldData, JSON.parse(init.body).fieldData);
        return Response.json(item);
      }
      if (pathname === "/v2/collections/c-blog/items/publish") {
        state.published.push(JSON.parse(init.body).itemIds);
        return Response.json({ publishedItemIds: ["i1"] });
      }
      return Response.json({}, { status: 404 });
    }
  });
  const connection = { id: "c1", meta: { siteId: "site1" }, credentials: { accessToken: "t" } };
  const pageUrl = `${SITE}/blog/steel-widgets`;
  const resolved = await adapter.resolve(connection, pageUrl);
  assert.equal(resolved.target.kind, "cms-item");
  assert.equal(resolved.target.fields.description.slug, "summary-text");
  assert.ok(!resolved.target.keys.includes("og:image"), "a plain image field is not taken for the share image");
  assert.equal(webflowFieldNote(resolved.target, "title"), "CMS field: SEO Title");
  assert.equal(webflowFieldNote(resolved.target, `alt:${image}`), "CMS field: Main Image");

  const ops = [
    valid({ pageUrl, key: "title", value: "Steel widgets that last | Acme" }),
    valid({ pageUrl, key: "description", value: "Rust-proof steel widgets." }),
    valid({ pageUrl, key: `alt:${image}`, value: "A steel widget" })
  ];
  const result = await applyFixes(adapter, connection, ops, { publish: true });
  assert.equal(result.ok, true, result.error);
  assert.equal(item.fieldData["seo-title"], "Steel widgets that last | Acme");
  assert.equal(item.fieldData["summary-text"], "Rust-proof steel widgets.");
  assert.deepEqual(item.fieldData["main-image"], { fileId: "f1", url: image, alt: "A steel widget" });
  assert.deepEqual(state.published, [["i1"]]);
  assert.ok(!state.calls.includes("POST /v2/sites/site1/publish"), "a CMS-only change does not publish the whole site");

  const back = await rollbackFixes(adapter, connection, result.changes, { publish: true });
  assert.equal(back.ok, true, back.error);
  assert.equal(item.fieldData["seo-title"], "Old title");
  assert.equal(item.fieldData["main-image"].alt, "");
  assert.equal((await adapter.resolve(connection, `${SITE}/blog/no-such-post`)).ok, false);
});

test("a Webflow schema fix merged into the owner's graph and tagged counts as live", () => {
  const ours = JSON.stringify({ "@context": "https://schema.org", "@type": "Organization", name: "Acme", url: SITE });
  const owner = { "@context": "https://schema.org", "@type": "WebSite", name: "Acme site" };
  const merged = mergeWebflowSchema(splitWebflowSchema({ jsonLdSchema: owner }), ours);
  const page = `<head><script type="application/ld+json">${JSON.stringify(merged)}</script></head>`;
  const live = readHeadFields(page);
  assert.equal(liveFieldMatches("jsonLd", ours, live), true);
  const reordered = `<head><script type="application/ld+json">${JSON.stringify({
    "@graph": [{ url: SITE, "@index": "seofixkit", name: "Acme", "@type": "Organization" }]
  })}</script></head>`;
  assert.equal(liveFieldMatches("jsonLd", ours, readHeadFields(reordered)), true, "key order and @index don't matter");
  const stale = page.replace('"name":"Acme"', '"name":"Old Acme"');
  assert.equal(liveFieldMatches("jsonLd", ours, readHeadFields(stale)), false, "a changed field still fails");
  const graph = JSON.stringify({
    "@graph": [
      { "@type": "Organization", name: "A" },
      { "@type": "WebPage", name: "B" }
    ]
  });
  const half = `<head><script type="application/ld+json">${JSON.stringify({ "@type": "Organization", name: "A" })}</script></head>`;
  assert.equal(liveFieldMatches("jsonLd", graph, readHeadFields(half)), false, "every node we wrote must be there");
});

test("a fix to a /fr/ or /en-ca/ page never writes the store's main-language SEO on Shopify or Wix", async () => {
  assert.deepEqual(shopifyPathTarget("https://acme.com/fr/products/linen-shirt"), {
    kind: "product",
    handle: "linen-shirt",
    locale: "fr"
  });
  assert.equal(shopifyPathTarget("https://acme.com/en-CA/collections/shirts").locale, "en-ca");
  assert.deepEqual(shopifyPathTarget("https://acme.com/products/linen-shirt"), {
    kind: "product",
    handle: "linen-shirt"
  });
  const calls = [];
  const shopify = createShopifyAdapter({
    request: async (url, init) => {
      calls.push(JSON.parse(init.body).query);
      return Response.json({ data: { item: { id: "gid://shopify/Product/1", title: "Linen Shirt" } } });
    }
  });
  const store = { siteHost: "acme.com", meta: { shop: "acme.myshopify.com" }, credentials: { accessToken: "t" } };
  const ops = [
    { pageUrl: "https://acme.com/fr/products/linen-shirt", key: "title", value: "Chemise en lin pour homme | Acme" },
    { pageUrl: "https://acme.com/en-ca/pages/about", key: "description", value: "About Acme in Canada." }
  ];
  const preview = await previewFixes(shopify, store, ops);
  assert.deepEqual(preview.rows, []);
  assert.equal(preview.unsupported.length, 2);
  assert.match(preview.unsupported[0].reason, /French \(fr\) version.*Translate & Adapt.*overwrite the main-language/);
  assert.equal(preview.unsupported[0].editUrl, "https://acme.myshopify.com/admin/apps/translate-and-adapt");
  assert.equal(preview.unsupported[0].copyText, "Chemise en lin pour homme | Acme");
  const applied = await applyFixes(shopify, store, ops);
  assert.equal(applied.ok, false);
  assert.ok(!calls.some((query) => /metafieldsSet|Update\(/.test(query)), "nothing was written to the base product");

  const wixCalls = [];
  const wix = createWixAdapter({
    request: async (url, init) => {
      wixCalls.push(`${init.method} ${url}`);
      return Response.json({ products: [{ id: "p1", name: "Linen Shirt" }] });
    }
  });
  const site = { siteHost: "acme.com", credentials: { accessToken: "t" } };
  const wixApplied = await applyFixes(wix, site, [
    { pageUrl: "https://acme.com/fr/product-page/linen-shirt", key: "title", value: "Chemise en lin | Acme" }
  ]);
  assert.equal(wixApplied.ok, false);
  assert.match(wixApplied.error, /French \(fr\) version.*Translation Manager/);
  const wixPost = await applyFixes(wix, site, [
    { pageUrl: "https://acme.com/de/post/linen-care", key: "description", value: "Leinen richtig pflegen." }
  ]);
  assert.match(wixPost.error, /German \(de\) version/);
  assert.deepEqual(wixCalls, []);
});

test("with translation writes on, a /fr/ fix registers the French SEO title as a translation and undo removes it", async () => {
  const translations = new Map();
  const calls = [];
  const shopify = createShopifyAdapter({
    translationWrites: true,
    request: async (url, init) => {
      const { query, variables } = JSON.parse(init.body);
      calls.push(query);
      if (/productByIdentifier/.test(query))
        return Response.json({
          data: {
            item: variables.handle === "linen-shirt" ? { id: "gid://shopify/Product/1", title: "Linen Shirt" } : null
          }
        });
      if (/translatableResource/.test(query))
        return Response.json({
          data: {
            translatableResource: {
              translatableContent: [{ key: "meta_title", value: "Linen Shirt | Acme", digest: "d1" }],
              translations: [...translations].map(([key, value]) => ({ key, value }))
            }
          }
        });
      if (/translationsRegister/.test(query)) {
        assert.equal(variables.translations[0].locale, "fr");
        assert.equal(variables.translations[0].translatableContentDigest, "d1");
        for (const item of variables.translations) translations.set(item.key, item.value);
        return Response.json({ data: { result: { userErrors: [] } } });
      }
      if (/translationsRemove/.test(query)) {
        assert.deepEqual(variables.locales, ["fr"]);
        for (const key of variables.keys) translations.delete(key);
        return Response.json({ data: { result: { userErrors: [] } } });
      }
      throw new Error(`unexpected call: ${query}`);
    }
  });
  const store = { siteHost: "acme.com", meta: { shop: "acme.myshopify.com" }, credentials: { accessToken: "t" } };
  const op = { pageUrl: "https://acme.com/fr/products/linen-shirt", key: "title", value: "Chemise en lin | Acme" };
  const applied = await applyFixes(shopify, store, [op]);
  assert.equal(applied.ok, true, applied.error);
  assert.equal(translations.get("meta_title"), "Chemise en lin | Acme");
  assert.ok(!calls.some((call) => /metafieldsSet/.test(call)), "the main-language title is untouched");
  const undone = await rollbackFixes(shopify, store, applied.changes);
  assert.equal(undone.ok, true, undone.error);
  assert.equal(translations.size, 0);

  const blocked = await applyFixes(shopify, store, [
    { ...op, pageUrl: "https://acme.com/en-ca/products/linen-shirt" },
    { ...op, key: "description", value: "Une chemise." }
  ]);
  assert.equal(blocked.ok, false);
  assert.match(blocked.unsupported[0].reason, /\(en-ca\) version/);
  const missingSource = await previewFixes(shopify, store, [op, { ...op, key: "description", value: "Une chemise." }]);
  assert.deepEqual(
    missingSource.rows.map((row) => row.key),
    ["title"],
    "the title still previews, so one product without a main-language description can't sink a batch at apply time"
  );
  assert.match(
    missingSource.unsupported[0].reason,
    /no main-language SEO description for "Linen Shirt".*French \(fr\)/
  );
  assert.equal(missingSource.unsupported[0].copyText, "Une chemise.");
  const translatedHandle = await previewFixes(shopify, store, [
    { ...op, pageUrl: "https://acme.com/fr/products/chemise-en-lin" }
  ]);
  assert.match(translatedHandle.unsupported[0].reason, /French \(fr\) version.*Translate & Adapt/);
  assert.equal(translatedHandle.unsupported[0].editUrl, "https://acme.myshopify.com/admin/apps/translate-and-adapt");
  const notApproved = await previewFixes(
    shopify,
    { ...store, meta: { ...store.meta, missingScopes: ["write_translations"] } },
    [op]
  );
  assert.deepEqual(notApproved.rows, []);
  assert.match(notApproved.unsupported[0].reason, /Translate & Adapt/);
});

test("headless CMSs, Magento and Wix ?lang= never write a translated page's SEO to the main-language entry", async () => {
  assert.equal(translatedLocale("https://acme.com/fr/about"), "fr");
  assert.equal(translatedLocale("https://acme.com/about?lang=de"), "de");
  assert.equal(translatedLocale("https://acme.com/en/about", "en-US"), null, "the main language's own folder is fine");
  assert.equal(translatedLocale("https://acme.com/en-gb/about", "en-US"), "en-gb");
  assert.equal(translatedLocale("https://acme.com/about"), null);
  assert.equal(translatedLocale("https://acme.com/fr"), null, "a lone two-letter page is not a folder");

  const writes = [];
  const request = async (url, init = {}) => {
    const path = new URL(url).pathname;
    if (init.method && init.method !== "GET") writes.push(`${init.method} ${url}`);
    if (path.endsWith("/locales")) return Response.json({ items: [{ code: "en-US", default: true }, { code: "fr" }] });
    if (path.endsWith("/content_types")) return Response.json({ items: [] });
    throw new Error(`looked up ${url}`);
  };
  const op = { pageUrl: "https://acme.com/fr/about", key: "title", value: "À propos de nous | Acme" };
  const site = {
    id: "c1",
    siteHost: "acme.com",
    meta: { baseUrl: "https://cms.acme.com", collections: ["pages"], models: [] },
    credentials: {}
  };
  for (const [name, adapter] of [
    ["Contentful", createContentfulAdapter({ request })],
    ["Strapi", createStrapiAdapter({ request })],
    ["Payload", createPayloadAdapter({ request })],
    ["DatoCMS", createDatoCmsAdapter({ request })],
    ["Sanity", createSanityAdapter({ request })]
  ]) {
    const result = await applyFixes(adapter, site, [op]);
    assert.equal(result.ok, false, name);
    assert.match(result.error, new RegExp(`French \\(fr\\) version.*${name}`), name);
  }
  const wix = createWixAdapter({ request });
  for (const pageUrl of [
    "https://acme.com/product-page/linen-shirt?lang=fr",
    "https://acme.com/post/linen-care?lang=fr"
  ]) {
    const result = await applyFixes(wix, site, [{ ...op, pageUrl }]);
    assert.match(result.error, /French \(fr\) version.*Translation Manager/);
  }
  assert.deepEqual(writes, []);
});

test("language folders are refused only when the CMS really keeps that locale apart, so /en/ sites still get fixes", async () => {
  assert.equal(translatedLocale("https://acme.com/en/about", "en"), null, "an English-first site with an /en/ prefix");
  assert.equal(translatedLocale("https://acme.com/en/about"), "en", "with no known main language, never guess English");
  assert.equal(translatedLocale("https://acme.com/ai/tools"), null, "/ai/ is not a language");
  assert.equal(translatedLocale("https://acme.com/us/stores"), null);
  assert.equal(translatedLocale("https://acme.com/uk/contact", { locales: ["en-US"] }), null, "single-locale space");
  assert.equal(translatedLocale("https://acme.com/uk/contact", { locales: ["en-US", "uk"] }), "uk");
  assert.equal(translatedLocale("https://acme.com/de/about", { locales: ["en", "fr"] }), null);
  assert.equal(translatedLocale("https://acme.com/en/about", { locales: ["de", "en"] }), "en", "no default: no guess");
  assert.equal(translatedLocale("https://acme.com/de/about", { defaultLocale: "de", locales: ["en", "de"] }), null);
  assert.equal(
    translatedLocale("https://acme.com/fr/about", { defaults: ["fr", "en"], locales: ["en", "fr", "de"] }),
    null
  );
  assert.equal(
    translatedLocale("https://acme.com/de/about", { defaults: ["fr", "en"], locales: ["en", "fr", "de"] }),
    "de"
  );

  const lookups = [];
  const request = async (url, init = {}) => {
    assert.equal(init.method || "GET", "GET");
    const { pathname, searchParams } = new URL(url);
    lookups.push(pathname);
    if (pathname === "/api/i18n/locales")
      return Response.json([{ code: "en", isDefault: true }, { code: "fr" }, { code: "es" }]);
    if (pathname === "/site") return Response.json({ data: { attributes: { locales: ["en", "fr"] } } });
    if (pathname.endsWith("/store/storeViews"))
      return Response.json([
        { id: 0, code: "admin" },
        { id: 1, code: "en" },
        { id: 2, code: "fr" }
      ]);
    if (pathname.endsWith("/store/storeGroups")) return Response.json([{ id: 1, default_store_id: 1 }]);
    if (pathname.endsWith("/store/websites"))
      return Response.json([
        { id: 0, code: "admin", default_group_id: 0 },
        { id: 1, code: "base", default_group_id: 1 }
      ]);
    if (/array::unique/.test(searchParams.get("query") || "")) return Response.json({ result: ["en", "fr"] });
    if (pathname.endsWith("/locales")) return Response.json({ items: [{ code: "en-US", default: true }] });
    return Response.json({ items: [], data: [], docs: [], result: [] });
  };
  const site = (id) => ({
    id,
    siteHost: "acme.com",
    meta: {
      baseUrl: "https://cms.acme.com",
      collections: ["pages"],
      models: [],
      projectId: "abc123",
      dataset: "production"
    },
    credentials: {}
  });
  const refused = (result) => /version of the page/.test(result?.reason || "");
  const homeIn = (lang) => async (url) => {
    assert.equal(url, "https://acme.com/");
    return new Response(`<!doctype html><html class="x" lang="${lang}"><head></head></html>`);
  };
  const fetchPage = homeIn("en-GB");
  for (const [name, adapter] of [
    ["Contentful", createContentfulAdapter({ request })],
    ["Strapi", createStrapiAdapter({ request, fetchPage })],
    ["Payload", createPayloadAdapter({ request, fetchPage })],
    ["DatoCMS", createDatoCmsAdapter({ request })],
    ["Sanity", createSanityAdapter({ request, fetchPage })]
  ]) {
    const connection = site(`locales-${name}`);
    assert.equal(refused(await adapter.resolve(connection, "https://acme.com/en/about")), false, `${name} /en/`);
    assert.equal(refused(await adapter.resolve(connection, "https://acme.com/ai/about")), false, `${name} /ai/`);
  }
  const contentful = createContentfulAdapter({ request });
  assert.equal(refused(await contentful.resolve(site("cf-uk"), "https://acme.com/uk/contact")), false, "single locale");
  for (const [name, adapter] of [
    ["Strapi", createStrapiAdapter({ request, fetchPage })],
    ["DatoCMS", createDatoCmsAdapter({ request })]
  ]) {
    const connection = site(`fr-${name}`);
    assert.match(
      (await adapter.resolve(connection, "https://acme.com/fr/about")).reason,
      /French \(fr\) version/,
      name
    );
    assert.equal(
      refused(await adapter.resolve(connection, "https://acme.com/de/about")),
      false,
      `${name} /de/ unknown`
    );
  }
  const before = lookups.filter((path) => path === "/api/i18n/locales").length;
  await createStrapiAdapter({ request }).resolve(site("fr-Strapi"), "https://acme.com/fr/team/jo");
  assert.equal(lookups.filter((path) => path === "/api/i18n/locales").length, before, "locale list is cached");

  const germanFirst = homeIn("de");
  const forbidden = async (url) => {
    const { pathname } = new URL(url);
    if (pathname === "/api/i18n/locales") return Response.json({ error: { message: "Forbidden" } }, { status: 403 });
    return Response.json({ data: [], docs: [] });
  };
  for (const [name, adapter] of [
    ["Payload", createPayloadAdapter({ request: forbidden, fetchPage: germanFirst })],
    ["Strapi", createStrapiAdapter({ request: forbidden, fetchPage: germanFirst })]
  ]) {
    const connection = site(`de-${name}`);
    assert.equal(refused(await adapter.resolve(connection, "https://acme.com/de/ueber-uns")), false, `${name} /de/`);
    assert.match(
      (await adapter.resolve(connection, "https://acme.com/en/ueber-uns")).reason,
      /English \(en\) version/,
      `${name} /en/ is the translation on a German-first site`
    );
  }
  const unknown = createPayloadAdapter({
    request: forbidden,
    fetchPage: async () => new Response("", { status: 500 })
  });
  assert.match(
    (await unknown.resolve(site("none-Payload"), "https://acme.com/de/ueber-uns")).reason,
    /German \(de\) version/,
    "no main language known: refuse rather than write into the wrong locale"
  );
});

test("Sanity with a document per language: each URL resolves to its own language's document, even when slugs are shared", async () => {
  const docs = [
    {
      _id: "0f3",
      _type: "page",
      title: "À propos",
      language: "fr",
      slug: { current: "about" },
      seo: { metaTitle: "" }
    },
    { _id: "9ab", _type: "page", title: "About", language: "en", slug: { current: "about" }, seo: { metaTitle: "" } },
    { _id: "d1", _type: "page", title: "Kontakt", language: "de", slug: { current: "kontakt" }, seo: { metaTitle: "" } }
  ];
  const queries = [];
  const request = async (url) => {
    const params = new URL(url).searchParams;
    const groq = params.get("query") || "";
    queries.push(groq);
    if (/array::unique/.test(groq)) return Response.json({ result: [...new Set(docs.map((doc) => doc.language))] });
    const slug = JSON.parse(params.get("$slug") || "null");
    const lang = JSON.parse(params.get("$lang") || "null");
    const result = docs.filter((doc) => doc.slug.current === slug && (!lang || doc.language === lang));
    return Response.json({ result });
  };
  const home = (lang) => async () => new Response(`<html lang="${lang}"><head></head></html>`);
  const site = (id) => ({
    id,
    siteHost: "acme.com",
    meta: { projectId: "abc123", dataset: "production" },
    credentials: {}
  });
  const english = createSanityAdapter({ request, fetchPage: home("en") });
  for (const [url, id] of [
    ["https://acme.com/about", "9ab"],
    ["https://acme.com/en/about", "9ab"],
    ["https://acme.com/fr/about", "0f3"]
  ]) {
    const result = await english.resolve(site("sanity-en"), url);
    assert.equal(result.ok, true, result.reason);
    assert.equal(result.target.id, id, url);
  }
  assert.ok(queries.some((groq) => /language == \$lang/.test(groq)));
  const missing = await english.resolve(site("sanity-en"), "https://acme.com/de/about");
  assert.match(missing.reason, /No Sanity document in German \(de\) has the slug "about"/);

  const german = createSanityAdapter({ request, fetchPage: home("de-DE") });
  const kontakt = await german.resolve(site("sanity-de"), "https://acme.com/de/kontakt");
  assert.equal(kontakt.target?.id, "d1", "a German-first dataset's main pages are found, not refused");
  assert.equal((await german.resolve(site("sanity-de"), "https://acme.com/kontakt")).target?.id, "d1");

  const unknown = createSanityAdapter({ request, fetchPage: async () => new Response("", { status: 404 }) });
  assert.match((await unknown.resolve(site("sanity-unknown"), "https://acme.com/about")).reason, /main language/);
});

test("Magento: each URL is matched to its store view by folder, store code or country domain, and only the default view is written", async () => {
  const writes = [];
  const view = (id, code, website, base, link = base, locale = "en_GB") => ({
    id,
    code,
    website_id: website,
    locale,
    base_url: base.replace("https:", "http:"),
    secure_base_url: base,
    base_link_url: link.replace("https:", "http:"),
    secure_base_link_url: link
  });
  const request = async (url, init = {}) => {
    const { pathname } = new URL(url);
    if (init.method && init.method !== "GET") writes.push(`${init.method} ${pathname}`);
    if (pathname.endsWith("/store/storeConfigs"))
      return Response.json([
        view(1, "en_gb", 1, "https://acme.com/", "https://acme.com/en_gb/"),
        view(2, "fr_fr", 2, "https://acme.com/", "https://acme.com/fr_fr/", "fr_FR"),
        view(3, "french", 3, "https://acme.com/", "https://acme.com/french/"),
        view(4, "fr", 4, "https://acme.fr/", "https://acme.fr/", "fr_FR"),
        view(5, "uk", 1, "https://acme.com/", "https://acme.com/uk/")
      ]);
    if (pathname.endsWith("/store/storeGroups"))
      return Response.json([
        { id: 1, website_id: 1, default_store_id: 1 },
        { id: 2, website_id: 2, default_store_id: 2 },
        { id: 3, website_id: 3, default_store_id: 3 },
        { id: 4, website_id: 4, default_store_id: 4 }
      ]);
    if (pathname.endsWith("/store/websites"))
      return Response.json([
        { id: 0, code: "admin", default_group_id: 0 },
        { id: 4, code: "france_site", default_group_id: 4 },
        { id: 2, code: "fr_site", default_group_id: 2 },
        { id: 1, code: "base", default_group_id: 1 },
        { id: 3, code: "legacy", default_group_id: 3 }
      ]);
    if (pathname.endsWith("/products")) return Response.json({ items: [{ sku: "S1", name: "Shirt" }] });
    return Response.json({ items: [] });
  };
  const adapter = createMagentoAdapter({ request });
  const connection = { id: "mg-views", siteHost: "acme.com", meta: { baseUrl: "https://acme.com" }, credentials: {} };
  for (const [url, code] of [
    ["https://acme.com/fr_fr/chemise.html", "fr_fr"],
    ["https://acme.com/french/chemise.html", "french"],
    ["https://acme.fr/chemise.html", "fr"],
    ["https://acme.com/uk/shirt.html", "uk"]
  ]) {
    const result = await adapter.resolve(connection, url);
    assert.equal(result.ok, false, url);
    assert.match(result.reason, new RegExp(`"${code}" store view.*default store view`), url);
  }
  assert.match((await adapter.resolve(connection, "https://acme.fr/chemise.html")).reason, /French \(France\)/);
  for (const url of ["https://acme.com/en_gb/shirt.html", "https://acme.com/shirt.html"]) {
    const result = await adapter.resolve(connection, url);
    assert.equal(result.ok, true, `${url}: ${result.reason}`);
  }
  assert.match(
    (await adapter.resolve(connection, "https://acme.de/hemd.html")).reason,
    /couldn't tell which Magento store view/
  );
  const offline = createMagentoAdapter({ request: async () => Response.json({ message: "down" }, { status: 503 }) });
  assert.match(
    (await offline.resolve({ ...connection, id: "mg-down" }, "https://acme.com/shirt.html")).reason,
    /couldn't tell which Magento store view/,
    "when unsure, refuse"
  );
  assert.deepEqual(writes, []);
});

test("Ghost: /tag/ pages write the tag's own SEO, /author/ and paged lists are hand edits, and none fall through to a same-slug post", async () => {
  const tag = { id: "t1", name: "News", slug: "news", meta_title: null, codeinjection_head: null };
  const calls = [];
  const adapter = createGhostAdapter({
    request: async (url, init = {}) => {
      const { pathname } = new URL(url);
      const method = init.method || "GET";
      calls.push(`${method} ${pathname}`);
      if (pathname === "/ghost/api/admin/tags/slug/news/") return Response.json({ tags: [tag] });
      if (pathname === "/ghost/api/admin/tags/t1/") {
        if (method === "PUT") {
          const body = JSON.parse(init.body).tags[0];
          assert.equal(body.updated_at, undefined);
          Object.assign(tag, body);
        }
        return Response.json({ tags: [tag] });
      }
      if (/\/(posts|pages)\//.test(pathname)) throw new Error(`fell through to ${pathname}`);
      return Response.json({ errors: [{ message: "Resource not found" }] }, { status: 404 });
    }
  });
  const connection = {
    id: "g1",
    siteHost: "acme.com",
    meta: { adminUrl: "https://acme.ghost.io" },
    credentials: { adminKey: `${"a".repeat(24)}:${"b".repeat(64)}` }
  };
  const applied = await applyFixes(adapter, connection, [
    { pageUrl: "https://acme.com/tag/news/", key: "title", value: "Acme news and updates" },
    { pageUrl: "https://acme.com/tag/news/", key: "description", value: "Every Acme announcement in one place." }
  ]);
  assert.equal(applied.ok, true, applied.error);
  assert.equal(tag.meta_title, "Acme news and updates");
  assert.equal(tag.meta_description, "Every Acme announcement in one place.");
  assert.equal((await rollbackFixes(adapter, connection, applied.changes)).ok, true);
  assert.equal(tag.meta_title, null);

  for (const [pageUrl, reason] of [
    ["https://acme.com/author/jo/", /Settings, Staff, jo/],
    ["https://acme.com/tag/news/page/2/", /page 2 of a Ghost list/],
    ["https://acme.com/page/3/", /page 3 of a Ghost list/],
    ["https://acme.com/tag/missing/", /no tag with the slug "missing"/]
  ]) {
    const result = await adapter.resolve(connection, pageUrl);
    assert.equal(result.ok, false, pageUrl);
    assert.match(result.reason, reason, pageUrl);
  }
  assert.equal(calls.filter((call) => /posts|pages/.test(call)).length, 0, "never looked up a post or page");
  assert.deepEqual(adapter.supportedKeys(connection, { kind: "tag" }).includes("title"), true);
});

test("Webflow Localization: a /fr/ static page's SEO, and the /fr/ home page's, is written to its French locale, undo restores it, and a /fr/ CMS item is a hand edit", async () => {
  const seo = { primary: { title: "About | Acme", description: "" }, fr: { title: "", description: "" } };
  const home = { primary: { title: "Acme", description: "" }, fr: { title: "", description: "" } };
  const calls = [];
  const adapter = createWebflowAdapter({
    request: async (url, init = {}) => {
      const { pathname, searchParams } = new URL(url);
      const method = init.method || "GET";
      calls.push(
        `${method} ${pathname}${searchParams.get("localeId") ? `?localeId=${searchParams.get("localeId")}` : ""}`
      );
      if (pathname.endsWith("/sites/site1/pages"))
        return Response.json({
          pages: [
            { id: "p0", title: "Home", slug: "", publishedPath: "/" },
            { id: "p1", title: "About", slug: "about", publishedPath: "/about" }
          ],
          pagination: { total: 2 }
        });
      if (pathname.endsWith("/sites/site1"))
        return Response.json({
          locales: { secondary: [{ id: "loc-fr", cmsLocaleId: "cms-fr", subdirectory: "fr", tag: "fr" }] }
        });
      if (pathname.endsWith("/sites/site1/collections")) return Response.json({ collections: [] });
      const pageId = pathname.match(/\/pages\/(p[01])$/)?.[1];
      if (pageId) {
        const store = pageId === "p0" ? home : seo;
        const which = searchParams.get("localeId") === "loc-fr" ? "fr" : "primary";
        if (method === "PUT") store[which] = { ...JSON.parse(init.body).seo };
        return Response.json({ id: pageId, seo: store[which], openGraph: {} });
      }
      throw new Error(`unexpected ${method} ${url}`);
    }
  });
  const connection = { id: "c1", siteHost: "acme.com", meta: { siteId: "site1" }, credentials: { accessToken: "t" } };
  const applied = await applyFixes(adapter, connection, [
    { pageUrl: "https://acme.com/fr/about", key: "title", value: "À propos | Acme" }
  ]);
  assert.equal(applied.ok, true, applied.error);
  assert.equal(seo.fr.title, "À propos | Acme");
  assert.equal(seo.primary.title, "About | Acme", "the main-language page is untouched");
  assert.ok(calls.includes("PUT /v2/pages/p1?localeId=loc-fr"));
  const undone = await rollbackFixes(adapter, connection, applied.changes);
  assert.equal(undone.ok, true, undone.error);
  assert.equal(seo.fr.title, "");
  for (const pageUrl of ["https://acme.com/fr/", "https://acme.com/fr"]) {
    const homeApplied = await applyFixes(adapter, connection, [{ pageUrl, key: "title", value: "Acme | Lin" }]);
    assert.equal(homeApplied.ok, true, homeApplied.error);
    assert.equal(home.fr.title, "Acme | Lin");
    assert.equal(home.primary.title, "Acme", "the main home page is untouched");
    assert.equal((await rollbackFixes(adapter, connection, homeApplied.changes)).ok, true);
  }
  assert.ok(calls.includes("PUT /v2/pages/p0?localeId=loc-fr"));
  const item = await applyFixes(adapter, connection, [
    { pageUrl: "https://acme.com/fr/blog/linen-care", key: "title", value: "Entretien du lin" }
  ]);
  assert.equal(item.ok, false);
  assert.match(item.error, /French \(fr\) version.*Localization view/);
});

test("WordPress connector older than 1.12 on a site running The SEO Framework: description, canonical and OG are hand edits that ask for the update", async () => {
  const pages = [];
  const adapter = createWordPressAdapter({
    request: async (url) => {
      if (String(url).includes("/resolve"))
        return Response.json({
          id: 5,
          type: "page",
          title: "About",
          seoPlugin: "",
          version: "1.11.0",
          editLink: `${SITE}/wp-admin/post.php?post=5&action=edit`
        });
      if (String(url).startsWith(`${SITE}/about/`)) {
        pages.push(String(url));
        return new Response(
          '<html><head><!-- The SEO Framework by Sybre Waaijer --><meta name="description" content="x"></head><body>squirrly</body></html>'
        );
      }
      return Response.json({ fields: { title: "About", jsonLd: "" } });
    }
  });
  const preview = await previewFixes(adapter, { ...WP, siteHost: "acme-widgets.example" }, [
    valid({ pageUrl: `${SITE}/about/`, key: "title", value: "About Acme Widgets | Acme" }),
    valid({ pageUrl: `${SITE}/about/`, key: "description", value: "About Acme Widgets." }),
    valid({ pageUrl: `${SITE}/about/`, key: "og:title", value: "About Acme Widgets" })
  ]);
  assert.deepEqual(
    preview.rows.map((row) => row.key),
    ["title"]
  );
  assert.equal(preview.rows[0].target.connectorVersion, "1.11.0");
  assert.equal(preview.unsupported.length, 2);
  assert.match(
    preview.unsupported[0].reason,
    /^Update the SEO Fix Kit Connector to 1\.12\.0.*\(1\.11\.0\).*The SEO Framework/
  );
  assert.equal(preview.unsupported[0].copyText, "About Acme Widgets.");
  assert.equal(pages.length, 1, "the page head is read once, only for an old connector");
  assert.equal(connectorOlderThan("1.12.0"), false);
  assert.equal(connectorOlderThan("1.9.4"), true);
  assert.equal(connectorOlderThan(""), true);
  assert.equal(connectorOlderThan("1.13.0", "1.13.0"), false);
});

test("WordPress with an SEO plugin the connector can't write into: description and canonical become hand edits, not a second tag", async () => {
  const urls = [];
  const adapter = createWordPressAdapter({
    request: async (url) => {
      urls.push(String(url));
      if (String(url).includes("/resolve"))
        return Response.json({
          id: 5,
          type: "page",
          title: "About",
          seoPlugin: "slimseo",
          editLink: `${SITE}/wp-admin/post.php?post=5&action=edit`
        });
      return Response.json({ fields: { jsonLd: "" } });
    }
  });
  const preview = await previewFixes(adapter, { ...WP, siteHost: "acme-widgets.example" }, [
    valid({ pageUrl: `${SITE}/about/`, key: "description", value: "About Acme Widgets." }),
    valid({ pageUrl: `${SITE}/about/`, key: "canonical", value: `${SITE}/about/` })
  ]);
  assert.deepEqual(preview.rows, []);
  assert.equal(preview.unsupported.length, 2);
  assert.match(preview.unsupported[0].reason, /^Slim SEO prints this page's .*Slim SEO's settings/);
  assert.equal(preview.unsupported[0].copyText, "About Acme Widgets.");
  assert.equal(preview.unsupported[0].editUrl, `${SITE}/wp-admin/post.php?post=5&action=edit`);
  assert.match(WORDPRESS_PLUGIN_PHP, /THE_SEO_FRAMEWORK_VERSION[\s\S]*'_genesis_description'/);
});
