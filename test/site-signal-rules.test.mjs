import assert from "node:assert/strict";
import test from "node:test";
import { extractStaticFacts } from "../shared/audit-engine.js";
import { stripRawTextBlocks } from "../shared/html.js";
import {
  appLinkProblem,
  docsVersionPages,
  hreflangConflicts,
  hreflangHeader,
  siteSignalFacts,
  siteSignalFindings
} from "../shared/site-signal-rules.js";

const WORDS = "Real page text about our product and the people who use it every day. ".repeat(20);

function pageFrom(url, html, extra = {}) {
  const facts = extractStaticFacts(html, url, { status: 200 });
  return { url, finalUrl: url, status: 200, isHtml: true, static: facts, rendered: {}, headers: {}, ...extra };
}
const titles = (findings) => findings.map((item) => item.title);

test("signal facts: AMP, iframes, lazy images, apps, overlays, translation scripts and docs hosts", () => {
  const html = `<html amp><head><link rel="amphtml" href="/amp/page"><meta name="apple-itunes-app" content="app-id=1">
<link rel="alternate" href="android-app://com.shop/https/shop.example/"></head><body>
<iframe src="https://idx.example-listings.com/search"></iframe><iframe src="https://www.youtube.com/embed/x"></iframe>
<img data-src="/a.jpg" src="/img/placeholder.gif"><img data-src="/b.jpg"><img src="/c.jpg" data-src="/c.jpg" loading="lazy">
<script src="https://acsbapp.com/apps/app/dist/js/app.js"></script><script src="https://cdn.weglot.com/weglot.min.js"></script>
<a href="https://docs.shop.example/start">Docs</a><a href="https://shop.gitbook.io/x">More</a><a href="https://help.other.example/">x</a>
</body></html>`;
  const facts = siteSignalFacts(html, stripRawTextBlocks(html, ["script", "style"]), "https://shop.example/page");
  assert.equal(facts.amphtml, "https://shop.example/amp/page");
  assert.equal(facts.isAmp, true);
  assert.deepEqual(facts.iframes, ["https://idx.example-listings.com/search"]);
  assert.deepEqual(facts.lazyImages, ["https://shop.example/a.jpg", "https://shop.example/b.jpg"]);
  assert.deepEqual(facts.app, { ios: true, android: true });
  assert.deepEqual(facts.overlayWidgets, ["accessiBe"]);
  assert.deepEqual(facts.translationProxies, ["Weglot"]);
  assert.deepEqual(facts.docsHosts, ["docs.shop.example", "shop.gitbook.io"]);
  const withNoscript = siteSignalFacts(
    `<img data-src="/a.jpg"><noscript><img src="/a.jpg"></noscript>`,
    `<img data-src="/a.jpg"><noscript><img src="/a.jpg"></noscript>`,
    "https://shop.example/"
  );
  assert.equal(withNoscript.lazyImageCount, 0);
});

test("hreflang from the Link header is parsed and compared with the HTML", () => {
  const header = hreflangHeader(
    '<https://a.example/de/>; rel="alternate"; hreflang="de", <https://a.example/>; rel="alternate"; hreflang="en", <https://a.example/x>; rel="preload"'
  );
  assert.deepEqual(header, [
    { href: "https://a.example/de/", hreflang: "de" },
    { href: "https://a.example/", hreflang: "en" }
  ]);
  assert.deepEqual(
    hreflangConflicts(
      [
        { hreflang: "en", href: "https://a.example/" },
        { hreflang: "de", href: "https://a.example/de" },
        { hreflang: "fr", href: "https://a.example/fr/" }
      ],
      [...header, { hreflang: "es", href: "https://a.example/es/" }]
    ),
    ["fr only in the HTML", "es only in the HTTP header"]
  );
  assert.deepEqual(hreflangConflicts([{ hreflang: "en", href: "https://a.example/" }], []), []);
  const page = pageFrom(
    "https://a.example/",
    `<html lang="en"><head><link rel="alternate" hreflang="en" href="https://a.example/"><link rel="alternate" hreflang="de" href="https://a.example/de-de/"></head><body>${WORDS}</body></html>`,
    { headers: { Link: '<https://a.example/de/>; rel="alternate"; hreflang="de"' } }
  );
  assert.ok(
    titles(siteSignalFindings({ pages: [page] })).includes("hreflang in the HTTP header disagrees with the HTML")
  );
});

