import assert from "node:assert/strict";
import test from "node:test";
import { extractStaticFacts } from "../shared/audit-engine.js";
import { baseTagFacts, hygieneFindings, retiredMarkup } from "../shared/hygiene-rules.js";
import { structuredDataProblems } from "../shared/site-audit-rules.js";
import { hreflangHeader } from "../shared/site-signal-rules.js";
import { dominantTitleSuffix, logoProbeTargets, siteNameFindings } from "../shared/site-name-rules.js";

const page = (url, html) => {
  const facts = extractStaticFacts(html, url, { status: 200 });
  return { url, finalUrl: url, status: 200, isHtml: true, static: facts, rendered: facts };
};

test("relative URLs resolve against <base href>, while internal and external stay judged by the page's origin", () => {
  const html =
    '<html><head><base href="https://s.example/"><link rel="canonical" href="blog/post"><link rel="alternate" hreflang="de" href="de/blog/post"></head><body><a href="products/a">A</a><img src="img/a.png" alt=""></body></html>';
  const facts = extractStaticFacts(html, "https://s.example/blog/post", { status: 200 });
  assert.equal(facts.links[0].href, "https://s.example/products/a");
  assert.equal(facts.internalLinks.length, 1);
  assert.equal(facts.canonical, "https://s.example/blog/post");
  assert.equal(facts.hreflangs[0].href, "https://s.example/de/blog/post");
  assert.equal(facts.images[0].src, "https://s.example/img/a.png");
  assert.deepEqual(facts.baseTag.issues, [], "a healthy base tag adds no issue");
  const without = extractStaticFacts(html.replace(/<base[^>]*>/, ""), "https://s.example/blog/post", { status: 200 });
  assert.equal(without.links[0].href, "https://s.example/blog/products/a");
});

test("base tags that are empty, malformed, off-site or duplicated are reported, and the first one wins", () => {
  assert.deepEqual(baseTagFacts('<base href="">', "https://s.example/a").issues, ["empty"]);
  assert.deepEqual(baseTagFacts('<base href="https:/s.example/">', "https://s.example/a").issues, ["malformed"]);
  assert.deepEqual(baseTagFacts('<base href="https://cdn.other.com/">', "https://s.example/a").issues, ["other-host"]);
  assert.deepEqual(baseTagFacts('<base href="/x/"><base href="/y/">', "https://s.example/a").issues, [
    "multiple-mismatched"
  ]);
  assert.equal(baseTagFacts('<base href="/x/"><base href="/y/">', "https://s.example/a").href, "https://s.example/x/");
  assert.equal(baseTagFacts('<base target="_blank">', "https://s.example/a").count, 0);
  assert.equal(baseTagFacts('<!-- <base href="https://old.example/"> -->', "https://s.example/a").count, 0);
  const pages = [
    page(
      "https://s.example/",
      '<html><head><base href="https://cdn.other.com/"></head><body><a href="x">x</a></body></html>'
    )
  ];
  assert.equal(pages[0].static.links[0].href, "https://cdn.other.com/x");
  const finding = hygieneFindings({ pages }).find((item) => /<base> tag/.test(item.title));
  assert.equal(finding.severity, "warning");
  assert.match(finding.evidence, /points to another site/);
});

test("practice problem Quiz markup is retired but Education Q&A flashcards are validated instead", () => {
  const practice = JSON.stringify({
    "@type": "Quiz",
    hasPart: [{ "@type": "Question", eduQuestionType: "Multiple choice" }]
  });
  const flashcard = (question) =>
    JSON.stringify({ "@context": "https://schema.org", "@type": "Quiz", hasPart: [question] });
  assert.ok(retiredMarkup([practice]).has("Quiz"));
  const good = flashcard({
    "@type": "Question",
    eduQuestionType: "Flashcard",
    text: "What is 2+2?",
    acceptedAnswer: { "@type": "Answer", text: "4" }
  });
  assert.equal(retiredMarkup([good]).has("Quiz"), false);
  assert.deepEqual(structuredDataProblems([good]), []);
  const broken = flashcard({
    "@type": "Question",
    eduQuestionType: "Flashcard",
    acceptedAnswer: { "@type": "Answer" }
  });
  const [problem] = structuredDataProblems([broken]);
  assert.equal(problem.type, "Quiz");
  assert.deepEqual(problem.missing, ["hasPart[0].text", "hasPart[0].acceptedAnswer.text"]);
  assert.match(problem.doc, /education-qa$/);
  assert.deepEqual(structuredDataProblems([practice]), [], "retired practice problems aren't validated");
});

test("hreflang keeps the raw href so relative and protocol-relative alternates can be flagged", () => {
  const facts = extractStaticFacts(
    '<html><head><link rel="alternate" hreflang="de" href="/de/"><link rel="alternate" hreflang="fr" href="//s.example/fr/"><link rel="alternate" hreflang="en" href="https://s.example/"></head><body></body></html>',
    "https://s.example/",
    { status: 200 }
  );
  assert.deepEqual(
    facts.hreflangs.map((tag) => tag.rawHref),
    ["/de/", "//s.example/fr/", "https://s.example/"]
  );
  const header = hreflangHeader(
    '</de/>; rel="alternate"; hreflang="de", <https://s.example/>; rel="alternate"; hreflang="en"'
  );
  assert.deepEqual(
    header.map((tag) => tag.href),
    ["/de/", "https://s.example/"]
  );
});

