import assert from "node:assert/strict";
import test from "node:test";
import { escapeHtml } from "../html.js";
import { applyFixes, previewFixes, rollbackFixes, verifyLive } from "./engine.js";
import {
  FIELD_KEYS,
  fieldsFromSnippet,
  liveFieldMatches,
  opKey,
  opsFromRepairItems,
  readHeadFields,
  sameFieldValue,
  validateOp
} from "./ops.js";
import { createShopifyAdapter, normalizeShopDomain, shopifyOAuthHmacMessage, shopifyPathTarget } from "./shopify.js";
import { createWebflowAdapter, webflowSiteHosts } from "./webflow.js";
import { restRootFromLinkHeader } from "./wordpress.js";

function prng(seed) {
  let state = seed >>> 0 || 1;
  const next = () => {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    return (state >>> 0) / 4294967296;
  };
  return {
    next,
    int: (max) => Math.floor(next() * max),
    pick: (list) => list[Math.floor(next() * list.length)],
    bool: () => next() < 0.5
  };
}

const ALPHABET = ["a", "Z", "9", " ", "&", "<", ">", '"', "'", "é", "—", "€", "😀", "/", "?", "#", ";", "&amp;"];

function randomText(rand, min = 1, max = 40) {
  let out = "";
  const length = min + rand.int(max - min + 1);
  for (let index = 0; index < length; index += 1) out += rand.pick(ALPHABET);
  return out.replace(/\s+/g, " ").trim() || "x";
}

const SITE = "https://shop.example";
const PAGES = ["/", "/about", "/pricing", "/blog/post-1", "/products/widget"].map((path) => `${SITE}${path}`);
const TEXT_KEYS = ["title", "description", "og:title", "og:description"];

function randomValue(rand, key, pageUrl) {
  if (key === "canonical") return `${pageUrl}${rand.bool() ? "" : "?ref=1"}`;
  if (key === "og:image") return `${SITE}/img/${rand.int(100)}.png`;
  if (key === "jsonLd")
    return JSON.stringify({ "@context": "https://schema.org", "@type": "WebPage", name: randomText(rand) });
  return `v ${randomText(rand)}`;
}

function fakeCms(initial = {}, options = {}) {
  const store = structuredClone(initial);
  const log = { writes: 0, reads: 0 };
  let writesUntilFailure = options.failOnWrite ?? Infinity;
  return {
    store,
    log,
    adapter: {
      provider: "fake",
      label: "Fake CMS",
      supportedKeys: () => FIELD_KEYS,
      async resolve(connection, pageUrl) {
        return { ok: true, target: { id: pageUrl, kind: "page", label: pageUrl, adminUrl: "" } };
      },
      async read(connection, target, keys) {
        log.reads += 1;
        return Object.fromEntries(keys.map((key) => [key, store[target.id]?.[key] ?? null]));
      },
      async write(connection, target, values) {
        log.writes += 1;
        writesUntilFailure -= 1;
        const entries = Object.entries(values);
        if (writesUntilFailure === -1 || (options.stayDown && writesUntilFailure < 0)) {
          if (options.partialWrite && entries.length) {
            store[target.id] = { ...store[target.id], [entries[0][0]]: entries[0][1] };
            if (entries[0][1] === null) delete store[target.id][entries[0][0]];
          }
          throw new Error("boom");
        }
        store[target.id] = { ...store[target.id] };
        for (const [key, value] of entries) {
          if (value === null) delete store[target.id][key];
          else store[target.id][key] = value;
        }
      }
    }
  };
}

const connection = { id: "c1", siteHost: "shop.example" };

function randomWorld(rand) {
  const initial = {};
  for (const page of PAGES) {
    initial[page] = {};
    for (const key of FIELD_KEYS) if (rand.bool()) initial[page][key] = randomValue(rand, key, page);
  }
  const ops = [];
  const seen = new Set();
  const count = 1 + rand.int(10);
  for (let index = 0; index < count; index += 1) {
    const pageUrl = rand.pick(PAGES);
    const key = rand.pick(FIELD_KEYS);
    if (seen.has(`${pageUrl}${key}`)) continue;
    seen.add(`${pageUrl}${key}`);
    ops.push({ pageUrl, key, value: randomValue(rand, key, pageUrl), issueIds: [`issue-${index}`] });
  }
  return { initial, ops };
}

