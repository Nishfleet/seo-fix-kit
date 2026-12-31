import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import test from "node:test";
import { createContentfulAdapter } from "../shared/fix-apply/contentful.js";
import { applyFixes, rollbackFixes } from "../shared/fix-apply/engine.js";
import { headWithJsonLd, jsonLdFromHead } from "../shared/fix-apply/head-html.js";
import { createHubSpotAdapter } from "../shared/fix-apply/hubspot.js";
import { createSanityAdapter } from "../shared/fix-apply/sanity.js";
import { createShopifyAdapter } from "../shared/fix-apply/shopify.js";
import { buildSiteSchema, detectSitePlatform, guidedSteps, suggestRedirect } from "../shared/fix-apply/site-tools.js";
import { createWixAdapter, wixSeoData, wixSeoValues } from "../shared/fix-apply/wix.js";
import { saveConnection } from "../worker/lib/fix-connections.js";
import { app } from "../worker/index.js";
import { createTestD1 } from "./support/d1.mjs";
import { fakeWordPress } from "./support/fake-wordpress.mjs";

const SITE = "https://acme-widgets.example";
const OWNER = "owner@example.com";
const REPORT = "acme-cms-report";
const ctx = { waitUntil() {}, passThroughOnException() {} };
const iso = (daysAgo) => new Date(Date.now() - daysAgo * 86_400_000).toISOString();

const REPORT_JSON = {
  url: `${SITE}/`,
  pages: [
    {
      url: `${SITE}/`,
      ok: true,
      static: {
        title: "Steel widgets | Acme Widgets",
        generator: "Ghost 5.90",
        lang: "en",
        appleTouchIcon: `${SITE}/icon.png`,
        externalLinks: [{ href: "https://www.linkedin.com/company/acme-widgets/" }, { href: "https://news.example/x" }]
      }
    },
    { url: `${SITE}/about-us`, ok: true, static: { title: "About us | Acme Widgets" } },
    { url: `${SITE}/widgets/steel`, ok: true, static: { title: "Steel | Acme Widgets" } }
  ]
};

function fakeGhost() {
  const post = {
    id: "65a1b2c3d4e5f6a7b8c9d0e1",
    slug: "about-us",
    title: "About us",
    meta_title: null,
    codeinjection_head: "<style>.x{}</style>",
    updated_at: "2026-12-01T00:00:00.000Z"
  };
  const seen = [];
  const handle = async (url, init = {}) => {
    const { pathname } = new URL(url);
    seen.push({ method: init.method || "GET", pathname, authorization: init.headers?.authorization || "" });
    if (pathname === "/ghost/api/admin/site/") return Response.json({ site: { url: `${SITE}/`, title: "Acme" } });
    if (pathname === "/ghost/api/admin/posts/slug/about-us/") return Response.json({ posts: [post] });
    if (pathname.startsWith("/ghost/api/admin/pages/slug/"))
      return Response.json({ errors: [{ message: "Not found" }] }, { status: 404 });
    if (pathname === `/ghost/api/admin/posts/${post.id}/`) {
      if (init.method === "PUT") {
        const [update] = JSON.parse(init.body).posts;
        if (update.updated_at !== post.updated_at)
          return Response.json({ errors: [{ message: "Saving failed" }] }, { status: 409 });
        Object.assign(post, update, { updated_at: new Date().toISOString() });
      }
      return Response.json({ posts: [post] });
    }
    return Response.json({ errors: [{ message: "Not found" }] }, { status: 404 });
  };
  return { post, seen, handle };
}

