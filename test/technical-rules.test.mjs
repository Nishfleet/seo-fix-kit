import assert from "node:assert/strict";
import test from "node:test";
import { buildCrawlIntelligence, cosine, tfidfVectors } from "../shared/crawl-intelligence.js";
import { extractStaticFacts } from "../shared/audit-engine.js";
import {
  compactTechnicalFacts,
  conditionalRequestHeaders,
  detectLanguage,
  dynamicServingWithoutVary,
  isAffiliateLink,
  jsonLdEscapeProblems,
  microdataTypes,
  paginationOf,
  technicalFindings
} from "../shared/technical-rules.js";

const ENGLISH =
  "This is the guide to running shoes and how you can choose the right pair for your feet. We test every shoe on the road and on the trail, and we have notes on fit, grip and comfort that you will want to read before you buy. ".repeat(
    4
  );
const SPANISH =
  "Esta es la guía de zapatillas para correr y cómo elegir el par correcto para tus pies. Probamos cada zapatilla en la carretera y en el sendero, y tenemos notas sobre el ajuste, el agarre y la comodidad que lo que debes leer antes de comprar por la tienda. ".repeat(
    4
  );

function pageFrom(url, html, extra = {}) {
  const facts = extractStaticFacts(html, url, { status: 200 });
  return { url, finalUrl: url, status: 200, isHtml: true, static: facts, rendered: {}, headers: {}, ...extra };
}

const titlesOf = (findings) => findings.map((item) => item.title);

test("JSON-LD escaping: entities, double escapes and entity-encoded blocks are found; clean JSON passes", () => {
  const html = `<script type="application/ld+json">{"@context":"https://schema.org","@type":"Product","name":"Salt &amp; Pepper"}</script>
<script type="application/ld+json">{"@type":"Organization","url":"https:\\\\/\\\\/a.example\\\\/"}</script>
<script type="application/ld+json">{&quot;@type&quot;:&quot;Thing&quot;}</script>
<script type="application/ld+json">{"@type":"Product","name":"Salt & Pepper","url":"https:\\/\\/a.example\\/"}</script>`;
  const problems = jsonLdEscapeProblems(html);
  assert.equal(problems.length, 3);
  assert.match(problems[0], /block 1 .*&amp;/);
  assert.match(problems[1], /block 2 is escaped twice/);
  assert.match(problems[2], /block 3 is HTML-escaped/);
});

test("microdata types and duplicate entity finding ignore generic types", () => {
  assert.deepEqual(
    microdataTypes(
      '<div itemscope itemtype="https://schema.org/Product"><span itemtype="http://schema.org/WebPage"></span></div>'
    ),
    ["Product", "WebPage"]
  );
  const html = `<html lang="en"><head><script type="application/ld+json">{"@context":"https://schema.org","@type":["Product","WebPage"],"name":"x"}</script></head>
<body><div itemscope itemtype="https://schema.org/Product"><span itemprop="name">x</span></div><div itemscope itemtype="https://schema.org/WebPage"></div></body></html>`;
  const found = technicalFindings({ pages: [pageFrom("https://a.example/p", html)] });
  const duplicate = found.find((item) => item.title.startsWith("The same entity"));
  assert.ok(duplicate);
  assert.match(duplicate.evidence, /\(Product\)/);
});

