import assert from "node:assert/strict";
import http from "node:http";
import test from "node:test";
import { auditUrl } from "../server/audit/engine.js";
import {
  intentMismatches,
  isAffiliateLink,
  passageCitability,
  staticContentSignals
} from "../shared/content-signals.js";
import { buildQualityAudit } from "../shared/quality-audit.js";
import { selfContradiction } from "../shared/quality-depth.js";

const ORIGIN = "https://acme.example";
const words = (count, seed = "detail") => Array.from({ length: count }, (_, n) => `${seed}${n}`).join(" ");

test("static signals split H2/H3 passages and spot TL;DR, table of contents, semantic markup and affiliate links", () => {
  const markup = `<article><h1>Guide</h1><div class="key-takeaways"><ul><li>Fast</li></ul></div>
    <h2>What is Acme?</h2><p>Acme is a widget tool used by 4,000 teams.</p>
    <h3>Pricing</h3><p>It costs <time datetime="2026-01-01">little</time>. <cite>Gartner</cite> agrees.</p>
    <p><a href="https://amzn.to/abc">Buy</a> <a href="https://www.amazon.com/dp/1?tag=acme-20">Buy</a> <a href="https://vendor.example/">Vendor</a> <a rel="sponsored nofollow" href="https://x.example/">Ad</a></p></article>`;
  const page = `<aside><nav class="toc"><a href="#a">A</a></nav></aside>${markup}`;
  const signals = staticContentSignals(markup, page);
  assert.deepEqual(
    signals.passages.map((row) => [row.heading, row.level]),
    [
      ["What is Acme?", "h2"],
      ["Pricing", "h3"]
    ]
  );
  assert.equal(signals.tldr, true);
  assert.equal(signals.toc, true);
  assert.equal(signals.time, 1);
  assert.equal(signals.article, 1);
  assert.equal(signals.cite, 1);
  assert.equal(signals.affiliateLinks.length, 3);
  const plain = staticContentSignals("<h2>One</h2><p>Text here.</p>");
  assert.equal(plain.tldr, false);
  assert.equal(plain.toc, false);
  assert.equal(isAffiliateLink("https://site.example/go/vendor"), true);
  assert.equal(isAffiliateLink("https://site.example/blog/go-to-market"), false);
});

test("passage citability rewards answer-first, 120-180 words, a named subject and facts, and rewrites pronoun openers", () => {
  const strong = passageCitability({
    heading: "What is Acme CRM?",
    text: `Acme CRM is a sales tool for teams of 5 to 50. ${words(140)}`,
    words: 150
  });
  assert.equal(strong.score, 100);
  assert.deepEqual(strong.fixes, []);
  const weak = passageCitability({ heading: "What is Acme CRM?", text: "It helps you sell more.", words: 5 });
  assert.equal(weak.pronoun, true);
  assert.equal(weak.facts, false);
  assert.ok(weak.score < 50);
  assert.equal(weak.rewrite, "Acme CRM helps you sell more.");
  for (let n = 0; n < 200; n += 7) {
    const score = passageCitability({ heading: `Heading ${n}`, text: words(n), words: n }).score;
    assert.ok(score >= 0 && score <= 100);
  }
});

test("intent mismatch flags a product page ranking where the top 10 are guides", () => {
  const top = (path, n) => ({
    url: `https://site${n}.example${path}`,
    title: path.startsWith("/blog") ? "How to choose a CRM" : "Plans and pricing",
    position: n
  });
  const tracking = {
    status: "ready",
    keywords: [
      {
        keyword: "how to choose a crm",
        position: 7,
        url: `${ORIGIN}/pricing`,
        top: [1, 2, 3, 4, 5, 6].map((n) => top(`/blog/choose-crm-${n}`, n))
      },
      {
        keyword: "acme crm",
        position: 1,
        url: `${ORIGIN}/pricing`,
        top: [1, 2, 3, 4, 5].map((n) => top(`/pricing`, n))
      },
      { keyword: "old row", position: 3, url: `${ORIGIN}/x`, top: [{ position: 1, domain: "a.example" }] }
    ]
  };
  assert.deepEqual(intentMismatches(tracking, []), [
    {
      keyword: "how to choose a crm",
      position: 7,
      url: `${ORIGIN}/pricing`,
      ownIntent: "transactional",
      serpIntent: "informational",
      share: 100
    }
  ]);
  assert.deepEqual(intentMismatches({ status: "skipped" }, []), []);
});