function normalizedStore(store) {
  return JSON.parse(JSON.stringify(store));
}

test("property: snippet values survive escapeHtml and come back out of fieldsFromSnippet", () => {
  for (let seed = 1; seed <= 300; seed += 1) {
    const rand = prng(seed);
    const title = randomText(rand);
    const description = randomText(rand);
    const snippet = `<title>${escapeHtml(title)}</title>\n<meta name="description" content="${escapeHtml(description)}" />`;
    const fields = fieldsFromSnippet(snippet);
    assert.equal(fields.title, title, `seed ${seed}`);
    assert.equal(fields.description, description, `seed ${seed}`);
  }
});

test("property: apply then rollback leaves the CMS exactly as it was", async () => {
  for (let seed = 1; seed <= 200; seed += 1) {
    const rand = prng(seed);
    const { initial, ops } = randomWorld(rand);
    const cms = fakeCms(initial);
    const applied = await applyFixes(cms.adapter, connection, ops);
    assert.equal(applied.ok, true, `seed ${seed}: ${applied.error}`);
    for (const op of ops) {
      const stored = cms.store[op.pageUrl][op.key];
      assert.ok(stored !== undefined, `seed ${seed}: ${op.key} written`);
    }
    const rolled = await rollbackFixes(cms.adapter, connection, applied.changes);
    assert.equal(rolled.ok, true, `seed ${seed}`);
    assert.deepEqual(normalizedStore(cms.store), normalizedStore(initial), `seed ${seed}`);
  }
});

test("property: a write that fails part way leaves every page as it was before", async () => {
  for (let seed = 1; seed <= 200; seed += 1) {
    const rand = prng(seed);
    const { initial, ops } = randomWorld(rand);
    const pagesTouched = new Set(
      ops.filter((op) => !sameFieldValue(op.key, initial[op.pageUrl][op.key] ?? null, op.value)).map((op) => op.pageUrl)
    ).size;
    const cms = fakeCms(initial, { failOnWrite: rand.int(pagesTouched), partialWrite: rand.bool() });
    const result = await applyFixes(cms.adapter, connection, ops);
    if (result.ok) {
      assert.ok(result.noop || result.changes.length < 1 || pagesTouched === 0, `seed ${seed}`);
      continue;
    }
    assert.equal(result.code, "CMS_WRITE_FAILED", `seed ${seed}`);
    assert.equal(result.rolledBack, true, `seed ${seed}`);
    assert.deepEqual(normalizedStore(cms.store), normalizedStore(initial), `seed ${seed}`);
  }
});

test("property: if the CMS stays down mid-apply, the saved snapshot still undoes everything once it is back", async () => {
  for (let seed = 1; seed <= 200; seed += 1) {
    const rand = prng(seed);
    const { initial, ops } = randomWorld(rand);
    const pagesTouched = new Set(ops.map((op) => op.pageUrl)).size;
    const cms = fakeCms(initial, { failOnWrite: rand.int(pagesTouched), partialWrite: rand.bool(), stayDown: true });
    let snapshot = null;
    const result = await applyFixes(cms.adapter, connection, ops, {
      saveSnapshot: async (changes) => {
        snapshot = structuredClone(changes);
      }
    });
    if (result.ok) continue;
    assert.equal(result.rolledBack, cms.log.writes === 1, `seed ${seed}`);
    const healthy = fakeCms(cms.store);
    const rolled = await rollbackFixes(healthy.adapter, connection, snapshot);
    assert.deepEqual(rolled.changedSince, [], `seed ${seed}`);
    assert.deepEqual(normalizedStore(healthy.store), normalizedStore(initial), `seed ${seed}`);
  }
});