function world() {
  const ghost = fakeGhost();
  const wp = fakeWordPress();
  const original = globalThis.fetch;
  globalThis.fetch = async (input, init = {}) => {
    const url = String(input instanceof Request ? input.url : input);
    const host = new URL(url).hostname;
    if (host === "cloudflare-dns.com") return Response.json({ Answer: [{ type: 1, data: "93.184.215.14" }] });
    if (host === "acme.ghost.io") return ghost.handle(url, init);
    if (host === "acme-widgets.example") return wp.handle(url, init);
    throw new Error(`Unexpected fetch to ${url}`);
  };
  const db = createTestD1();
  const env = { WAITLIST_DB: db, FIX_APPLY_ENCRYPTION_KEY: randomBytes(32).toString("base64url") };
  db.insert("audit_reports", {
    id: REPORT,
    url: REPORT_JSON.url,
    origin: SITE,
    score: 70,
    summary_json: "{}",
    report_json: JSON.stringify(REPORT_JSON),
    created_at: iso(1),
    updated_at: iso(1),
    owner_email: OWNER,
    owner_session_hash: "s",
    target_host: "acme-widgets.example",
    expires_at: iso(-29)
  });
  db.insert("fix_requests", {
    id: "fr-1",
    report_id: REPORT,
    owner_email: OWNER,
    target_url: `${SITE}/`,
    target_host: "acme-widgets.example",
    status: "paid",
    created_at: iso(0),
    updated_at: iso(0)
  });
  const token = randomBytes(32).toString("hex");
  db.insert("beta_sessions", {
    token_hash: createHash("sha256").update(token).digest("hex"),
    owner_email: OWNER,
    created_at: iso(0),
    expires_at: iso(-1),
    last_seen_at: iso(0),
    access_mode: "self-serve"
  });
  const call = (path, body) =>
    app.fetch(
      new Request(`https://seofixkit.com${path}`, {
        method: body ? "POST" : "GET",
        headers: { cookie: `sfk_beta_session=${token}`, ...(body ? { "content-type": "application/json" } : {}) },
        body: body ? JSON.stringify(body) : undefined
      }),
      env,
      ctx
    );
  return { ghost, wp, env, db, call, restore: () => (globalThis.fetch = original) };
}

test("Ghost: connect with an Admin API key, apply a title and JSON-LD into code injection, undo", async (t) => {
  const { ghost, call, restore } = world();
  t.after(restore);
  const bad = await call("/api/fix-connections/ghost/token", {
    reportId: REPORT,
    adminUrl: "https://acme.ghost.io",
    adminKey: "nope"
  });
  assert.equal(bad.status, 400);
  assert.equal((await bad.json()).field, "adminKey", "the refusal names the field it is about");
  const key = `${"a".repeat(24)}:${"b".repeat(64)}`;
  const connected = await call("/api/fix-connections/ghost/token", {
    reportId: REPORT,
    adminUrl: "acme.ghost.io",
    adminKey: key
  });
  assert.equal(connected.status, 200, await connected.clone().text());
  const { connectionId } = await connected.json();
  assert.match(ghost.seen[0].authorization, /^Ghost [\w-]+\.[\w-]+\.[\w-]+$/, "a signed admin JWT, never the raw key");

  const ops = [
    { pageUrl: `${SITE}/about-us`, key: "title", value: "About Acme Widgets, steel widget makers", issueIds: [] },
    {
      pageUrl: `${SITE}/about-us`,
      key: "jsonLd",
      value: '{"@context":"https://schema.org","@type":"AboutPage"}',
      issueIds: []
    }
  ];
  const preview = await (await call(`/api/reports/${REPORT}/cms-fixes/preview`, { connectionId, ops })).json();
  assert.equal(preview.rows.length, 2);
  const applied = await call(`/api/reports/${REPORT}/cms-fixes/apply`, { connectionId, ops });
  assert.equal(applied.status, 201, await applied.clone().text());
  assert.equal(ghost.post.meta_title, ops[0].value);
  assert.match(
    ghost.post.codeinjection_head,
    /seofixkit:json-ld[\s\S]*AboutPage[\s\S]*<style>/,
    "keeps the owner's own head code"
  );
  const { application } = await applied.json();
  const undone = await call(`/api/reports/${REPORT}/cms-fixes/${application.id}/rollback`, {});
  assert.equal(undone.status, 200);
  assert.equal(ghost.post.meta_title, null);
  assert.equal(ghost.post.codeinjection_head, "<style>.x{}</style>");
});