test("a title year newer than the last update is a self-contradiction", () => {
  assert.equal(
    selfContradiction({ title: "Best CRMs 2026", newestDate: Date.parse("2023-05-01") }),
    "title says 2026, but the page was last dated 2023"
  );
  assert.equal(selfContradiction({ title: "Best CRMs 2026", newestDate: Date.parse("2026-02-01") }), "");
  assert.equal(selfContradiction({ title: "Best CRMs", newestDate: Date.parse("2020-02-01") }), "");
});

function page(
  path,
  { title = `Page ${path}`, text = words(400), article = false, signals = {}, firstScreen, ...rest } = {}
) {
  const url = `${ORIGIN}${path}`;
  return {
    url,
    finalUrl: url,
    isHtml: true,
    static: {
      title,
      h1s: [rest.h1 || title],
      headings: [],
      bodyText: text,
      wordCount: rest.wordCount ?? text.split(/\s+/).length,
      links: [],
      internalLinks: (rest.links || []).map((href) => ({ href: `${ORIGIN}${href}` })),
      externalLinks: [],
      images: [],
      qualityFacts: {
        sentences: [],
        signals: { passages: [], tldr: false, toc: false, time: 0, article: 0, cite: 0, affiliateLinks: [], ...signals }
      }
    },
    ...(firstScreen ? { rendered: { title, h1s: [rest.h1 || title], firstScreen } } : {}),
    indexability: { indexable: true, reasons: [] },
    schemaArticle: { isArticle: article, author: Boolean(rest.author), newestDate: rest.newestDate ?? null },
    qualitySchema: { authors: [], orgName: "" }
  };
}

const titles = (audit) => audit.findings.map((finding) => finding.title);

test("E-E-A-T profile is weighted by page type and capped by clickbait, undisclosed affiliate links and contradictions", () => {
  const audit = buildQualityAudit({
    pages: [
      page("/", { links: ["/about", "/contact"] }),
      page("/blog/a", {
        article: true,
        author: true,
        text: `By Ana Ruiz, senior editor with 10 years of experience. We tested 12 tools. ${words(900)}`,
        newestDate: Date.parse("2026-01-01")
      }),
      page("/blog/b", {
        article: true,
        title: "Best CRMs 2026",
        newestDate: Date.parse("2022-01-01"),
        signals: { affiliateLinks: ["https://amzn.to/x"] }
      })
    ]
  });
  const { eeat } = audit;
  assert.ok(eeat.score >= 0 && eeat.score <= 100);
  for (const value of Object.values(eeat.dimensions)) assert.ok(value >= 0 && value <= 100);
  const capped = eeat.capped.find((row) => row.url.endsWith("/blog/b"));
  assert.ok(capped.score <= 50);
  assert.deepEqual(capped.reasons.sort(), ["affiliate links with no disclosure", "title year newer than the content"]);
  assert.ok(titles(audit).includes("Affiliate links with no disclosure"));
  assert.ok(titles(audit).includes("Titles claim a newer year than the content"));
});