test("property: rollback never overwrites a field someone edited after the apply", async () => {
  for (let seed = 1; seed <= 200; seed += 1) {
    const rand = prng(seed);
    const { initial, ops } = randomWorld(rand);
    const cms = fakeCms(initial);
    const applied = await applyFixes(cms.adapter, connection, ops);
    const edited = new Map();
    for (const change of applied.changes) {
      if (rand.bool()) {
        const value = `${randomValue(rand, change.key, change.pageUrl)} edited`;
        const finalValue = change.key === "jsonLd" ? JSON.stringify({ edited: value }) : value;
        cms.store[change.pageUrl][change.key] = finalValue;
        edited.set(opKey(change), finalValue);
      }
    }
    const rolled = await rollbackFixes(cms.adapter, connection, applied.changes);
    assert.equal(rolled.changedSince.length, edited.size, `seed ${seed}`);
    for (const change of applied.changes) {
      const now = cms.store[change.pageUrl]?.[change.key] ?? null;
      if (edited.has(opKey(change))) assert.equal(now, edited.get(opKey(change)), `seed ${seed}: kept edit`);
      else assert.equal(now, change.before, `seed ${seed}: restored`);
    }
  }
});

test("property: when the CMS rewrites a value on save, we record what it stored so undo still works", async () => {
  for (let seed = 1; seed <= 150; seed += 1) {
    const rand = prng(seed);
    const { initial, ops: raw } = randomWorld(rand);
    const ops = raw.map((op) => (TEXT_KEYS.includes(op.key) ? { ...op, value: `NEW ${op.value} tail` } : op));
    const cms = fakeCms(initial);
    const write = cms.adapter.write;
    cms.adapter.write = (conn, target, values) =>
      write(
        conn,
        target,
        Object.fromEntries(
          Object.entries(values).map(([key, value]) => [
            key,
            typeof value === "string" && value.startsWith("NEW ") ? value.slice(0, 12) : value
          ])
        )
      );
    const applied = await applyFixes(cms.adapter, connection, ops);
    for (const change of applied.changes) {
      assert.equal(cms.store[change.pageUrl][change.key] ?? null, change.after, `seed ${seed}`);
    }
    const rolled = await rollbackFixes(cms.adapter, connection, applied.changes);
    assert.deepEqual(rolled.changedSince, [], `seed ${seed}`);
    assert.deepEqual(normalizedStore(cms.store), normalizedStore(initial), `seed ${seed}`);
  }
});

test("property: applying the same fixes twice writes nothing the second time", async () => {
  for (let seed = 1; seed <= 150; seed += 1) {
    const rand = prng(seed);
    const { initial, ops } = randomWorld(rand);
    const cms = fakeCms(initial);
    await applyFixes(cms.adapter, connection, ops);
    const writes = cms.log.writes;
    const again = await applyFixes(cms.adapter, connection, ops);
    assert.equal(again.ok, true);
    assert.equal(again.noop, true, `seed ${seed}`);
    assert.equal(cms.log.writes, writes, `seed ${seed}`);
  }
});

test("property: a CMS edit between preview and apply blocks the whole apply", async () => {
  for (let seed = 1; seed <= 150; seed += 1) {
    const rand = prng(seed);
    const { initial, ops } = randomWorld(rand);
    const cms = fakeCms(initial);
    const preview = await previewFixes(cms.adapter, connection, ops);
    const expectedBefore = Object.fromEntries(preview.rows.map((row) => [opKey(row), row.before]));
    const victim = rand.pick(preview.rows);
    cms.store[victim.pageUrl][victim.key] = victim.key === "jsonLd" ? '{"other":true}' : "changed by an editor";
    const snapshot = normalizedStore(cms.store);
    const result = await applyFixes(cms.adapter, connection, ops, { expectedBefore });
    assert.equal(result.code, "CMS_CHANGED_SINCE_PREVIEW", `seed ${seed}`);
    assert.deepEqual(normalizedStore(cms.store), snapshot, `seed ${seed}`);
  }
});