test("old docs versions are flagged only when a newer one was crawled", () => {
  const page = (path, indexable = true) => ({ url: `https://a.example${path}`, indexability: { indexable } });
  const pages = [page("/docs/v1/install"), page("/docs/v3/install"), page("/docs/v2/auth", false), page("/api/v1/x")];
  assert.deepEqual(
    docsVersionPages(pages).map((item) => item.url),
    ["https://a.example/docs/v1/install"]
  );
});

test("app link files must be 200 JSON without redirects", () => {
  assert.equal(appLinkProblem({ status: 200, body: "[]" }), "");
  assert.equal(appLinkProblem({ status: 404, body: "" }), "returns HTTP 404");
  assert.match(appLinkProblem({ status: 200, redirected: true, body: "[]" }), /redirects/);
  assert.equal(appLinkProblem({ status: 200, body: "<html>" }), "isn't valid JSON");
});

test("probe findings: AMP drift, locale redirects and swaps, docs without links back", () => {
  const home = pageFrom(
    "https://a.example/",
    `<html lang="en"><head><title>Home</title></head><body>${WORDS}</body></html>`
  );
  const run = (probes) => titles(siteSignalFindings({ pages: [home], probes }));
  assert.deepEqual(
    run({
      amp: [
        { page: "https://a.example/p", amp: "https://a.example/p/amp", status: 404 },
        { page: "https://a.example/q", amp: "https://a.example/q/amp", status: 200, canonical: "https://a.example/q" }
      ]
    }),
    ["AMP versions are broken or point their canonical elsewhere"]
  );
  assert.deepEqual(
    run({
      amp: [
        { page: "https://a.example/q", amp: "https://a.example/q/amp", status: 200, canonical: "https://a.example/q/" }
      ]
    }),
    []
  );
  assert.deepEqual(run({ locale: { status: 200, finalUrl: "https://a.example/de/", lang: "de", title: "Start" } }), [
    "Visitors are redirected by browser language"
  ]);
  assert.deepEqual(run({ locale: { status: 200, finalUrl: "https://a.example/", lang: "de", title: "Start" } }), [
    "The same URL changes language by browser setting"
  ]);
  assert.deepEqual(run({ locale: { status: 200, finalUrl: "https://a.example/", lang: "en", title: "Home" } }), []);
  assert.deepEqual(run({ docs: [{ host: "docs.a.example", status: 200, linksBack: false, sitemap: true }] }), [
    "Docs site is cut off from the main site"
  ]);
  assert.deepEqual(run({ docs: [{ host: "docs.a.example", status: 200, linksBack: true, sitemap: true }] }), []);
  assert.deepEqual(run({ appLinks: [{ path: "/.well-known/assetlinks.json", status: 404 }] }), [
    "App link files don't load cleanly"
  ]);
});

test("page findings: framed content, lazy images, overlays, JS-only translation; quiet on a clean page", () => {
  const framed = pageFrom(
    "https://a.example/listings",
    `<html><body><h1>Homes</h1><iframe src="https://idx.example-listings.com/"></iframe></body></html>`
  );
  const lazy = pageFrom("https://a.example/gallery", `<html><body>${WORDS}<img data-src="/a.jpg"></body></html>`);
  const overlay = pageFrom(
    "https://a.example/o",
    `<html><body>${WORDS}<script src="https://cdn.userway.org/widget.js"></script><script src="https://cdn.weglot.com/w.js"></script></body></html>`
  );
  assert.deepEqual(titles(siteSignalFindings({ pages: [framed, lazy, overlay] })), [
    "Main content sits in an iframe from another site",
    "Lazy-loaded images have no real src",
    "An accessibility overlay widget is installed",
    "Translations exist only in JavaScript"
  ]);
  const clean = pageFrom(
    "https://a.example/",
    `<html lang="en"><body>${WORDS}<img src="/a.jpg" loading="lazy"><iframe src="https://www.youtube.com/embed/x"></iframe></body></html>`
  );
  assert.deepEqual(siteSignalFindings({ pages: [clean] }), []);
});

