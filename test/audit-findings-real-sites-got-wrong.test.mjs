import test from "node:test";
import assert from "node:assert/strict";
import { extractStaticFacts } from "../shared/audit/static-facts.js";
import { buyingPageFacts } from "../shared/buying-psychology.js";
import { platformFindings } from "../shared/platform-rules.js";
import { schemaVocabProblems } from "../shared/schema-vocab-rules.js";

const NOW = Date.parse("2026-12-24T12:00:00Z");

test("the favicon judged is the biggest one the page declares, not the first", () => {
  const html = `<html><head>
    <link rel="icon" href="/icon-32.png" sizes="32x32">
    <link rel="icon" href="/icon-192.png" sizes="192x192">
  </head><body></body></html>`;
  assert.equal(extractStaticFacts(html, "https://example.com/").favicon, "https://example.com/icon-192.png");
});

test("an SVG icon wins over sized PNGs, and with no sizes the first icon is kept", () => {
  const svg = `<html><head><link rel="icon" href="/a.png" sizes="48x48"><link rel="icon" href="/b.svg" type="image/svg+xml"></head></html>`;
  assert.equal(extractStaticFacts(svg, "https://example.com/").favicon, "https://example.com/b.svg");
  const plain = `<html><head><link rel="shortcut icon" href="/first.ico"><link rel="icon" href="/second.ico"></head></html>`;
  assert.equal(extractStaticFacts(plain, "https://example.com/").favicon, "https://example.com/first.ico");
});

test("a blog post's date isn't read as a countdown's deadline", () => {
  const html = `<html><body><main><h1>Agency</h1>
    <dialog><p class="cm__done-countdown"></p></dialog>
    <article><time class="blog__date" datetime="2026-02-23T14:00:45.000Z">23 Feb</time></article>
  </main></body></html>`;
  assert.deepEqual(buyingPageFacts(html, "https://example.com/", { now: NOW }).darkPatterns, []);
});

test("a real countdown whose deadline has passed is still caught", () => {
  const html = `<html><body><main><h1>Sale</h1>
    <div class="countdown" data-deadline="2026-11-01T00:00:00Z">Offer ends soon</div>
  </main></body></html>`;
  const kinds = buyingPageFacts(html, "https://example.com/", { now: NOW }).darkPatterns.map((item) => item.kind);
  assert.ok(kinds.includes("expired"), JSON.stringify(kinds));
});

const linkFinding = (href) =>
  platformFindings({
    pages: [{ url: "https://example.com/", static: { links: [{ href, text: "x" }] } }]
  }).find((finding) => /Firebase Dynamic Links/.test(finding.title));

test("Google Maps share links are not reported as dead Firebase Dynamic Links", () => {
  assert.equal(linkFinding("https://maps.app.goo.gl/WPHGW6abuKYFNhDYA"), undefined);
  assert.ok(linkFinding("https://app.goo.gl/abc123"));
  assert.ok(linkFinding("https://example.page.link/abc"));
});

test("SearchAction's query-input is a valid Schema.org annotation, a typo next to it is not", () => {
  const block = {
    "@context": "https://schema.org",
    "@type": "WebSite",
    url: "https://example.com/",
    potentialAction: {
      "@type": "SearchAction",
      target: "https://example.com/?s={search_term_string}",
      "query-input": "required name=search_term_string"
    }
  };
  assert.deepEqual(schemaVocabProblems([JSON.stringify(block)]), []);
  block.potentialAction["qurey-input"] = "x";
  assert.equal(schemaVocabProblems([JSON.stringify(block)]).length, 1);
});