test("property: no op can point at another site or set a cross-site canonical", () => {
  for (let seed = 1; seed <= 300; seed += 1) {
    const rand = prng(seed);
    const otherHost = `https://${rand.pick(["evil.example", "shop.example.evil.test", "xshop.example"])}`;
    assert.equal(validateOp({ pageUrl: `${otherHost}/a`, key: "title", value: "x" }, "shop.example").ok, false);
    assert.equal(
      validateOp({ pageUrl: `${SITE}/a`, key: "canonical", value: `${otherHost}/a` }, "shop.example").ok,
      false
    );
    assert.equal(
      validateOp({ pageUrl: `${SITE}/a`, key: rand.pick(["robots", "", "__proto__"]), value: "x" }).ok,
      false
    );
  }
  assert.equal(
    validateOp({ pageUrl: "https://www.shop.example/a", key: "title", value: "ok" }, "shop.example").ok,
    true
  );
  assert.equal(validateOp({ pageUrl: `${SITE}/a`, key: "og:image", value: "javascript:alert(1)" }).ok, false);
  assert.equal(validateOp({ pageUrl: `${SITE}/a`, key: "jsonLd", value: "{not json" }).ok, false);
  for (const nasty of ["<<script>script>alert(1)<</script>/script>", "<scr<script>ipt>x", "a <b>c</b> d"]) {
    assert.doesNotMatch(validateOp({ pageUrl: `${SITE}/a`, key: "title", value: nasty }).op?.value || "", /[<>]/);
  }
  assert.equal(validateOp({ pageUrl: `${SITE}/a`, key: "title", value: "Mugs < $5 > cups" }).op.value, "Mugs $5 cups");
});

test("repair items become ops, and a placeholder share image is never written", () => {
  const ops = opsFromRepairItems([
    {
      issueId: "i1",
      pageUrl: `${SITE}/about#team`,
      snippet: '<meta name="description" content="Tom &amp; Jerry&#39;s shop" />'
    },
    {
      issueId: "i2",
      pageUrl: `${SITE}/`,
      snippet:
        '<!-- The audited page had no working og:image. Create https://shop.example/og-image.png (1200x630) or replace it with your real share image. -->\n<meta property="og:title" content="Shop" />\n<meta property="og:image" content="https://shop.example/og-image.png" />'
    },
    {
      issueId: "i3",
      pageUrl: `${SITE}/`,
      snippet: '<script type="application/ld+json">\n{"@type":"WebSite"}\n</script>'
    },
    { issueId: "i4", pageUrl: `${SITE}/`, snippet: "<h1>Heading</h1>" },
    { issueId: "i5", pageUrl: `${SITE}/about`, snippet: "<title>About</title>" }
  ]);
  assert.deepEqual(
    ops.map((op) => [op.pageUrl, op.key, op.value]),
    [
      [`${SITE}/about`, "description", "Tom & Jerry's shop"],
      [`${SITE}/`, "og:title", "Shop"],
      [`${SITE}/`, "jsonLd", '{"@type":"WebSite"}'],
      [`${SITE}/about`, "title", "About"]
    ]
  );
});

test("live verification reads the rendered head and allows a theme's site-name suffix", async () => {
  const html = `<html><head><title>Widgets – Acme</title><meta content="Buy widgets" name="description"><link rel="canonical" href="https://shop.example/w"><script type="application/ld+json">{"@type": "WebSite", "name":"A"}</script></head><body><title>ignored</title></body></html>`;
  const fields = readHeadFields(html);
  assert.equal(fields.description, "Buy widgets");
  assert.equal(liveFieldMatches("title", "Widgets", fields), true);
  assert.equal(liveFieldMatches("title", "Widget", fields), false);
  const result = await verifyLive(
    async () => html,
    [
      { pageUrl: `${SITE}/w`, key: "jsonLd", after: '{"@type":"WebSite","name":"A"}' },
      { pageUrl: `${SITE}/w`, key: "canonical", after: "https://shop.example/w" },
      { pageUrl: `${SITE}/w`, key: "description", after: "Something else" }
    ]
  );
  assert.deepEqual(
    result.results.map((item) => item.ok),
    [true, true, false]
  );
  const down = await verifyLive(async () => {
    throw new Error("HTTP 503");
  }, [{ pageUrl: `${SITE}/w`, key: "title", after: "x" }]);
  assert.equal(down.ok, false);
  assert.equal(down.results[0].error, "HTTP 503");
});