test("overlays, PDFs and page carbon", async () => {
  const { experienceFindings, overlayKind, pdfFacts, pdfProbeTargets, carbonPerView } =
    await import("../shared/site-signal-rules.js");
  assert.equal(overlayKind({ text: "We use cookies to improve your experience" }), "cookie");
  assert.equal(overlayKind({ text: "Get the app on Google Play" }), "app");
  assert.equal(overlayKind({ text: "Please confirm you are over 18" }), "allowed");
  assert.equal(overlayKind({ text: "Join our list and get 10% off" }), "popup");
  const rendered = (overlays) => ({
    url: "https://a.example/",
    renderMode: "rendered",
    rendered: { domHygiene: { overlays } }
  });
  const run = (pages, probes = {}) => experienceFindings({ pages, probes }).map((item) => item.title);
  assert.deepEqual(run([rendered([{ cover: 70, text: "Join our list and get 10% off", label: "modal" }])]), [
    "A popup covers the page as soon as it opens"
  ]);
  assert.deepEqual(run([rendered([{ cover: 45, text: "We use cookies", label: "consent" }])]), [
    "The cookie banner covers a large part of the screen"
  ]);
  assert.deepEqual(
    run([
      rendered([
        { cover: 12, text: "We use cookies", label: "" },
        { cover: 90, text: "Sign in to continue", label: "" },
        { cover: 20, text: "Subscribe", label: "" }
      ])
    ]),
    []
  );

  const tagged =
    "%PDF-1.7\n1 0 obj << /Type /Catalog /MarkInfo << /Marked true >> /StructTreeRoot 2 0 R >> endobj\n3 0 obj << /Title (Price list 2026) >> endobj";
  assert.deepEqual(pdfFacts(tagged, tagged.length), {
    title: "Price list 2026",
    tagged: true,
    lang: "",
    certain: true
  });
  const bare = "%PDF-1.4\n1 0 obj << /Type /Catalog >> endobj";
  assert.deepEqual(pdfFacts(bare, bare.length), { title: "", tagged: false, lang: "", certain: true });
  assert.equal(pdfFacts(`${bare} 5 0 obj << /Type /ObjStm /N 3 >>`, 200).certain, false);
  assert.deepEqual(
    pdfProbeTargets([
      { static: { internalLinks: [{ href: "https://a.example/a.pdf#page=2" }, { href: "https://a.example/b" }] } }
    ]),
    ["https://a.example/a.pdf"]
  );
  const pdfTitles = run([], {
    pdfs: [
      { url: "https://a.example/a.pdf", status: 200, bytes: 20 * 1048576, title: "A", tagged: true, certain: true },
      { url: "https://a.example/b.pdf", status: 200, bytes: 1000, title: "", tagged: false, certain: true },
      { url: "https://a.example/c.pdf", status: 200, bytes: 1000, title: "", tagged: false, certain: false }
    ]
  });
  assert.deepEqual(pdfTitles, ["Linked PDFs need attention"]);
  const pdfFinding = experienceFindings({
    pages: [],
    probes: {
      pdfs: [{ url: "https://a.example/b.pdf", status: 200, bytes: 1000, title: "", tagged: false, certain: true }]
    }
  })[0];
  assert.match(pdfFinding.evidence, /no title: \/b\.pdf; not tagged for accessibility: \/b\.pdf/);

  assert.equal(carbonPerView(1e9), 148.2);
  assert.equal(carbonPerView(0), 0);
  const heavy = {
    url: "https://a.example/",
    resourceWaterfall: { summary: { totalTransferBytes: 5e6, scriptBytes: 2e6, imageBytes: 2.5e6, fontBytes: 5e5 } }
  };
  const other = { url: "https://a.example/b", resourceWaterfall: { summary: { totalTransferBytes: 1e6 } } };
  const carbon = experienceFindings({
    pages: [heavy, other],
    probes: { greenHost: { green: true, hostedBy: "Example Host" }, sessions28: 2800 }
  });
  assert.equal(carbon[0].title, "Pages rate F for carbon, about 0.445 g CO2e per view");
  assert.match(
    carbon[0].evidence,
    /Average of 2 pages: 0\.445 g per view, grade F; about 16\.2 kg CO2e a year.*heaviest \/ at 4\.8 MB.*Example Host/
  );
  const light = { url: "https://a.example/", resourceWaterfall: { summary: { totalTransferBytes: 1e6 } } };
  assert.deepEqual(experienceFindings({ pages: [light] }), []);
  const { carbonGrade } = await import("../shared/site-signal-rules.js");
  assert.deepEqual([0.03, 0.05, 0.1, 0.2, 0.25, 0.3, 0.5].map(carbonGrade), ["A+", "A", "B", "C", "D", "E", "F"]);
});

test("popup words inside longer words don't make a popup look allowed", async () => {
  const { overlayKind } = await import("../shared/site-signal-rules.js");
  assert.equal(overlayKind({ text: "Message us on this page for an image discount" }), "popup");
  assert.equal(overlayKind({ text: "You must be 21+ to enter" }), "allowed");
});
