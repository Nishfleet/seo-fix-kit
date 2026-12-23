import assert from "node:assert/strict";
import test from "node:test";
import { app } from "../worker/index.js";
import { LOCALES, LOCALIZED_PATHS, localizeHtml, pageStrings, parseLocalizedPath } from "../shared/localized-pages.js";
import { refreshLocalizedPages, resetReadyCache } from "../worker/routes/localized-pages.js";
import { createTestD1 } from "./support/d1.mjs";

const ctx = { waitUntil() {}, passThroughOnException() {} };

function fakeR2(initial = {}) {
  const store = new Map(Object.entries(initial).map(([key, value]) => [key, JSON.stringify(value)]));
  return {
    store,
    async get(key) {
      if (!store.has(key)) return null;
      const text = store.get(key);
      return { text: async () => text, json: async () => JSON.parse(text) };
    },
    async put(key, value) {
      store.set(key, String(value));
    }
  };
}

const HTML = `<!doctype html><html lang="en"><head><title>Pricing - SEO Fix Kit</title>
<meta name="description" content="Plans and prices for every site." />
<link rel="canonical" href="https://seofixkit.com/pricing" /><script>var x = "Plans and prices";</script></head>
<body><main id="main"><h1>Plans and prices</h1><p>Pay once. <a href="https://seofixkit.com/check">Check a page</a></p>
<code>Plans and prices</code><input placeholder="Your site" /></main></body></html>`;

test("only real text and labels are collected, and translation keeps code, scripts and links intact", () => {
  const strings = pageStrings(HTML);
  for (const text of [
    "Pricing - SEO Fix Kit",
    "Plans and prices for every site.",
    "Plans and prices",
    "Pay once.",
    "Check a page",
    "Your site"
  ])
    assert.ok(strings.includes(text), text);
  const dictionary = {
    "Pricing - SEO Fix Kit": "Preise - SEO Fix Kit",
    "Plans and prices": "Pläne & Preise",
    "Plans and prices for every site.": "Pläne für jede Website.",
    "Check a page": "Seite prüfen",
    "Your site": "Ihre Website"
  };
  const html = localizeHtml(HTML, {
    lang: "de",
    path: "/pricing",
    origin: "https://seofixkit.com",
    dictionary,
    ready: { "/pricing": ["de", "fr"], "/check": ["de"] }
  });
  assert.match(html, /<html dir="ltr" lang="de">/);
  assert.match(
    localizeHtml(HTML, {
      lang: "ar",
      path: "/pricing",
      origin: "https://seofixkit.com",
      dictionary: {},
      ready: { "/pricing": ["ar"] }
    }),
    /<html dir="rtl" lang="ar">/
  );
  assert.match(html, /<h1>Pläne &amp; Preise<\/h1>/);
  assert.match(html, /<title>Preise - SEO Fix Kit<\/title>/);
  assert.match(html, /content="Pläne für jede Website\."/);
  assert.match(html, /placeholder="Ihre Website"/);
  assert.match(html, /<code>Plans and prices<\/code>/);
  assert.match(html, /var x = "Plans and prices"/);
  assert.match(html, /<p>Pay once\. /);
  assert.match(html, /href="https:\/\/seofixkit\.com\/de\/check">Seite prüfen/);
  assert.match(html, /<link rel="canonical" href="https:\/\/seofixkit\.com\/de\/pricing" \/>/);
  for (const lang of ["en", "de", "fr", "x-default"]) assert.match(html, new RegExp(`hreflang="${lang}"`));
  assert.match(html, /translated by machine/);
});

test("a translated page links to another page in its language only when that page is ready in it", () => {
  const page = `<html lang="en"><head></head><body><main><a href="/">Logo</a>
<a href="https://seofixkit.com/check">Check</a><a href="/pricing">Pricing</a><a href="/docs#api">Docs</a></main></body></html>`;
  const html = localizeHtml(page, {
    lang: "de",
    path: "/pricing",
    origin: "https://seofixkit.com",
    dictionary: {},
    ready: { "/pricing": ["de", "fr"], "/check": ["fr"], "/docs": ["de"] }
  });
  assert.match(html, /<a href="\/">Logo<\/a>/, "the home page is not ready in German, so the logo stays English");
  assert.match(html, /href="https:\/\/seofixkit\.com\/check">Check/, "the check page is ready in French only");
  assert.match(html, /href="https:\/\/seofixkit\.com\/de\/pricing">Pricing/);
  assert.match(html, /href="https:\/\/seofixkit\.com\/de\/docs#api">Docs/);
  assert.doesNotMatch(html, /href="https:\/\/seofixkit\.com\/de\/"/);
});

