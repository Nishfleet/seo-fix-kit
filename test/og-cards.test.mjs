import assert from "node:assert/strict";
import test from "node:test";
import { app } from "../worker/index.js";
import {
  cardDescription,
  listedInSitemap,
  ogCardHtml,
  ogCardKey,
  ogCardPath,
  ogCardSection,
  ogCardUrl,
  ogCardVersion,
  sharedHead
} from "../worker/routes/og-cards.js";
import { createTestD1 } from "./support/d1.mjs";

const ORIGIN = "https://seofixkit.com";
const ctx = () => ({ waitUntil() {}, passThroughOnException() {} });
const assets = { fetch: () => new Response("Not found", { status: 404 }) };

function memoryBucket(seed = {}) {
  const store = new Map(Object.entries(seed));
  return {
    store,
    async get(key) {
      const item = store.get(key);
      return item ? { body: item.body, customMetadata: item.customMetadata } : null;
    },
    async put(key, body, options) {
      store.set(key, { body, customMetadata: options?.customMetadata });
    }
  };
}

function call(path, env = {}) {
  return app.fetch(
    new Request(`${ORIGIN}${path}`, { headers: { accept: "text/html" } }),
    { ASSETS: assets, WAITLIST_DB: createTestD1(), ...env },
    ctx()
  );
}

test("only plain site paths can get a card", () => {
  assert.equal(ogCardPath("/pricing"), "/pricing");
  assert.equal(ogCardPath("/tools/meta-description-checker"), "/tools/meta-description-checker");
  for (const bad of [
    "",
    "/",
    "pricing",
    "//evil.com",
    "/og/card.png",
    "/api/me",
    "/v1/audits",
    "/a/../b",
    "/x?y=1",
    "/<script>",
    `/${"a".repeat(220)}`
  ]) {
    assert.equal(ogCardPath(bad), null, bad);
  }
});

test("each public page shares its own card, named after its title", async () => {
  const html = await (await call("/pricing")).text();
  const image = html.match(/<meta property="og:image" content="([^"]+)"/)?.[1];
  assert.ok(image, "og:image is set");
  assert.match(image, /^https:\/\/seofixkit\.com\/og\/card\.png\?path=%2Fpricing&amp;v=[a-z0-9]+$/);
  const twitter = html.match(/<meta name="twitter:image" content="([^"]+)"/)?.[1];
  assert.equal(twitter, image);
  const title = sharedHead(html)?.raw;
  assert.ok(title);
  assert.ok(html.includes(`<meta property="og:image:alt" content="${title}" />`), "the image alt is the page title");
  assert.ok(image.endsWith(`v=${ogCardVersion(title)}`), "the card version follows the title");
});

test("the card reads the page's title, drops the brand suffix and names the section", () => {
  const head = sharedHead(
    '<meta property="og:title" content="Fix &quot;canonical&quot; tags - SEO Fix Kit" /><meta property="og:description" content="Why &amp; how." />'
  );
  assert.deepEqual(head, {
    raw: 'Fix "canonical" tags - SEO Fix Kit',
    title: 'Fix "canonical" tags',
    description: "Why & how."
  });
  assert.equal(sharedHead("<title>No og</title>"), null);
  assert.equal(ogCardSection("/tools/x"), "Free tool");
  assert.equal(ogCardSection("/made-up"), "");
  const html = ogCardHtml({ title: "<b>Pricing</b>", description: "", path: "/pricing" });
  assert.ok(html.includes("&lt;b&gt;Pricing&lt;/b&gt;"));
  assert.ok(!html.includes("<p>"), "no empty summary line");
  assert.ok(html.includes("<b>seofixkit.com</b>/pricing"));
  assert.equal(ogCardUrl(ORIGIN, "//evil", "x"), `${ORIGIN}/og-image.png`);
});