test("WordPress: 404 log with suggested redirects, saving redirects, and site-wide schema", async (t) => {
  const { wp, env, call, restore } = world();
  t.after(restore);
  const connectionId = await saveConnection(env, {
    ownerEmail: OWNER,
    provider: "wordpress",
    siteHost: "acme-widgets.example",
    accountLabel: "editor",
    meta: { restRoot: `${SITE}/wp-json/`, pluginInstalled: true },
    credentials: { userLogin: "editor", appPassword: "abcd efgh ijkl" }
  });
  const site = await (await call(`/api/reports/${REPORT}/wordpress-site?connectionId=${connectionId}`)).json();
  assert.equal(site.notFound[0].suggestion, `${SITE}/about-us`);
  const schema = JSON.parse(site.siteSchemaDraft);
  assert.equal(schema["@graph"][0]["@id"], `${SITE}/#organization`);
  assert.deepEqual(schema["@graph"][0].sameAs, ["https://www.linkedin.com/company/acme-widgets"]);

  const offsite = await call(`/api/reports/${REPORT}/wordpress-site/redirects`, {
    connectionId,
    redirects: [{ from: "/old-about-us", to: "https://evil.example/" }]
  });
  assert.equal(offsite.status, 400);
  const saved = await call(`/api/reports/${REPORT}/wordpress-site/redirects`, {
    connectionId,
    redirects: [{ from: "/old-about-us", to: site.notFound[0].suggestion, code: 301 }]
  });
  assert.equal(saved.status, 200);
  assert.equal(wp.site.redirects["/old-about-us"].to, `${SITE}/about-us`);
  assert.deepEqual(wp.site.notFound, {});
  await call(`/api/reports/${REPORT}/wordpress-site/schema`, { connectionId, jsonLd: site.siteSchemaDraft });
  assert.equal(wp.site.schema, site.siteSchemaDraft);
  assert.equal(site.autoRedirects, true, "address-change redirects are on by default");
  const off = await (
    await call(`/api/reports/${REPORT}/wordpress-site/settings`, { connectionId, autoRedirects: false })
  ).json();
  assert.equal(off.autoRedirects, false);
  assert.equal(wp.site.autoRedirects, false);

  const widget = await (
    await call(`/api/reports/${REPORT}/wordpress-site/settings`, { connectionId, dashboard: true })
  ).json();
  assert.equal(widget.dashboard, true);
  assert.equal(wp.site.dashboard.url, "https://seofixkit.com/api/wordpress/dashboard");
  assert.equal(wp.site.dashboard.connection, connectionId);
  assert.match(wp.site.dashboard.token, /^[0-9a-f]{64}$/);
  const tagged = await (
    await call(`/api/reports/${REPORT}/wordpress-site/settings`, { connectionId, ga4Id: "g-abc123xyz" })
  ).json();
  assert.equal(tagged.ga4Id, "G-ABC123XYZ");
  const bad = await call(`/api/reports/${REPORT}/wordpress-site/settings`, { connectionId, ga4Id: "UA-1234-1" });
  assert.equal(bad.status, 400, "old Universal Analytics IDs are refused");
  await call(`/api/reports/${REPORT}/wordpress-site/settings`, { connectionId, dashboard: false });
  assert.equal(wp.site.dashboard, null);
});