test("unsupported fields are listed with a reason and never written", async () => {
  const cms = fakeCms({});
  cms.adapter.supportedKeys = () => ["title"];
  const ops = [
    { pageUrl: `${SITE}/a`, key: "title", value: "A" },
    { pageUrl: `${SITE}/a`, key: "canonical", value: `${SITE}/a` }
  ];
  const preview = await previewFixes(cms.adapter, connection, ops);
  assert.equal(preview.rows.length, 1);
  assert.match(preview.unsupported[0].reason, /cannot set the canonical URL/);
  const applied = await applyFixes(cms.adapter, connection, ops);
  assert.equal(applied.ok, false);
  assert.equal(cms.log.writes, 0);
});

test("Shopify URLs map to the right resource, locale prefixes included", () => {
  assert.deepEqual(shopifyPathTarget("https://s.example/products/red-mug"), { kind: "product", handle: "red-mug" });
  assert.deepEqual(shopifyPathTarget("https://s.example/en-ca/collections/mugs"), {
    kind: "collection",
    handle: "mugs"
  });
  assert.deepEqual(shopifyPathTarget("https://s.example/collections/mugs/products/red-mug"), {
    kind: "product",
    handle: "red-mug"
  });
  assert.deepEqual(shopifyPathTarget("https://s.example/blogs/news/launch"), {
    kind: "article",
    handle: "launch",
    blog: "news"
  });
  assert.deepEqual(shopifyPathTarget("https://s.example/"), { kind: "home" });
  assert.equal(shopifyPathTarget("https://s.example/cart"), null);
  assert.equal(normalizeShopDomain("https://My-Store.myshopify.com/admin"), "my-store.myshopify.com");
  assert.equal(normalizeShopDomain("my-store"), "my-store.myshopify.com");
  assert.equal(normalizeShopDomain("evil.com/x.myshopify.com"), "");
  assert.equal(
    shopifyOAuthHmacMessage("?shop=a.myshopify.com&hmac=abc&code=1&timestamp=2&state=s"),
    "code=1&shop=a.myshopify.com&state=s&timestamp=2"
  );
});

test("Shopify adapter writes SEO metafields, keeps an existing metafield type, and deletes on undo", async () => {
  const calls = [];
  const metafields = { "global.title_tag": { value: "Old", type: "string" } };
  const request = async (url, init) => {
    const { query, variables } = JSON.parse(init.body);
    calls.push({ url, query, variables });
    if (query.includes("productByIdentifier")) {
      return Response.json({ data: { item: { id: "gid://shopify/Product/7", title: "Mug" } } });
    }
    if (query.includes("metafieldsSet")) {
      for (const field of variables.metafields) metafields[`${field.namespace}.${field.key}`] = field;
      return Response.json({ data: { metafieldsSet: { userErrors: [] } } });
    }
    if (query.includes("metafieldsDelete")) {
      for (const field of variables.metafields) delete metafields[`${field.namespace}.${field.key}`];
      return Response.json({ data: { metafieldsDelete: { userErrors: [] } } });
    }
    const node = {};
    if (query.includes('"title_tag"')) node.f0 = metafields["global.title_tag"] || null;
    if (query.includes('"description_tag"')) node.f1 = metafields["global.description_tag"] || null;
    return Response.json({ data: { node } });
  };
  const adapter = createShopifyAdapter({ request });
  const shop = { id: "s", siteHost: "s.example", meta: { shop: "s.myshopify.com" }, credentials: { accessToken: "t" } };
  const ops = [
    { pageUrl: "https://s.example/products/mug", key: "title", value: "Red mug" },
    { pageUrl: "https://s.example/products/mug", key: "description", value: "A red mug" }
  ];
  const applied = await applyFixes(adapter, shop, ops);
  assert.equal(applied.ok, true);
  const set = calls.find((call) => call.query.includes("metafieldsSet")).variables.metafields;
  assert.deepEqual(
    set.map((field) => [field.key, field.type, field.value]),
    [
      ["title_tag", "string", "Red mug"],
      ["description_tag", "single_line_text_field", "A red mug"]
    ]
  );
  assert.ok(calls.every((call) => call.url === "https://s.myshopify.com/admin/api/2026-10/graphql.json"));
  const rolled = await rollbackFixes(adapter, shop, applied.changes);
  assert.equal(rolled.ok, true);
  assert.equal(metafields["global.title_tag"].value, "Old");
  assert.equal(metafields["global.description_tag"], undefined);
  const home = await previewFixes(adapter, shop, [{ pageUrl: "https://s.example/", key: "title", value: "Home" }]);
  assert.equal(home.rows.length, 0);
  assert.equal(home.unsupported.length, 1);
});

