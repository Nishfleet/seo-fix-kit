import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { chromium } from "playwright";
import { app } from "../worker/index.js";
import {
  FIT_CARD_SCRIPT,
  cardDescription,
  cardSentences,
  listedInSitemap,
  ogCardHtml,
  ogCardKey,
  ogCardPath,
  ogCardSection,
  ogCardUrl,
  ogCardVersion,
  sharedHead
} from "../worker/routes/og-cards.js";
import { scoreCardHtml } from "../worker/routes/badges.js";
import { CARD_FONT_PATH, cardFontSource } from "../worker/lib/card-font.js";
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
  const shared = sharedHead(html);
  const title = shared?.raw;
  assert.ok(title);
  assert.ok(html.includes(`<meta property="og:image:alt" content="${title}" />`), "the image alt is the page title");
  assert.ok(
    image.endsWith(`v=${ogCardVersion(title, shared.description, "/pricing")}`),
    "the page and the card route compute the same version from what the page shares"
  );
});

test("the free check shares its own card, not the generic site image", async () => {
  for (const env of [{}, { SEOFIXKIT_TEASER_REPORTS: "true" }]) {
    const html = await (await call("/check", env)).text();
    assert.match(html, /<title>Free SEO page check - SEO Fix Kit<\/title>/, "sentence case, like the other free tools");
    const image = html.match(/<meta property="og:image" content="([^"]+)"/)?.[1];
    assert.match(image, /^https:\/\/seofixkit\.com\/og\/card\.png\?path=%2Fcheck&amp;v=[a-z0-9]+$/);
    assert.equal(html.match(/<meta name="twitter:image" content="([^"]+)"/)?.[1], image);
    const shared = sharedHead(html);
    assert.ok(image.endsWith(`v=${ogCardVersion(shared.raw, shared.description, "/check")}`), "the card route agrees");
    assert.ok(html.includes(`<meta property="og:image:alt" content="${shared.raw}" />`));
    assert.doesNotMatch(html, /<meta [^>]*(og-image\.png|checks its own work)/);
  }
  assert.equal(await listedInSitemap({ ASSETS: assets, WAITLIST_DB: createTestD1() }, ORIGIN, "/check"), true);
});