test("long articles without TL;DR, table of contents, markup or credentials get findings; ones that have them don't", () => {
  const passages = Array.from({ length: 5 }, (_, n) => ({
    heading: `Step ${n}`,
    level: "h2",
    text: `It works. ${words(20)}`,
    words: 22
  }));
  const bare = (n) =>
    page(`/blog/bare-${n}`, { article: true, author: true, text: `By Sam. ${words(1600)}`, signals: { passages } });
  const audit = buildQualityAudit({ pages: [page("/"), bare(1), bare(2), bare(3)] });
  for (const title of [
    "Long articles open without a TL;DR or key takeaways",
    "Long articles have no table of contents",
    "Articles don't use <article> and <time> markup",
    "Authors show no credentials",
    "Sections are hard for AI answers to quote"
  ])
    assert.ok(titles(audit).includes(title), title);
  assert.equal(audit.citability.blocks, 15);
  assert.ok(audit.citability.weakest[0].rewrite.length > 0);

  const done = (n) =>
    page(`/blog/done-${n}`, {
      article: true,
      author: true,
      text: `By Sam, certified accountant. ${words(1600)}`,
      signals: { tldr: true, toc: true, time: 1, article: 1, passages: [] }
    });
  const clean = buildQualityAudit({ pages: [page("/"), done(1), done(2), done(3)] });
  for (const title of [
    "Long articles open without a TL;DR or key takeaways",
    "Long articles have no table of contents",
    "Articles don't use <article> and <time> markup",
    "Authors show no credentials"
  ])
    assert.ok(!titles(clean).includes(title), title);
});

test("CRO checks: missing first-screen button, weak value proposition, long forms and no social proof", () => {
  const empty = { fold: 800, ctas: [], h1Above: false, leadAbove: false, forms: [{ fields: 9 }], proof: false };
  const good = { fold: 800, ctas: ["Start free"], h1Above: true, leadAbove: true, forms: [{ fields: 3 }], proof: true };
  const bad = buildQualityAudit({
    pages: [page("/", { firstScreen: empty }), page("/pricing", { firstScreen: empty }), page("/blog/x")]
  });
  for (const title of [
    "Key pages have no button in the first screen",
    "No clear value proposition above the fold",
    "Forms ask for too many fields",
    "No testimonials or customer logos on key pages"
  ])
    assert.ok(titles(bad).includes(title), title);
  assert.equal(bad.cro.noCta, 2);
  const fine = buildQualityAudit({
    pages: [page("/", { firstScreen: good }), page("/pricing", { firstScreen: good }), page("/blog/x")]
  });
  assert.deepEqual(fine.cro, { checked: 2, noCta: 0, noValue: 0, longForms: 0, socialProof: true });
  const single = buildQualityAudit({ pages: [page("/", { firstScreen: empty })] });
  assert.equal(
    single.findings.filter((f) => /first screen|above the fold|fields|testimonials/.test(f.title)).length,
    0
  );
});

test(
  "a real rendered audit records the first screen: buttons, H1, forms and social proof",
  { timeout: 120_000 },
  async () => {
    const server = http.createServer((request, response) => {
      if (request.url !== "/") {
        response.writeHead(404, { "content-type": "text/html" });
        return response.end("<!doctype html><title>Not found</title>");
      }
      response.writeHead(200, { "content-type": "text/html" });
      response.end(`<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Acme</title>
      <meta name="viewport" content="width=device-width, initial-scale=1"></head>
      <body><nav><a class="btn" href="/login">Log in</a></nav><main><h1>Payroll for small teams</h1>
      <p>Run payroll for up to 50 people in ten minutes a month.</p><a class="btn btn-primary" href="/start">Start free</a>
      <div style="height:2000px"></div>
      <form><input name="a"><input name="b"><input name="c"><input type="hidden" name="d"><button>Send</button></form>
      <form toolname="convert_units" tooldescription="Convert units"><input name="from"><input name="to"><input name="value"><input name="unit"><button>Convert</button></form>
      <section class="testimonials"><blockquote>Great.</blockquote></section></main></body></html>`);
    });
    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
    try {
      const report = await auditUrl(`http://127.0.0.1:${server.address().port}/`, {
        maxPages: 1,
        pageSpeed: false,
        renderedCrawlTarget: 0
      });
      const screen = report.pages[0].rendered.firstScreen;
      assert.deepEqual(screen.ctas, ["Start free"]);
      assert.equal(screen.h1Above, true);
      assert.equal(screen.leadAbove, true);
      assert.deepEqual(
        screen.forms.map((form) => form.fields),
        [3]
      );
      assert.equal(screen.proof, true);
      assert.ok(!("qualityFacts" in report.pages[0].static));
    } finally {
      server.close();
    }
  }
);