test("site name and logo are checked on every site's homepage", () => {
  const head = (extra) =>
    `<html><head><title>Pricing | Acme</title><meta property="og:site_name" content="Acme Tools">${extra}</head><body></body></html>`;
  const plain = [page("https://s.example/", head(""))];
  const findings = siteNameFindings({ pages: plain });
  const name = findings.find((item) => item.title === "Google can't confirm your site name");
  assert.match(name.evidence, /no WebSite markup/);
  assert.match(name.fix, /"name":"Acme Tools"/);
  assert.ok(findings.some((item) => item.title === "Google can't use your logo"));

  const markup = (value) => `<script type="application/ld+json">${JSON.stringify(value)}</script>`;
  const good = [
    page(
      "https://s.example/",
      head(
        markup({
          "@context": "https://schema.org",
          "@graph": [
            { "@type": "WebSite", name: "Acme Tools", alternateName: "Acme" },
            { "@type": "Organization", name: "Acme", logo: { "@type": "ImageObject", url: "/logo.png" } }
          ]
        })
      )
    )
  ];
  assert.deepEqual(logoProbeTargets(good), [
    { url: "https://s.example/logo.png", kind: "logo", page: "https://s.example/" }
  ]);
  assert.deepEqual(
    siteNameFindings({
      pages: good,
      imageProbes: [{ url: "https://s.example/logo.png", kind: "logo", ok: true, meta: { width: 512, height: 512 } }]
    }),
    []
  );
  const small = siteNameFindings({
    pages: good,
    imageProbes: [{ url: "https://s.example/logo.png", kind: "logo", ok: true, meta: { width: 64, height: 64 } }]
  });
  assert.match(small[0].evidence, /64x64 px, under Google's 112x112/);
  const missing = siteNameFindings({
    pages: good,
    imageProbes: [{ url: "https://s.example/logo.png", kind: "logo", ok: false }]
  });
  assert.match(missing[0].evidence, /didn't load as an image/);

  const ico = [
    page(
      "https://s.example/",
      head(markup({ "@type": "WebSite", name: "Other" }) + markup({ "@type": "Organization", logo: "/favicon.ico" }))
    )
  ];
  const evidence = siteNameFindings({ pages: ico })
    .map((item) => item.evidence)
    .join(" ");
  assert.match(evidence, /differs from og:site_name "Acme Tools"/);
  assert.match(evidence, /format Google Images doesn't index/);

  assert.deepEqual(siteNameFindings({ pages: [page("https://s.example/blog/a", head(""))] }), [], "needs the homepage");
});

test("the title suffix most pages share is the brand", () => {
  assert.equal(dominantTitleSuffix(["Home | Acme", "Pricing | Acme", "Blog – Acme", "About"]), "Acme");
  assert.equal(dominantTitleSuffix(["Home", "Pricing", "Blog | Acme"]), "");
  assert.equal(dominantTitleSuffix(["A | Acme"]), "");
});

test("a real rendered audit reads headings, links and text inside shadow roots and resolves links against <base>", async () => {
  const http = await import("node:http");
  const { auditUrl } = await import("../server/audit/engine.js");
  const words = "Shadow content words are counted like any other page text here. ".repeat(20);
  const home = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Shadow home page for the rendered test</title>
<base href="/app/"></head><body><x-card></x-card><a href="docs">Docs</a>
<script>customElements.define("x-card", class extends HTMLElement { connectedCallback() {
  const root = this.attachShadow({ mode: "open" });
  root.innerHTML = '<h1>Inside the shadow</h1><p>${words}</p><a href="/inner">Inner</a>';
} });</script></body></html>`;
  const server = http.createServer((request, response) => {
    if (request.url === "/robots.txt") {
      response.writeHead(200, { "content-type": "text/plain" });
      return response.end("User-agent: *\nAllow: /\n");
    }
    response.writeHead(200, { "content-type": "text/html; charset=utf-8" });
    response.end(
      request.url === "/" ? home : "<html><head><title>Other</title></head><body><h1>Other</h1></body></html>"
    );
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  try {
    const origin = `http://127.0.0.1:${server.address().port}`;
    const report = await auditUrl(`${origin}/`, { maxPages: 1, pageSpeed: false });
    const rendered = report.pages[0].rendered;
    assert.deepEqual(rendered.h1s, ["Inside the shadow"]);
    const hrefs = rendered.links.map((link) => new URL(link.href).pathname);
    assert.ok(hrefs.includes("/inner"), "links inside the shadow root are found");
    assert.ok(hrefs.includes("/app/docs"), "relative links resolve against <base>");
    assert.ok(rendered.wordCount > 150, `shadow text counts toward the word count (got ${rendered.wordCount})`);
  } finally {
    server.close();
  }
});
