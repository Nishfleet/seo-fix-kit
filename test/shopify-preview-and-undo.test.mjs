import assert from "node:assert/strict";
import test from "node:test";
import { applyFixes, previewFixes, rollbackFixes } from "../shared/fix-apply/engine.js";
import {
  createShopifyAdapter,
  robotsLiquid,
  scriptSafeJson,
  SHOPIFY_ROBOTS_FILE
} from "../shared/fix-apply/shopify.js";

const SHOP = "https://acme-widgets.example";
const CONNECTION = {
  siteHost: "acme-widgets.example",
  meta: { shop: "acme.myshopify.com" },
  credentials: { accessToken: "t" }
};
const PRODUCT = "gid://shopify/Product/1";
const SEO = { title: "global.title_tag", description: "global.description_tag", jsonLd: "seofixkit.json_ld" };

let seed = 20261226;
const random = (limit) => (seed = (seed * 48271) % 2147483647) % limit;
const WORDS = [
  "Crème brûlée",
  "日本語の説明",
  'say "hello"',
  "it's",
  "Tom &amp; Jerry",
  "a & b",
  "100% café",
  "Ünïcode",
  "{x}",
  "😀"
];
const phrase = (max = 12) => Array.from({ length: 1 + random(max) }, () => WORDS[random(WORDS.length)]).join(" ");