test("the card version changes when the title, the description or the section label changes", () => {
  const base = ogCardVersion("Pricing - SEO Fix Kit", "Free checks.", "/pricing");
  assert.notEqual(ogCardVersion("Plans - SEO Fix Kit", "Free checks.", "/pricing"), base);
  assert.notEqual(ogCardVersion("Pricing - SEO Fix Kit", "Free checks and audits.", "/pricing"), base);
  assert.notEqual(ogCardVersion("Pricing - SEO Fix Kit", "Free checks.", "/tools/pricing"), base);
  assert.equal(ogCardVersion("Pricing - SEO Fix Kit", " Free   checks. ", "/pricing"), base, "spacing is not a change");
  assert.equal(
    ogCardUrl(ORIGIN, "/pricing", "Pricing - SEO Fix Kit", "Free checks."),
    `${ORIGIN}/og/card.png?path=%2Fpricing&v=${base}`
  );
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

test("a drawn card is served from storage while what it shows is unchanged", async () => {
  const shared = sharedHead(await (await call("/pricing")).text());
  assert.ok(shared);
  const png = new Uint8Array([137, 80, 78, 71]);
  const bucket = memoryBucket({
    [ogCardKey("/pricing")]: {
      body: png,
      customMetadata: { version: ogCardVersion(shared.raw, shared.description, "/pricing") }
    }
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

test("card descriptions show only whole sentences, and show none rather than a sentence cut short", () => {
  const long =
    "Find every broken link on your site in one pass. Each result names the page, the link text and the status code, so you can fix it in order of traffic.";
  assert.equal(cardDescription(long, 96), "Find every broken link on your site in one pass.");
  assert.equal(cardDescription(long, 192), long);
  const run = "Order your fixes by traffic and see which pages lose the most clicks every week across the whole site";
  assert.equal(cardDescription(run, 60), "", "one long sentence is left out, not cut");
  assert.equal(cardDescription("Short.", 96), "Short.");
  assert.equal(cardDescription("Free SEO tools", 96), "Free SEO tools", "a short phrase that fits is whole");
  assert.equal(
    cardDescription("Audits in a real browser. Fixes for titles, links and more…", 192),
    "Audits in a real browser.",
    "a description that was already cut keeps only its whole sentences"
  );
  assert.equal(
    cardDescription("Version 1.2 is out. It adds e.g. CSV export.", 192),
    "Version 1.2 is out. It adds e.g. CSV export."
  );
  assert.deepEqual(cardSentences("One. Two? Three!", 10), ["One.", "Two?"]);

  const card = ogCardHtml({ title: "Pricing", description: long, path: "/pricing" });
  assert.match(card, /-webkit-line-clamp: 4; color: #4c5a53;/);
  assert.ok(
    card.includes(
      "<p><span>Find every broken link on your site in one pass.</span><span> Each result names the page, the link text and the status code, so you can fix it in order of traffic.</span></p>"
    ),
    "each sentence is its own span, so the renderer can drop the last ones that do not fit"
  );
  assert.ok(!card.includes("…"));
  assert.match(FIT_CARD_SCRIPT, /parts\[parts\.length - 1\]\.remove\(\)/);
  assert.match(FIT_CARD_SCRIPT, /p\.remove\(\)/);
  assert.ok(!ogCardHtml({ title: "Pricing", description: run.repeat(3), path: "/pricing" }).includes("<p>"));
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

test("share and score cards carry Inter inline, so a card drawn on about:blank never needs a cross-origin font", async () => {
  const font = readFileSync(new URL("../public/fonts/inter-latin-wght-normal.woff2", import.meta.url));
  const asked = [];
  const env = (/** @type {Response} */ response) => ({
    ASSETS: {
      fetch: (/** @type {Request} */ request) => {
        asked.push(new URL(request.url).pathname);
        return response.clone();
      }
    }
  });
  assert.equal(
    await cardFontSource(env(new Response("Not found", { status: 404 })), ORIGIN),
    `${ORIGIN}${CARD_FONT_PATH}`,
    "a missing font falls back to its URL"
  );
  const source = await cardFontSource(env(new Response(font, { headers: { "content-type": "font/woff2" } })), ORIGIN);
  assert.equal(source, `data:font/woff2;base64,${font.toString("base64")}`, "a failure is not kept");
  assert.equal(await cardFontSource(env(new Response("", { status: 500 })), ORIGIN), source, "kept in memory");
  assert.deepEqual(asked, [CARD_FONT_PATH, CARD_FONT_PATH]);

  const cards = [
    ogCardHtml({
      title: "Pricing",
      description: "Plans for every site.",
      path: "/pricing",
      origin: ORIGIN,
      font: source
    }),
    scoreCardHtml({
      host: "shop.example",
      points: [
        { score: 62, created_at: "2026-07-03T09:00:00Z" },
        { score: 84, created_at: "2026-12-03T09:00:00Z" }
      ],
      origin: ORIGIN,
      font: source
    })
  ];
  for (const html of cards) assert.doesNotMatch(html, /url\("https:/, "no font is loaded from the site");
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 1200, height: 630 } });
    await page.route("**/*", (route) => route.abort());
    for (const html of cards) {
      await page.setContent(html, { waitUntil: "load" });
      await page.evaluate(() => document.fonts.ready);
      assert.equal(await page.evaluate(() => document.fonts.check('700 30px "Inter Card"')), true);
      assert.equal(await page.evaluate(() => [...document.fonts].some((face) => face.status === "loaded")), true);
    }
  } finally {
    await browser.close();
  }
});