test("Contentful, Sanity, HubSpot and Wix adapters read and write the SEO fields, and undo", async () => {
  const entries = {
    page1: {
      sys: { id: "page1", version: 4, publishedVersion: 3, contentType: { sys: { id: "page" } } },
      fields: { slug: { "en-US": "about-us" }, seo: { "en-US": { sys: { id: "seo1" } } } }
    },
    seo1: {
      sys: { id: "seo1", version: 2, publishedVersion: 1, contentType: { sys: { id: "seo" } } },
      fields: { metaTitle: { "en-US": "Old" } }
    }
  };
  const published = [];
  const contentful = createContentfulAdapter({
    request: async (url, init = {}) => {
      const { pathname, searchParams } = new URL(url);
      if (pathname.endsWith("/content_types"))
        return Response.json({
          items: [
            {
              sys: { id: "page" },
              fields: [
                { id: "slug", type: "Symbol" },
                { id: "seo", type: "Link", linkType: "Entry" }
              ]
            },
            {
              sys: { id: "seo" },
              fields: [
                { id: "metaTitle", type: "Symbol" },
                { id: "metaDescription", type: "Text" }
              ]
            }
          ]
        });
      if (pathname.endsWith("/locales")) return Response.json({ items: [{ code: "en-US", default: true }] });
      if (pathname.endsWith("/entries"))
        return Response.json({
          items:
            searchParams.get("fields.slug") === "about-us" && searchParams.get("content_type") === "page"
              ? [entries.page1]
              : []
        });
      const id = pathname.split("/entries/")[1]?.split("/")[0];
      if (pathname.endsWith("/published")) {
        published.push(id);
        entries[id].sys.publishedVersion = entries[id].sys.version;
        entries[id].sys.version += 1;
        return Response.json(entries[id]);
      }
      if (init.method === "PUT") {
        assert.equal(init.headers["x-contentful-version"], String(entries[id].sys.version));
        entries[id].fields = JSON.parse(init.body).fields;
        entries[id].sys.version += 1;
      }
      return Response.json(entries[id]);
    }
  });
  const connection = {
    id: "c1",
    siteHost: "acme-widgets.example",
    meta: { spaceId: "space1", environment: "master" },
    credentials: { token: "t" }
  };
  const ops = [
    { pageUrl: `${SITE}/about-us`, key: "title", value: "About Acme Widgets" },
    { pageUrl: `${SITE}/about-us`, key: "description", value: "Steel widgets since 1998." }
  ];
  const result = await applyFixes(contentful, connection, ops);
  assert.equal(result.ok, true, result.error);
  assert.equal(entries.seo1.fields.metaTitle["en-US"], "About Acme Widgets");
  assert.deepEqual(published, ["seo1"], "a published entry with no pending edits is republished");
  const back = await rollbackFixes(contentful, connection, result.changes);
  assert.equal(back.ok, true);
  assert.equal(entries.seo1.fields.metaTitle["en-US"], "Old");

  const doc = { _id: "about", _type: "page", slug: { current: "about-us" }, seo: { metaTitle: "Old" } };
  const sanity = createSanityAdapter({
    request: async (url, init = {}) => {
      if (url.includes("/data/query/")) {
        const params = new URL(url).searchParams;
        return Response.json({ result: params.get("query").startsWith("*[_id") ? doc : [doc] });
      }
      const [mutation] = JSON.parse(init.body).mutations;
      for (const [path, value] of Object.entries(mutation.patch.set || {})) {
        const [head, tail] = path.split(".");
        if (tail) doc[head] = { ...doc[head], [tail]: value };
        else doc[head] = value;
      }
      for (const path of mutation.patch.unset || []) delete doc.seo[path.split(".")[1]];
      return Response.json({ results: [] });
    }
  });
  const sanityResult = await applyFixes(
    sanity,
    { ...connection, meta: { projectId: "abc123de", dataset: "production" } },
    ops
  );
  assert.equal(sanityResult.ok, true, sanityResult.error);
  assert.equal(doc.seo.metaTitle, "About Acme Widgets");
  assert.equal(doc.seo.metaDescription, "Steel widgets since 1998.");

  const page = { id: "77", url: `${SITE}/about-us`, htmlTitle: "Old", metaDescription: "", headHtml: "<meta x>" };
  const hubspot = createHubSpotAdapter({
    request: async (url, init = {}) => {
      if (url.includes("/site-pages?slug=")) return Response.json({ results: [page] });
      if (url.includes("?slug=")) return Response.json({ results: [] });
      if (init.method === "PATCH") Object.assign(page, JSON.parse(init.body));
      return Response.json(page);
    }
  });
  const hub = await applyFixes(hubspot, { ...connection, meta: { portalId: "1" } }, [
    ops[0],
    { pageUrl: `${SITE}/about-us`, key: "jsonLd", value: '{"@type":"AboutPage"}' }
  ]);
  assert.equal(hub.ok, true, hub.error);
  assert.equal(page.htmlTitle, "About Acme Widgets");
  assert.equal(jsonLdFromHead(page.headHtml), '{"@type":"AboutPage"}');
  assert.match(page.headHtml, /<meta x>$/);

  const seo = wixSeoData(
    {
      tags: [
        { type: "title", children: "Old" },
        { type: "meta", props: { name: "robots" } }
      ]
    },
    { title: "New", description: "Desc" }
  );
  assert.deepEqual(wixSeoValues(seo), { title: "New", description: "Desc" });
  assert.equal(seo.tags.filter((tag) => tag.props?.name === "robots").length, 1, "other tags stay");
});