function store() {
  const state = { metafields: {}, translations: {}, redirects: [], files: {}, media: [], fail: null, seq: 0 };
  const source = { meta_title: "Main title", meta_description: "Main description" };
  const request = async (url, init) => {
    const { query, variables: v } = JSON.parse(init.body);
    const answer = (data) => Response.json({ data });
    const broken = state.fail?.(query);
    if (broken) return broken;
    const ok = () => answer({ result: { userErrors: [] } });
    if (/productByIdentifier/.test(query)) return answer({ item: { id: PRODUCT, title: "Widget" } });
    if (/translatableResource/.test(query))
      return answer({
        translatableResource: {
          translatableContent: Object.entries(source).map(([key, value]) => ({ key, value, digest: `d-${key}` })),
          translations: Object.entries(state.translations).map(([key, value]) => ({ key, value }))
        }
      });
    if (/translationsRegister/.test(query)) {
      for (const item of v.translations) state.translations[item.key] = item.value;
      return ok();
    }
    if (/translationsRemove/.test(query)) {
      for (const key of v.keys) delete state.translations[key];
      return ok();
    }
    if (/urlRedirects\(/.test(query)) {
      const wanted = /^path:'(.*)'$/.exec(v.query)?.[1];
      return answer({ urlRedirects: { nodes: state.redirects.filter((r) => !wanted || r.path === wanted) } });
    }
    if (/urlRedirectCreate/.test(query)) {
      state.redirects.push({ id: `r${++state.seq}`, ...v.urlRedirect });
      return ok();
    }
    if (/urlRedirectUpdate/.test(query)) {
      Object.assign(
        state.redirects.find((r) => r.id === v.id),
        v.urlRedirect
      );
      return ok();
    }
    if (/urlRedirectDelete/.test(query)) {
      state.redirects = state.redirects.filter((r) => r.id !== v.id);
      return ok();
    }
    if (/themes\(/.test(query)) {
      const content = state.files[SHOPIFY_ROBOTS_FILE];
      const nodes = content === undefined ? [] : [{ filename: SHOPIFY_ROBOTS_FILE, body: { content } }];
      return answer({ themes: { nodes: [{ id: "gid://shopify/OnlineStoreTheme/1", files: { nodes } }] } });
    }
    if (/themeFilesUpsert/.test(query)) {
      state.files[v.files[0].filename] = v.files[0].body.value;
      return ok();
    }
    if (/themeFilesDelete/.test(query)) {
      delete state.files[v.files[0]];
      return ok();
    }
    if (/HasMetafields/.test(query)) {
      const node = {};
      for (const [, alias, ns, key] of query.matchAll(/(f\d+): metafield\(namespace: "([^"]+)", key: "([^"]+)"\)/g))
        node[alias] = state.metafields[`${ns}.${key}`] ?? null;
      return answer({ node });
    }
    if (/metafieldsSet/.test(query)) {
      const bad = v.metafields.find((m) => m.type === "single_line_text_field" && /\n/.test(m.value));
      if (bad) return answer({ metafieldsSet: { userErrors: [{ message: "Value must be a single line." }] } });
      for (const m of v.metafields) state.metafields[`${m.namespace}.${m.key}`] = { value: m.value, type: m.type };
      return answer({ metafieldsSet: { userErrors: [] } });
    }
    if (/metafieldsDelete/.test(query)) {
      for (const m of v.metafields) delete state.metafields[`${m.namespace}.${m.key}`];
      return answer({ metafieldsDelete: { userErrors: [] } });
    }
    if (/media\(first/.test(query))
      return answer({
        node: { media: { nodes: state.media.map((m) => ({ id: m.id, alt: m.alt, image: { url: m.url } })) } }
      });
    if (/fileUpdate/.test(query)) {
      for (const file of v.files) state.media.find((m) => m.id === file.id).alt = file.alt;
      return answer({ fileUpdate: { userErrors: [] } });
    }
    throw new Error(`unexpected query ${query}`);
  };
  const adapter = createShopifyAdapter({ request, themeWrites: true, translationWrites: true });
  const snapshot = () =>
    structuredClone({
      metafields: state.metafields,
      translations: state.translations,
      redirects: state.redirects.map(({ path, target }) => ({ path, target })),
      files: state.files,
      alts: state.media.map((m) => m.alt || "")
    });
  return { state, adapter, snapshot };
}

async function roundTrip({ adapter, snapshot }, ops) {
  const before = snapshot();
  const preview = await previewFixes(adapter, CONNECTION, ops);
  assert.deepEqual(preview.unsupported, []);
  const result = await applyFixes(adapter, CONNECTION, ops, { expectedBefore: preview.rows });
  assert.equal(result.ok, true, result.error);
  for (const change of result.changes) {
    assert.equal(change.requested, undefined, `${change.key} was stored as previewed`);
    const row = preview.rows.find((each) => each.key === change.key && each.pageUrl === change.pageUrl);
    assert.equal(change.before, row.before);
    assert.equal(change.after, row.after);
  }
  const applied = snapshot();
  const back = await rollbackFixes(adapter, CONNECTION, structuredClone(result.changes));
  assert.equal(back.ok, true, JSON.stringify(back.failed));
  assert.deepEqual(snapshot(), before);
  return { preview, result, applied };
}

const product = (key, value) => ({ pageUrl: `${SHOP}/products/widget`, key, value });

test("Shopify product fields: any mix of awkward or absent old and new values applies and undoes exactly", async () => {
  for (let run = 0; run < 60; run += 1) {
    const shop = store();
    for (const [key, name] of Object.entries(SEO))
      if (random(2))
        shop.state.metafields[name] =
          key === "jsonLd"
            ? { value: scriptSafeJson(JSON.stringify({ name: phrase(3) })), type: "multi_line_text_field" }
            : { value: `  ${phrase()}`, type: random(2) ? "single_line_text_field" : "string" };
    shop.state.media = [
      { id: "m1", url: "https://cdn.shopify.com/s/files/shirt.jpg?v=1", alt: random(2) ? phrase() : "" }
    ];
    await roundTrip(shop, [
      product("title", phrase(6)),
      product("description", phrase()),
      product("jsonLd", JSON.stringify({ "@type": "Product", name: `${phrase(3)} </script>` })),
      product("robots", "noindex, nofollow"),
      product("alt:https://cdn.shopify.com/s/files/shirt_600x.jpg", phrase(3))
    ]);
  }
});

test("Shopify robots: hiding a page reads back as noindex, nofollow, which is what the store serves", async () => {
  const shop = store();
  const result = await applyFixes(shop.adapter, CONNECTION, [product("robots", "noindex, follow")]);
  assert.equal(result.ok, true, result.error);
  assert.equal(result.changes[0].after, "noindex, nofollow");
  const back = await rollbackFixes(shop.adapter, CONNECTION, result.changes);
  assert.equal(back.ok, true);
  assert.deepEqual(shop.state.metafields, {});
});

test("Shopify robots.txt: undo puts a theme's own Liquid template back as it was, not as plain text", async () => {
  const liquid = "{% for group in robots.default_groups %}\n  {{- group.user_agent }}\n{% endfor %}\n";
  const raws = "{% raw %}a{% endraw %}\n{{ shop.url }}\n{% raw %}b{% endraw %}\n";
  const ops = [{ pageUrl: `${SHOP}/robots.txt`, key: "robotsTxt", value: "User-agent: *\nDisallow: /cart\n" }];
  for (const file of [liquid, raws, undefined, robotsLiquid("User-agent: *\nDisallow:\n")]) {
    const shop = store();
    if (file !== undefined) shop.state.files[SHOPIFY_ROBOTS_FILE] = file;
    await roundTrip(shop, ops);
  }
});

test("Shopify redirect: a target with a fragment or query is written and restored whole", async () => {
  const ops = [{ pageUrl: `${SHOP}/old`, key: "redirect", value: `${SHOP}/new?a=1#top` }];
  const shop = store();
  shop.state.redirects = [{ id: "r0", path: "/old", target: "/collections/all?x=1#grid" }];
  const { applied } = await roundTrip(shop, ops);
  assert.equal(applied.redirects[0].target, "/new?a=1#top");
  await roundTrip(store(), ops);
});

test("Shopify translations: absent and existing translations both restore", async () => {
  for (const existing of [{}, { meta_title: "Ancien « titre »" }]) {
    const shop = store();
    Object.assign(shop.state.translations, existing);
    await roundTrip(shop, [
      { pageUrl: `${SHOP}/fr/products/widget`, key: "title", value: "Titre & détails" },
      { pageUrl: `${SHOP}/fr/products/widget`, key: "description", value: "L'été" }
    ]);
  }
});

test("Shopify images: the alt text goes on the picture with that file name, and a tie changes nothing", async () => {
  const shop = store();
  shop.state.media = [
    { id: "png", url: "https://cdn.shopify.com/s/files/shirt.png", alt: "png" },
    { id: "jpg", url: "https://cdn.shopify.com/s/files/shirt.jpg", alt: "jpg" }
  ];
  const { applied } = await roundTrip(shop, [product("alt:https://cdn.shopify.com/s/files/shirt_600x.jpg", "Blue")]);
  assert.deepEqual(applied.alts, ["png", "Blue"]);
  const tie = await applyFixes(shop.adapter, CONNECTION, [
    product("alt:https://cdn.shopify.com/s/files/shirt.webp", "Red")
  ]);
  assert.equal(tie.ok, false);
  assert.deepEqual(shop.snapshot().alts, ["png", "jpg"]);
});

test("Shopify: a customer's edit after preview or after apply is never overwritten", async () => {
  const shop = store();
  const ops = [product("title", "New title")];
  const preview = await previewFixes(shop.adapter, CONNECTION, ops);
  shop.state.metafields[SEO.title] = { value: "Mine", type: "single_line_text_field" };
  const held = await applyFixes(shop.adapter, CONNECTION, ops, { expectedBefore: preview.rows });
  assert.equal(held.code, "CMS_CHANGED_SINCE_PREVIEW");
  const result = await applyFixes(shop.adapter, CONNECTION, ops);
  shop.state.metafields[SEO.title].value = "Mine again";
  const back = await rollbackFixes(shop.adapter, CONNECTION, result.changes);
  assert.equal(back.changedSince.length, 1);
  assert.equal(shop.state.metafields[SEO.title].value, "Mine again");
});

test("Shopify: a refusal partway through a page or a batch is reported and everything written is put back", async () => {
  const shop = store();
  shop.state.media = [{ id: "m1", url: "https://cdn.shopify.com/s/files/a.jpg", alt: "old" }];
  const before = shop.snapshot();
  shop.state.fail = (query) =>
    /metafieldsSet/.test(query)
      ? Response.json({ data: { metafieldsSet: { userErrors: [{ message: "nope" }] } } })
      : null;
  const result = await applyFixes(shop.adapter, CONNECTION, [
    product("alt:https://cdn.shopify.com/s/files/a.jpg", "new"),
    product("title", "New")
  ]);
  assert.equal(result.ok, false);
  assert.equal(result.rolledBack, true);
  assert.deepEqual(shop.snapshot(), before);
});

test("Shopify: a throttled answer (HTTP 200) is waited out as a rate limit", async () => {
  const shop = store();
  shop.state.fail = () => Response.json({ errors: [{ message: "Throttled", extensions: { code: "THROTTLED" } }] });
  const result = await previewFixes(shop.adapter, CONNECTION, [product("title", "New")]);
  assert.equal(result.code, "CMS_RATE_LIMITED");
});