test("broken #anchors: same-page and cross-page fragments are checked against real ids", () => {
  const body = (links, ids) =>
    `<html lang="en"><body>${ids.map((id) => `<h2 id="${id}">Section</h2>`).join("")}<a name="legacy"></a>${links}<p>${ENGLISH}</p></body></html>`;
  const home = pageFrom(
    "https://a.example/",
    body(
      '<a href="#faq">ok</a><a href="#missing">bad</a><a href="#top">top</a><a href="#/route">spa</a><a href="#legacy">named</a><a href="/guide#steps">ok</a><a href="/guide#gone">bad</a><a href="/thin#x">thin</a><a href="https://other.example/#nope">ext</a>',
      ["faq"]
    )
  );
  const guide = pageFrom("https://a.example/guide", body("", ["steps"]));
  const thin = pageFrom("https://a.example/thin", "<html><body><div id=root></div></body></html>");
  const finding = technicalFindings({ pages: [home, guide, thin] }).find((item) => item.title.includes("#anchors"));
  assert.ok(finding);
  assert.match(finding.evidence, /^2 links/);
  assert.match(finding.evidence, /#missing/);
  assert.match(finding.evidence, /\/guide#gone/);
  compactTechnicalFacts([home]);
  assert.equal(home.static.hygiene.technical.ids, undefined);
  assert.equal(home.static.hygiene.technical.fragmentLinks, undefined);
});

test("language detection matches text and flags lang and hreflang that disagree", () => {
  assert.equal(detectLanguage(ENGLISH), "en");
  assert.equal(detectLanguage(SPANISH), "es");
  assert.equal(detectLanguage("too short"), null);
  const wrong = pageFrom(
    "https://a.example/es/",
    `<html lang="en-US"><head><link rel="alternate" hreflang="en" href="https://a.example/es/"></head><body><p>${SPANISH}</p></body></html>`
  );
  const right = pageFrom("https://a.example/", `<html lang="en"><body><p>${ENGLISH}</p></body></html>`);
  const norwegian = pageFrom("https://a.example/no/", `<html lang="nb"><body><p>${ENGLISH}</p></body></html>`);
  const finding = technicalFindings({ pages: [right, wrong] }).find((item) => item.title.startsWith("Page text"));
  assert.ok(finding);
  assert.match(finding.evidence, /\/es\/ reads as Spanish but says lang="en-US" and hreflang="en"/);
  assert.equal(titlesOf(technicalFindings({ pages: [right] })).length, 0);
  assert.ok(technicalFindings({ pages: [norwegian] }).some((item) => item.title.startsWith("Page text")));
});

test("pagination: page 2+ canonical to page 1 is flagged, self canonicals are not", () => {
  assert.equal(paginationOf("https://a.example/shop?page=1"), null);
  assert.deepEqual(paginationOf("https://a.example/blog/page/3/").firstUrls, [
    "https://a.example/blog/",
    "https://a.example/blog"
  ]);
  const toFirst = pageFrom(
    "https://a.example/shop?page=2",
    '<html><head><link rel="canonical" href="https://a.example/shop"></head><body></body></html>'
  );
  const pathFirst = pageFrom(
    "https://a.example/blog/page/2/",
    '<html><head><link rel="canonical" href="https://a.example/blog/"></head><body></body></html>'
  );
  const self = pageFrom(
    "https://a.example/shop?page=3",
    '<html><head><link rel="canonical" href="https://a.example/shop?page=3"></head><body></body></html>'
  );
  const finding = technicalFindings({ pages: [toFirst, pathFirst, self] }).find((item) =>
    item.title.startsWith("Paginated")
  );
  assert.ok(finding);
  assert.match(finding.evidence, /\/shop\?page=2 → \/shop/);
  assert.match(finding.evidence, /\/blog\/page\/2\//);
  assert.doesNotMatch(finding.evidence, /page=3/);
});

test("comment links need ugc and affiliate links need sponsored", () => {
  assert.equal(isAffiliateLink("https://www.amazon.com/dp/B01?tag=site-20"), true);
  assert.equal(isAffiliateLink("https://amzn.to/abc"), true);
  assert.equal(isAffiliateLink("https://shop.example/?irclickid=1"), true);
  assert.equal(isAffiliateLink("https://www.amazon.com/dp/B01"), false);
  assert.equal(isAffiliateLink("https://example.com/?ref=home"), false);
  const html = `<html><body><article><a href="https://amzn.to/x">buy</a><a href="https://amzn.to/y" rel="sponsored">ok</a></article>
<ol class="comment-list"><li class="comment"><div class="comment-content"><a href="https://spam.example/">spam</a>
<a href="https://ok.example/" rel="external nofollow ugc">ok</a><a href="/internal">self</a></div></li></ol>
<div class="commentary-box"><a href="https://not-comments.example/">no</a></div></body></html>`;
  const page = pageFrom("https://a.example/post", html);
  const facts = page.static.hygiene.technical;
  assert.deepEqual(facts.unmarkedComments, ["https://spam.example/"]);
  assert.deepEqual(facts.unmarkedPaid, ["https://amzn.to/x"]);
  const finding = technicalFindings({ pages: [page] }).find((item) => item.title.startsWith("Comment and paid"));
  assert.match(finding.evidence, /1 comment link without rel=ugc/);
  assert.match(finding.evidence, /1 affiliate link without rel=sponsored/);
});

test("conditional requests: only validators the server then ignores are flagged", () => {
  assert.deepEqual(conditionalRequestHeaders({ ETag: 'W/"1"' }).request, { "if-none-match": 'W/"1"' });
  assert.deepEqual(conditionalRequestHeaders({ "last-modified": "Tue" }).request, { "if-modified-since": "Tue" });
  assert.equal(conditionalRequestHeaders({}).request, null);
  const probe = (extra) => titlesOf(technicalFindings({ conditionalProbe: { url: "https://a.example/", ...extra } }));
  assert.deepEqual(probe({ etag: "", lastModified: "" }), []);
  assert.deepEqual(probe({ etag: '"1"', status: 200 }), ["Server ignores conditional requests and never answers 304"]);
  assert.deepEqual(probe({ etag: '"1"', status: 304 }), []);
  assert.deepEqual(probe({ etag: '"1"', status: null }), []);
});

test("dynamic serving needs Vary: User-Agent; identical or varied responses pass", () => {
  const sample = (vary, bytes, title = ["A", "A"]) => ({
    url: "https://a.example/",
    desktop: { title: title[0] },
    mobile: { title: title[1] },
    vary: { desktop: vary, mobile: vary },
    bytes: { desktop: bytes[0], mobile: bytes[1] }
  });
  assert.equal(dynamicServingWithoutVary([sample("", [1000, 1010])]).length, 0);
  assert.equal(dynamicServingWithoutVary([sample("", [1000, 600])]).length, 1);
  assert.equal(dynamicServingWithoutVary([sample("Accept-Encoding, User-Agent", [1000, 600])]).length, 0);
  assert.equal(dynamicServingWithoutVary([sample("", [1000, 1000], ["A", "B"])]).length, 1);
  assert.deepEqual(titlesOf(technicalFindings({ parity: [sample("", [1000, 500])] })), [
    "Different HTML for phones without a Vary: User-Agent header"
  ]);
});

test("a clean site raises none of the technical findings", () => {
  const html = `<html lang="en"><head><link rel="canonical" href="https://a.example/"><script type="application/ld+json">{"@context":"https://schema.org","@type":"Organization","name":"A & B"}</script></head><body><h2 id="faq">FAQ</h2><a href="#faq">faq</a><a href="https://partner.example/" rel="sponsored">p</a><p>${ENGLISH}</p></body></html>`;
  assert.deepEqual(
    technicalFindings({
      pages: [pageFrom("https://a.example/", html)],
      conditionalProbe: { url: "https://a.example/", etag: '"1"', status: 304 }
    }),
    []
  );
});

test("TF-IDF cosine is symmetric, bounded and 1 for identical text", () => {
  const docs = [
    ["red", "shoe", "trail", "grip"],
    ["red", "shoe", "trail", "grip"],
    ["tax", "invoice", "vat", "refund"],
    ["red", "boot", "snow"]
  ];
  const vectors = tfidfVectors(docs);
  for (let i = 0; i < docs.length; i += 1)
    for (let j = 0; j < docs.length; j += 1) {
      const value = cosine(vectors[i], vectors[j]);
      assert.ok(value >= -1e-9 && value <= 1 + 1e-9);
      assert.ok(Math.abs(value - cosine(vectors[j], vectors[i])) < 1e-12);
    }
  assert.ok(Math.abs(cosine(vectors[0], vectors[1]) - 1) < 1e-9);
  assert.equal(cosine(vectors[0], vectors[2]), 0);
});

test("crawl intelligence finds reworded duplicates and an off-topic page", () => {
  const words = "trail running shoes grip cushion outsole midsole drop stack rocky lacing heel toe fit".split(" ");
  const pick = (count, step) => Array.from({ length: count }, (_, i) => words[(i * step) % words.length]).join(" ");
  const pages = ["home", "alpha", "bravo", "charlie", "delta", "echo", "foxtrot", "golf", "hotel"].map((seed, i) => ({
    url: i ? `https://a.example/${seed}` : "https://a.example/",
    status: 200,
    rendered: { title: seed, bodyText: `${pick(150, i + 1)} ${seed}` }
  }));
  const pasta = "pasta tomato basil oregano garlic olive simmer sauce parmesan noodle".split(" ");
  const repeat = (list, count) => Array.from({ length: count }, (_, i) => list[i % list.length]).join(" ");
  pages.push({
    url: "https://a.example/recipe",
    status: 200,
    rendered: { title: "Recipe", bodyText: repeat(pasta, 160) }
  });
  const ski = "ski slope powder piste chairlift goggles wax binding avalanche glacier".split(" ");
  const twin = (filler) => `${repeat(ski, 150)} ${filler.join(" ")}`;
  pages.push({
    url: "https://a.example/ski-guide",
    status: 200,
    rendered: {
      title: "Ski guide",
      bodyText: twin("first second third fourth fifth sixth seventh eighth ninth tenth".split(" "))
    }
  });
  pages.push({
    url: "https://a.example/skiing-tips",
    status: 200,
    rendered: {
      title: "Skiing tips",
      bodyText: twin("north south east west upper lower inner outer early later".split(" "))
    }
  });
  const result = buildCrawlIntelligence({ url: "https://a.example/", pages });
  assert.deepEqual(
    result.checks.offTopicPages.map((item) => item.label),
    ["/recipe"]
  );
  assert.deepEqual(
    result.checks.semanticDuplicatePairs.map((pair) => [pair.left.label, pair.right.label]),
    [["/ski-guide", "/skiing-tips"]]
  );
  assert.ok(result.checks.duplicateContentPairs.every((pair) => pair.left.label !== "/ski-guide"));
  const titles = result.repairOpportunities.map((item) => item.title);
  assert.ok(titles.includes("Pages are off-topic for the rest of the site"));
  assert.ok(titles.includes("Pages cover the same topic in different words"));
});

test("Lighthouse 13 insight audits win over the legacy audits they replace", async () => {
  const { pageSpeedOpportunityIds } = await import("../shared/audit-engine.js");
  assert.deepEqual(
    pageSpeedOpportunityIds({
      "render-blocking-resources": {},
      "render-blocking-insight": {},
      "uses-long-cache-ttl": {},
      "modern-image-formats": {},
      "image-delivery-insight": { scoreDisplayMode: "notApplicable" },
      "document-latency-insight": {}
    }),
    ["render-blocking-insight", "modern-image-formats", "document-latency-insight", "uses-long-cache-ttl"]
  );
});