test("a card that can't be drawn falls back to the site image", async () => {
  for (const path of ["/og/card.png", "/og/card.png?path=%2F%2Fevil.com", "/og/card.png?path=%2Fno-such-page-here"]) {
    const response = await call(path);
    assert.equal(response.status, 302, path);
    assert.equal(response.headers.get("location"), `${ORIGIN}/og-image.png`, path);
  }
  const noBrowser = await call("/og/card.png?path=%2Fpricing", { REPORTS: memoryBucket() });
  assert.equal(noBrowser.status, 302);
});

test("a drawn card is served from storage while the title is unchanged", async () => {
  const title = sharedHead(await (await call("/pricing")).text())?.raw || "";
  const png = new Uint8Array([137, 80, 78, 71]);
  const bucket = memoryBucket({
    [ogCardKey("/pricing")]: { body: png, customMetadata: { version: ogCardVersion(title) } }
  });
  const hit = await call("/og/card.png?path=%2Fpricing", { REPORTS: bucket });
  assert.equal(hit.status, 200);
  assert.equal(hit.headers.get("content-type"), "image/png");
  assert.deepEqual(new Uint8Array(await hit.arrayBuffer()), png);
  bucket.store.set(ogCardKey("/pricing"), { body: png, customMetadata: { version: "old" } });
  const stale = await call("/og/card.png?path=%2Fpricing", { REPORTS: bucket });
  assert.equal(stale.status, 302, "an old card is drawn again, and with no browser the site image stands in");
});

test("cards are only drawn for pages the sitemap lists", async () => {
  await call("/pricing");
  const env = { ASSETS: assets, WAITLIST_DB: createTestD1() };
  assert.equal(await listedInSitemap(env, ORIGIN, "/pricing"), true);
  assert.equal(await listedInSitemap(env, ORIGIN, "/pricing-but-not-really"), false);
  assert.equal(await listedInSitemap(env, ORIGIN, "/score/abc"), false);
});

test("card descriptions end on a whole sentence or word, and get a third line under a one-line title", () => {
  const long =
    "Find every broken link on your site in one pass. Each result names the page, the link text and the status code, so you can fix it in order of traffic.";
  assert.equal(cardDescription(long, 96), "Find every broken link on your site in one pass.");
  const run = "Order your fixes by traffic and see which pages lose the most clicks every week across the whole site";
  const cut = cardDescription(run, 60);
  assert.ok(cut.endsWith("…"), cut);
  assert.ok(run.startsWith(cut.slice(0, -1)), "cut at a whole word");
  assert.ok(cut.length <= 60);
  assert.equal(cardDescription("Short.", 96), "Short.");

  const short = ogCardHtml({ title: "Pricing", description: long, path: "/pricing" });
  assert.match(short, /-webkit-line-clamp: 3; color: #4c5a53;/);
  const shown = short.match(/<p>([^<]*)<\/p>/)?.[1] || "";
  assert.ok(shown.length > 96 && shown.length <= 144 && shown.endsWith("…"), shown);
  assert.ok(long.startsWith(`${shown.slice(0, -1)} `), "the third line ends on a whole word");
  const wide = ogCardHtml({
    title: "How to find and fix every broken internal link on a large site",
    description: long,
    path: "/blog/x"
  });
  assert.match(wide, /-webkit-line-clamp: 2; color: #4c5a53;/);
  assert.match(wide, /<p>Find every broken link on your site in one pass\.<\/p>/);
});

test("every sitemap section has a card label, including the free check, templates and audit landing pages", () => {
  assert.equal(ogCardSection("/check"), "Free tool");
  assert.equal(ogCardSection("/templates/technical-seo-checklist"), "Template");
  assert.equal(ogCardSection("/templates"), "Template");
  for (const path of ["/shopify-seo-audit", "/wordpress-seo-audit", "/rendered-vs-static-seo-audit"]) {
    assert.equal(ogCardSection(path), "SEO audit", path);
  }
  assert.equal(ogCardSection("/seo-audit-ish"), "");
});

test("the technical SEO checklist template title has one set of brackets", async () => {
  const head = sharedHead(await (await call("/templates/technical-seo-checklist")).text());
  assert.ok(head);
  assert.doesNotMatch(head.title, /\).*\(|\(tracker\)/);
  assert.match(head.title, /^Technical SEO checklist tracker/);
});