test("Webflow adapter keeps untouched SEO fields, and refuses to publish over other unpublished work", async () => {
  const page = {
    id: "p1",
    title: "About",
    publishedPath: "/about",
    seo: { title: "Old title", description: "Keep me" },
    openGraph: { title: "", titleCopied: true, description: "", descriptionCopied: true }
  };
  const site = {
    id: "site1",
    lastUpdated: "2026-11-30T10:00:00Z",
    lastPublished: "2026-11-29T10:00:00Z",
    customDomains: []
  };
  const puts = [];
  let published = 0;
  const request = async (url, init = {}) => {
    const path = new URL(url).pathname;
    if (path === "/v2/sites/site1/pages") return Response.json({ pages: [page], pagination: { total: 1 } });
    if (path === "/v2/pages/p1" && init.method === "PUT") {
      const body = JSON.parse(init.body);
      puts.push(body);
      Object.assign(page, body);
      return Response.json(page);
    }
    if (path === "/v2/pages/p1") return Response.json(page);
    if (path === "/v2/sites/site1") return Response.json(site);
    if (path === "/v2/sites/site1/publish") {
      published += 1;
      return Response.json({});
    }
    return new Response("{}", { status: 404 });
  };
  const adapter = createWebflowAdapter({ request });
  const conn = { id: "w", siteHost: "w.example", meta: { siteId: "site1" }, credentials: { accessToken: "t" } };
  const ops = [{ pageUrl: "https://w.example/about/", key: "title", value: "New title" }];
  const blocked = await applyFixes(adapter, conn, ops, { publish: true });
  assert.equal(blocked.code, "WEBFLOW_UNPUBLISHED_CHANGES");
  assert.equal(puts.length, 0);
  const applied = await applyFixes(adapter, conn, ops, { publish: false });
  assert.equal(applied.ok, true);
  assert.deepEqual(puts[0].seo, { title: "New title", description: "Keep me" });
  assert.equal(published, 0);
  site.lastPublished = "2026-12-01T00:00:00Z";
  await rollbackFixes(adapter, conn, applied.changes, { publish: true });
  assert.equal(page.seo.title, "Old title");
  assert.equal(published, 1);
  assert.deepEqual(webflowSiteHosts({ shortName: "acme", customDomains: [{ url: "www.acme.com" }] }), [
    "acme.com",
    "acme.webflow.io"
  ]);
});

test("WordPress REST root comes from the Link header, with the standard path as fallback", () => {
  assert.equal(
    restRootFromLinkHeader('<https://wp.example/wp-json/>; rel="https://api.w.org/"', "https://wp.example"),
    "https://wp.example/wp-json/"
  );
  assert.equal(restRootFromLinkHeader("", "https://wp.example/blog"), "https://wp.example/wp-json/");
});