test("suggested 404 redirects apply and undo on Shopify and HubSpot", async () => {
  const connection = { meta: { shop: "acme.myshopify.com", portalId: "1" }, credentials: { accessToken: "t" } };
  const op = { pageUrl: `${SITE}/products/old-widget`, key: "redirect", value: `${SITE}/products/widget` };
  const redirects = [{ id: "r9", path: "/pages/gone", target: "/pages/old-home" }];
  const shopify = createShopifyAdapter({
    request: async (url, init) => {
      const { query, variables } = JSON.parse(init.body);
      if (/productByIdentifier/.test(query)) return Response.json({ data: { item: null } });
      if (/pages\(first/.test(query)) return Response.json({ data: { items: { nodes: [] } } });
      if (/urlRedirects\(/.test(query)) {
        const path = variables.query.slice(6, -1);
        return Response.json({ data: { urlRedirects: { nodes: redirects.filter((r) => r.path === path) } } });
      }
      const index = redirects.findIndex((r) => r.id === variables.id);
      if (/urlRedirectDelete/.test(query)) redirects.splice(index, 1);
      if (/urlRedirectUpdate/.test(query)) redirects[index] = { id: variables.id, ...variables.urlRedirect };
      if (/urlRedirectCreate/.test(query)) redirects.push({ id: "r1", ...variables.urlRedirect });
      return Response.json({ data: { result: { userErrors: [] } } });
    }
  });
  const made = await applyFixes(shopify, connection, [op]);
  assert.equal(made.ok, true, made.error);
  assert.deepEqual(redirects[1], { id: "r1", path: "/products/old-widget", target: "/products/widget" });
  assert.equal(made.changes[0].before, null);
  assert.equal((await rollbackFixes(shopify, connection, made.changes)).ok, true);
  assert.equal(redirects.length, 1);
  const moved = await applyFixes(shopify, connection, [{ ...op, pageUrl: `${SITE}/pages/gone` }]);
  assert.equal(moved.ok, true, moved.error);
  assert.equal(redirects[0].target, "/products/widget");
  await rollbackFixes(shopify, connection, moved.changes);
  assert.deepEqual(redirects, [{ id: "r9", path: "/pages/gone", target: "/pages/old-home" }]);

  const hubRedirects = [{ id: "5", routePrefix: "/old-blog", destination: `${SITE}/blog`, redirectStyle: 301 }];
  const calls = [];
  const hubspot = createHubSpotAdapter({
    request: async (url, init = {}) => {
      const method = init.method || "GET";
      calls.push(`${method} ${new URL(url).pathname}`);
      if (url.includes("?slug=")) return Response.json({ results: [] });
      const id = new URL(url).pathname.split("/")[4];
      const index = hubRedirects.findIndex((r) => r.id === id);
      if (method === "GET") return Response.json({ results: hubRedirects, paging: {} });
      if (method === "POST") hubRedirects.push({ id: "6", ...JSON.parse(init.body) });
      if (method === "PATCH") Object.assign(hubRedirects[index], JSON.parse(init.body));
      if (method === "DELETE") hubRedirects.splice(index, 1);
      return Response.json({});
    }
  });
  const posted = await applyFixes(hubspot, connection, [{ ...op, pageUrl: `${SITE}/old-page/` }]);
  assert.equal(posted.ok, true, posted.error);
  assert.deepEqual(hubRedirects[1], {
    id: "6",
    routePrefix: "/old-page",
    destination: `${SITE}/products/widget`,
    redirectStyle: 301
  });
  await rollbackFixes(hubspot, connection, posted.changes);
  assert.equal(hubRedirects.length, 1);
  assert.ok(calls.includes("DELETE /cms/v3/url-redirects/6"));
  const patched = await applyFixes(hubspot, connection, [{ ...op, pageUrl: `${SITE}/old-blog` }]);
  assert.equal(patched.ok, true, patched.error);
  assert.equal(hubRedirects[0].destination, `${SITE}/products/widget`);
  await rollbackFixes(hubspot, connection, patched.changes);
  assert.equal(hubRedirects[0].destination, `${SITE}/blog`);
  assert.equal(hubspot.supportedKeys(connection, { kind: "post" }).includes("redirect"), false);
});

test("site tools: platform detection, guided steps, redirect suggestions and head JSON-LD blocks", () => {
  assert.equal(detectSitePlatform(REPORT_JSON), "ghost");
  assert.equal(
    detectSitePlatform({ pages: [{ static: { scripts: [{ src: "https://static1.squarespace.com/x.js" }] } }] }),
    "squarespace"
  );
  const steps = guidedSteps("squarespace", [
    { pageUrl: `${SITE}/about-us`, key: "title", value: "About" },
    { pageUrl: `${SITE}/about-us`, key: "jsonLd", value: '{"a":"</script>"}' }
  ]);
  assert.equal(steps[0].path, "/about-us");
  assert.ok(steps[0].steps.some((step) => step.includes('"SEO title" to: About')));
  assert.doesNotMatch(steps[0].code.slice(0, -9), /<\/script>/, "pasted code cannot close its script early");
  assert.equal(
    suggestRedirect(
      "/widgets-steel.html",
      REPORT_JSON.pages.map((page) => page.url)
    ),
    `${SITE}/widgets/steel`
  );
  assert.equal(
    suggestRedirect(
      "/zzz",
      REPORT_JSON.pages.map((page) => page.url)
    ),
    ""
  );
  const head = headWithJsonLd(headWithJsonLd("<b>", '{"x":1}'), '{"x":2}');
  assert.equal(jsonLdFromHead(head), '{"x":2}');
  assert.equal(headWithJsonLd(head, null), "<b>");
  assert.ok(buildSiteSchema(REPORT_JSON).includes('"inLanguage":"en"'));
});

test("Wix product fixes work on both Catalog V1 and Catalog V3 stores", async () => {
  const connection = { meta: {}, credentials: { accessToken: "wix-token" } };
  const op = { pageUrl: `${SITE}/product-page/steel-widget`, key: "title", value: "Steel widget | Acme" };
  for (const version of ["V1_CATALOG", "V3_CATALOG"]) {
    const v3 = version === "V3_CATALOG";
    const item = { id: "p1", name: "Steel widget", slug: "steel-widget", revision: "4", seoData: { tags: [] } };
    const calls = [];
    const wix = createWixAdapter({
      request: async (url, init = {}) => {
        const { pathname } = new URL(url);
        calls.push(`${init.method} ${pathname}`);
        if (pathname === "/stores/v3/provision/version") return Response.json({ catalogVersion: version });
        if (pathname.startsWith(v3 ? "/stores/v1/" : "/stores/v3/"))
          return Response.json({ message: "Wrong catalog version" }, { status: 428 });
        if (pathname.endsWith("/products/query")) {
          const { query } = JSON.parse(init.body);
          const slug = v3 ? query.filter.slug.$eq : JSON.parse(query.filter).slug;
          return Response.json({ products: slug === item.slug ? [item] : [] });
        }
        if (pathname.endsWith("/products/p1")) {
          if (init.method === "PATCH") {
            const { product } = JSON.parse(init.body);
            if (v3 && product.revision !== item.revision)
              return Response.json({ message: "revision must not be empty" }, { status: 400 });
            item.seoData = product.seoData;
            item.revision = String(Number(item.revision) + 1);
          }
          return Response.json({ product: item });
        }
        return Response.json({}, { status: 404 });
      }
    });
    const result = await applyFixes(wix, connection, [op]);
    assert.equal(result.ok, true, `${version}: ${result.error}`);
    assert.equal(wixSeoValues(item.seoData).title, op.value, `${version} writes the title`);
    const back = await rollbackFixes(wix, connection, result.changes);
    assert.equal(back.ok, true, `${version}: ${back.error}`);
    assert.equal(wixSeoValues(item.seoData).title, null, `${version} undo restores the old value`);
    assert.equal(
      calls.filter((call) => call.endsWith("/provision/version")).length,
      1,
      "the catalog version is asked once per batch"
    );
  }
});

/** @param {ReturnType<typeof world>} site */
async function ghostConnection({ call }) {
  const connected = await call("/api/fix-connections/ghost/token", {
    reportId: REPORT,
    adminUrl: "acme.ghost.io",
    adminKey: `${"a".repeat(24)}:${"b".repeat(64)}`
  });
  const { connectionId } = await connected.json();
  /** @param {Record<string, string>} fields */
  const apply = async (fields) => {
    const ops = Object.entries(fields).map(([key, value]) => ({ pageUrl: `${SITE}/about-us`, key, value }));
    const answer = await call(`/api/reports/${REPORT}/cms-fixes/apply`, { connectionId, ops });
    assert.equal(answer.status, 201, await answer.clone().text());
    return (await answer.json()).application.id;
  };
  const undo = (id, query = "") => call(`/api/reports/${REPORT}/cms-fixes/${id}/rollback${query}`, {});
  return { connectionId, apply, undo };
}

test("Undo is refused, with nothing written, while a newer change to the same field is in place", async (t) => {
  const site = world();
  t.after(site.restore);
  const { ghost, db } = site;
  const { apply, undo } = await ghostConnection(site);
  const older = await apply({ title: "First title", description: "Our description" });
  ghost.post.meta_title = "Typed by the owner";
  const newer = await apply({ title: "First title" });
  await db
    .prepare("UPDATE fix_applications SET applied_at = ? WHERE id = ?")
    .bind("2026-12-20T10:00:00.000Z", newer)
    .run();

  const writes = () => ghost.seen.filter((item) => item.method !== "GET").length;
  const before = writes();
  for (const query of ["", "?check=1"]) {
    const refused = await undo(older, query);
    assert.equal(refused.status, 409);
    const body = await refused.json();
    assert.equal(body.code, "CMS_UNDO_NEWER_FIRST");
    assert.equal(
      body.error,
      "A newer change from Dec 20, 2026 also set the title on /about-us. Undo that one first, then undo this one."
    );
  }
  assert.equal(writes(), before);
  assert.equal(ghost.post.meta_description, "Our description");

  assert.equal((await undo(newer)).status, 200);
  assert.equal((await undo(older)).status, 200);
  assert.equal(ghost.post.meta_title, "Typed by the owner");
  assert.equal(ghost.post.meta_description, null);
});

test("changes to different fields, and newer ones already undone, do not hold an older Undo back", async (t) => {
  const site = world();
  t.after(site.restore);
  const { ghost } = site;
  const { apply, undo } = await ghostConnection(site);
  const title = await apply({ title: "First title" });
  await apply({ description: "Our description" });
  assert.equal((await undo(title)).status, 200);
  assert.equal(ghost.post.meta_title, null);
  assert.equal(ghost.post.meta_description, "Our description");

  const second = await apply({ title: "Second title" });
  const third = await apply({ title: "Third title" });
  assert.equal((await undo(third)).status, 200);
  assert.equal((await undo(second)).status, 200);

  const fourth = await apply({ title: "Fourth title" });
  const fifth = await apply({ title: "Fifth title" });
  ghost.post.meta_title = "The owner's own";
  const moved = await undo(fifth);
  assert.equal((await moved.json()).application.status, "partially_rolled_back");
  assert.equal((await undo(fourth)).status, 200, "the newer change left the field to the owner's edit");
  assert.equal(ghost.post.meta_title, "The owner's own");
});

test("Revert all undoes overlapping changes newest first, and holds the older one back when the newer fails", async (t) => {
  const site = world();
  t.after(site.restore);
  const { ghost, db } = site;
  const { connectionId, apply } = await ghostConnection(site);
  const revert = async () => (await site.call(`/api/fix-connections/${connectionId}/revert-all`, {})).json();
  const older = await apply({ title: "First title" });
  const newer = await apply({ title: "Second title" });
  await db.prepare("UPDATE fix_applications SET status = 'applying' WHERE id = ?").bind(newer).run();
  const held = await revert();
  assert.equal(held.ok, false);
  assert.equal(held.held, 1);
  assert.match(held.newerFirst, /^A newer change from .* also set the title on \/about-us\./);
  assert.equal(ghost.post.meta_title, "Second title");
  assert.equal(db.rows("SELECT status FROM fix_applications WHERE id = ?", older)[0].status, "applied");

  await db.prepare("UPDATE fix_applications SET status = 'applied' WHERE id = ?").bind(newer).run();
  const all = await revert();
  assert.equal(all.ok, true);
  assert.equal(all.held, 0);
  assert.equal(ghost.post.meta_title, null);
});

test("Try undo again leaves alone what the first try already put back", async (t) => {
  const site = world();
  t.after(site.restore);
  const { ghost, db } = site;
  const { apply, undo } = await ghostConnection(site);
  const both = await apply({ title: "Our title", description: "Our description" });
  ghost.post.meta_description = "The owner's own";
  assert.equal((await (await undo(both)).json()).application.status, "partially_rolled_back");
  assert.equal(ghost.post.meta_title, null);

  ghost.post.meta_title = "Our title";
  await undo(both);
  assert.equal(ghost.post.meta_title, "Our title", "the title was undone once; what it holds now is not ours to take");
  const [row] = await db.rows("SELECT result_json FROM fix_applications WHERE id = ?", both);
  assert.deepEqual(
    JSON.parse(row.result_json).changedSince.map((change) => change.key),
    ["description"]
  );
});
