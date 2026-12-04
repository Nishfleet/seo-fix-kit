import assert from "node:assert/strict";
import test from "node:test";
import { htmlHygiene, hygieneFindings, snippetRestriction } from "../shared/hygiene-rules.js";

const BROKEN = `<!doctype html><html><head><title>x</title><meta name="keywords" content="a,b">
<meta name="robots" content="index, max-snippet:0"></head><body>
<a href="https://other.example/" target="_blank">out</a>
<a href="https://shop.example/x" target="_blank">own tab</a>
<a href="https://other.example/safe" target="_blank" rel="noopener">safe</a>
<a href="http://localhost:3000/pricing">dev link</a>
<script src="//cdn.example/lib.js"></script>
<form action="http://shop.example/subscribe"></form>
<img src="a.jpg" alt="${"very long alt text ".repeat(8)}">
<p>Lorem ipsum dolor sit amet.</p></body><body></body></html>`;

const page = (path, hygiene, rendered = {}, extra = {}) => ({
  url: `https://shop.example${path}`,
  finalUrl: `https://shop.example${path}`,
  isHtml: true,
  renderMode: "rendered",
  static: { hygiene },
  rendered: { h1s: [], internalLinks: [], externalLinks: [], ...rendered },
  ...extra
});

test("raw HTML hygiene finds each problem and ignores safe and same-site links", () => {
  const facts = htmlHygiene(BROKEN, BROKEN, "https://shop.example/", "Lorem ipsum dolor sit amet.");
  assert.equal(facts.bodyCount, 2);
  assert.equal(facts.metaKeywords, true);
  assert.deepEqual(facts.blankNoOpener, ["https://other.example/"]);
  assert.deepEqual(facts.localhostLinks, ["http://localhost:3000/pricing"]);
  assert.deepEqual(facts.protocolRelative, ["//cdn.example/lib.js"]);
  assert.deepEqual(facts.insecureForms, ["http://shop.example/subscribe"]);
  assert.equal(facts.longAltCount, 1);
  assert.equal(facts.snippetBlocked, "max-snippet:0");
  assert.equal(facts.placeholder, true);
  assert.deepEqual(htmlHygiene(BROKEN, BROKEN, "http://localhost:8080/", "").localhostLinks, []);
  assert.equal(snippetRestriction("max-snippet:-1, nosnippet"), "nosnippet");
  assert.equal(snippetRestriction("max-snippet:50"), "");
});

test("site findings group pages, cover rendered-only checks and stay quiet on a clean site", () => {
  const facts = htmlHygiene(BROKEN, BROKEN, "https://shop.example/", "Lorem ipsum dolor sit amet.");
  const titles = hygieneFindings({
    pages: [
      page("/", facts, {
        h1s: ["Shoes"],
        domHygiene: { domNodes: 3000, duplicateIds: ["email"], autoplaySound: 1, jsErrors: ["x is not defined"] }
      }),
      page("/b", {}, { h1s: ["Shoes"] }, { headers: { "X-Robots-Tag": "nosnippet" } }),
      page("/c", {}, { h1s: ["A very long heading that keeps going well past the point anyone would read it"] })
    ]
  }).map((item) => item.title);
  for (const expected of [
    "H1 headings are too long",
    "Several pages share the same H1",
    "HTML has more than one head or body",
    "Image alt text is too long",
    "Placeholder text is live",
    "Meta keywords tag is still in use",
    "External links open new tabs without rel=noopener",
    "Forms send data over plain HTTP",
    "Links point to localhost",
    "Resources use protocol-relative URLs",
    "Pages block search snippets",
    "Pages have a very large DOM",
    "Duplicate IDs break labels for assistive tech",
    "Media plays sound automatically",
    "JavaScript errors on page load"
  ])
    assert.ok(titles.includes(expected), expected);

  const clean = htmlHygiene("<html><head></head><body><p>Hi</p></body></html>", "", "https://shop.example/", "Hi");
  assert.deepEqual(
    hygieneFindings({ pages: [page("/", clean, { h1s: ["Home"], domHygiene: { domNodes: 200 } })] }),
    []
  );
});

test("URL hygiene flags repeated folders and internal search result URLs", async () => {
  const { urlHygieneProblems } = await import("../shared/site-audit-rules.js");
  assert.ok(urlHygieneProblems("https://shop.example/shoes/shoes/red").includes("repetitive"));
  assert.ok(urlHygieneProblems("https://shop.example/?s=red+shoes").includes("internal-search"));
  assert.ok(urlHygieneProblems("https://shop.example/search?q=red").includes("internal-search"));
  assert.deepEqual(urlHygieneProblems("https://shop.example/shoes/red-shoes"), []);
});
