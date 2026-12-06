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

test("links Google can't follow, malformed hrefs and retired schema are found without false alarms", async () => {
  const { uncrawlableTarget, malformedHref } = await import("../shared/hygiene-rules.js");
  assert.equal(uncrawlableTarget(`<a href="javascript:window.location='/pricing'">`), "/pricing");
  assert.equal(uncrawlableTarget(`<span onclick="window.open('https://a.example/y')">`), "https://a.example/y");
  assert.equal(uncrawlableTarget(`<a href="#" data-href="/z">`), "/z");
  for (const fine of [
    `<a href="/ok" onclick="location='/q'">`,
    `<a href="javascript:void(0)">`,
    `<button onclick="toggle()">`,
    `<div data-url="/share">`,
    `<a onclick="track('/a')">`
  ])
    assert.equal(uncrawlableTarget(fine), "", fine);
  for (const [href, bad] of [
    ["https://https://a.example", true],
    ["htps://a.example", true],
    ["http:/a.example", true],
    ["https//a.example", true],
    ["www.a.example/x", true],
    ["/a b", true],
    ["/a\\b", true],
    ["/a%zz", true],
    ["https://a.example/x?q=1#top", false],
    ["../x", false],
    [" /x ", false],
    ["mailto:a@b.example", false],
    ["{{ url }}", false]
  ])
    assert.equal(Boolean(malformedHref(href)), bad, href);

  const html = `<html><head></head><body><a href="www.other.example">x</a><a onclick="location.href='/hidden'">y</a><a href="/fine">z</a></body></html>`;
  const facts = htmlHygiene(html, html, "https://shop.example/", "");
  assert.deepEqual(facts.uncrawlableLinks, ["/hidden"]);
  assert.equal(facts.malformedCount, 1);
  const titles = hygieneFindings({
    pages: [{ ...page("/", facts), static: { hygiene: facts, schemaTypes: ["HowTo", "Product"] } }]
  }).map((item) => item.title);
  for (const expected of [
    "Links Google can't follow",
    "Malformed link URLs",
    "Structured data for rich results Google has retired"
  ])
    assert.ok(titles.includes(expected), expected);
  const { retiredMarkup } = await import("../shared/hygiene-rules.js");
  const markup = (value) => [JSON.stringify(value)];
  assert.deepEqual(
    [
      ...retiredMarkup(
        markup({
          "@graph": [
            { "@type": "Course", name: "A", hasCourseInstance: { "@type": "CourseInstance" } },
            { "@type": "VideoObject", name: "V", learningResourceType: "lesson" },
            { "@type": "Car", name: "C", offers: { price: 1 } },
            { "@type": "Dataset", name: "D" }
          ]
        })
      ).keys()
    ].sort(),
    ["Car", "Course", "CourseInstance", "Dataset", "VideoObject"]
  );
  assert.equal(
    retiredMarkup(
      markup([
        { "@type": "Course", name: "list item only" },
        { "@type": "VideoObject", name: "plain video" },
        { "@type": "Car", name: "no offer" },
        { "@type": "Product", name: "P" }
      ])
    ).size,
    0
  );
  const { structuredDataProblems } = await import("../shared/site-audit-rules.js");
  assert.deepEqual(structuredDataProblems(markup({ "@type": ["Course", "Dataset"] })), []);
  const retiredTitles = hygieneFindings({
    pages: [
      {
        ...page("/faq", {}),
        static: { hygiene: {}, schemaTypes: ["FAQPage"], schemaJson: markup({ "@type": "Dataset", name: "D" }) }
      }
    ]
  }).map((item) => item.title);
  assert.ok(retiredTitles.includes("Structured data for rich results Google has retired"));
  for (const url of ["https://shop.example/faq", "https://www.cdc.gov/faq"]) {
    const faqNote = hygieneFindings({
      pages: [{ ...page("/faq", {}), url, finalUrl: url, static: { hygiene: {}, schemaTypes: ["FAQPage"] } }]
    }).find((item) => item.title.startsWith("FAQ markup"));
    assert.equal(faqNote.severity, "good", "FAQ rich results ended for every site in May 2026, government sites too");
    assert.equal(faqNote.type, "guard");
  }
  assert.deepEqual(
    structuredDataProblems(markup({ "@type": "FAQPage", mainEntity: [{ "@type": "Question", name: "Q" }] })),
    [],
    "FAQ markup no longer has rich-result fields to miss"
  );
  assert.equal(
    retiredMarkup(markup({ "@type": "Book", name: "B", workExample: { potentialAction: { "@type": "ReadAction" } } }))
      .size,
    0
  );
  const clean = htmlHygiene(`<a href="/a">a</a>`, `<a href="/a">a</a>`, "https://shop.example/", "");
  assert.equal(clean.uncrawlableCount + clean.malformedCount, 0);
});

test("HTML past Googlebot's 2 MB cut-off is measured even without a Content-Length, while parsing keeps only 1 MB", async () => {
  const { readTextLimited, GOOGLEBOT_HTML_BYTES } = await import("../shared/audit-engine.js");
  const chunk = new Uint8Array(256 * 1024).fill(97);
  const stream = (chunks) =>
    new Response(
      new ReadableStream({
        pull(controller) {
          if (chunks-- > 0) controller.enqueue(chunk);
          else controller.close();
        }
      })
    );
  const big = await readTextLimited(stream(12), 1_000_000, GOOGLEBOT_HTML_BYTES + 1);
  assert.ok(big.bytes > GOOGLEBOT_HTML_BYTES);
  assert.equal(big.text.length, 1_000_000);
  const small = await readTextLimited(stream(2), 1_000_000, GOOGLEBOT_HTML_BYTES + 1);
  assert.equal(small.bytes, 512 * 1024);
  assert.equal(small.text.length, 512 * 1024);
});