test("localized URLs parse only for supported languages and pages", () => {
  assert.deepEqual(parseLocalizedPath("/de/"), { lang: "de", path: "/" });
  assert.deepEqual(parseLocalizedPath("/ja/pricing"), { lang: "ja", path: "/pricing" });
  assert.deepEqual(parseLocalizedPath("/zh/tools"), { lang: "zh", path: "/tools" });
  assert.equal(parseLocalizedPath("/xx/pricing"), null);
  assert.equal(parseLocalizedPath("/de/terms"), null);
});

test("a language goes live only once its page is translated, with reciprocal hreflang and sitemap entries", async () => {
  resetReadyCache();
  const REPORTS = fakeR2();
  const env = {
    WAITLIST_DB: createTestD1(),
    REPORTS,
    ASSETS: { fetch: async () => new Response("", { status: 404 }) }
  };
  const get = (path) => app.fetch(new Request(`https://seofixkit.com${path}`), env, ctx);
  const render = (path) => app.fetch(new Request(`https://seofixkit.com${path}`), env, ctx);

  await refreshLocalizedPages(env, render);
  assert.equal((await get("/de/pricing")).status, 404);
  const wanted = JSON.parse(REPORTS.store.get("ui-translations/page-strings.json"));
  assert.ok(wanted.includes("Compare plans"));

  REPORTS.store.set(
    "ui-translations/de.json",
    JSON.stringify(Object.fromEntries(wanted.map((text) => [text, `DE ${text}`])))
  );
  resetReadyCache();
  const { ready } = await refreshLocalizedPages(env, render);
  assert.deepEqual(ready["/pricing"], ["de"]);
  assert.equal(ready["/"], undefined, "the homepage needs its asset, which this env does not serve");

  const german = await get("/de/pricing");
  assert.equal(german.status, 200);
  assert.equal(german.headers.get("content-language"), "de");
  const html = await german.text();
  assert.match(html, /DE Compare plans/);
  assert.match(html, /<link rel="alternate" hreflang="en" href="https:\/\/seofixkit\.com\/pricing" \/>/);

  const english = await (await get("/pricing")).text();
  assert.match(english, /<link rel="alternate" hreflang="de" href="https:\/\/seofixkit\.com\/de\/pricing" \/>/);
  assert.match(english, /hreflang="x-default" href="https:\/\/seofixkit\.com\/pricing"/);

  const sitemap = await (await get("/sitemap.xml")).text();
  assert.match(sitemap, /<loc>https:\/\/seofixkit\.com\/de\/pricing<\/loc>/);
  assert.match(sitemap, /xmlns:xhtml=/);
  const englishEntry = sitemap.match(/<url><loc>https:\/\/seofixkit\.com\/pricing<\/loc>.*?<\/url>/)?.[0] || "";
  assert.match(
    englishEntry,
    /hreflang="de" href="https:\/\/seofixkit\.com\/de\/pricing"/,
    "the English page lists its translations"
  );
  assert.match(englishEntry, /hreflang="x-default"/);
  assert.equal(sitemap.match(/<loc>https:\/\/seofixkit\.com\/pricing<\/loc>/g).length, 1, "listed once");
  assert.equal((await get("/fr/pricing")).status, 404);
  assert.ok(LOCALIZED_PATHS.includes("/pricing"));
  resetReadyCache();
});

async function hopsFrom(path, env) {
  const seen = [];
  let current = path;
  for (let hop = 0; hop <= 5; hop += 1) {
    assert.ok(!seen.includes(current), `${path} loops: ${[...seen, current].join(" -> ")}`);
    seen.push(current);
    const response = await app.fetch(new Request(`https://seofixkit.com${current}`), env, ctx);
    if (![301, 302, 307, 308].includes(response.status)) return { status: response.status, seen };
    current = new URL(response.headers.get("location"), "https://seofixkit.com").pathname;
  }
  assert.fail(`${path} takes more than 5 redirects: ${seen.join(" -> ")}`);
}

test("every language's home URL settles without a redirect loop, whether or not its home page is ready", async () => {
  const ASSETS = {
    fetch: async (request) =>
      new URL(request.url).pathname === "/"
        ? new Response("<html><head></head><body><main><h1>Home</h1></main></body></html>", {
            headers: { "content-type": "text/html" }
          })
        : new Response("", { status: 404 })
  };
  for (const homeReady of [[], ["fr"]]) {
    resetReadyCache();
    const REPORTS = fakeR2({ "ui-translations/ready-pages.json": { "/": homeReady, "/pricing": LOCALES } });
    const env = { WAITLIST_DB: createTestD1(), REPORTS, ASSETS };
    for (const lang of LOCALES) {
      for (const path of [`/${lang}`, `/${lang}/`]) {
        const { status, seen } = await hopsFrom(path, env);
        const ready = homeReady.includes(lang);
        assert.equal(status, ready ? 200 : 404, `${seen.join(" -> ")} ends at ${status}`);
        assert.ok(seen.length <= (ready ? 2 : 1), `${seen.join(" -> ")} takes a needless redirect`);
      }
    }
  }
  resetReadyCache();
});
