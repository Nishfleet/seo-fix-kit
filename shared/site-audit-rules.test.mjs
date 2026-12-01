import assert from "node:assert/strict";
import http from "node:http";
import test from "node:test";
import fc from "fast-check";
import {
  comparableUrl,
  headTagProblems,
  hostVariantFindings,
  hostVariantProbes,
  indexabilityOf,
  internalLinkScores,
  linkGraph,
  metaRefreshTarget,
  pageRank,
  pageRuleFindings,
  renderChanges,
  robotsRules,
  siteRuleFindings,
  structuredDataProblems,
  urlHygieneProblems
} from "./site-audit-rules.js";
import { buildFixKitFiles } from "./fix-kit-files.js";
import { fieldVitalsVerdict } from "./audit-engine.js";
import { accessibilityFinding, internalLinkSuggestions } from "./site-audit-rules.js";

const ORIGIN = "https://site.example";

function graphArbitrary(maxNodes = 12) {
  return fc.integer({ min: 1, max: maxNodes }).chain((size) =>
    fc.record({
      size: fc.constant(size),
      edges: fc.array(fc.uniqueArray(fc.integer({ min: 0, max: size - 1 }), { maxLength: size }), {
        minLength: size,
        maxLength: size
      })
    })
  );
}

function withoutSelfLoops(graph) {
  return {
    size: graph.size,
    edges: graph.edges.map((targets, source) => targets.filter((target) => target !== source))
  };
}

function page(path, facts = {}, extra = {}) {
  const url = `${ORIGIN}${path}`;
  const rendered = {
    source: "rendered-dom",
    finalUrl: url,
    title: "Page",
    robots: null,
    canonical: url,
    hreflangs: [],
    internalLinks: [],
    ...facts
  };
  return {
    url,
    finalUrl: url,
    status: 200,
    redirected: false,
    headers: {},
    static: { ...rendered, source: "static-html" },
    rendered,
    ...extra
  };
}

const link = (path, rel = "") => ({ href: `${ORIGIN}${path}`, rel });

test("PageRank is a probability distribution with the teleport floor, for any link graph", () => {
  fc.assert(
    fc.property(graphArbitrary(), (raw) => {
      const graph = withoutSelfLoops(raw);
      const rank = pageRank(graph);
      const total = rank.reduce((sum, value) => sum + value, 0);
      assert.ok(Math.abs(total - 1) < 1e-9, `ranks sum to ${total}`);
      const floor = 0.15 / graph.size;
      for (const value of rank) assert.ok(value >= floor - 1e-12);
    })
  );
});

test("PageRank does not depend on how pages are numbered", () => {
  fc.assert(
    fc.property(
      graphArbitrary(8).chain((graph) =>
        fc.tuple(
          fc.constant(withoutSelfLoops(graph)),
          fc.shuffledSubarray([...Array(graph.size).keys()], { minLength: graph.size })
        )
      ),
      ([graph, order]) => {
        const relabel = new Array(graph.size);
        order.forEach((oldIndex, newIndex) => (relabel[oldIndex] = newIndex));
        const permuted = { size: graph.size, edges: new Array(graph.size) };
        graph.edges.forEach((targets, source) => {
          permuted.edges[relabel[source]] = targets.map((target) => relabel[target]);
        });
        const before = pageRank(graph);
        const after = pageRank(permuted);
        before.forEach((value, index) => assert.ok(Math.abs(value - after[relabel[index]]) < 1e-9));
      }
    )
  );
});

test("adding an internal link never lowers the linked page's score", () => {
  fc.assert(
    fc.property(
      graphArbitrary(8).chain((graph) =>
        fc.tuple(
          fc.constant(withoutSelfLoops(graph)),
          fc.integer({ min: 0, max: graph.size - 1 }),
          fc.integer({ min: 0, max: graph.size - 1 })
        )
      ),
      ([graph, from, to]) => {
        fc.pre(from !== to && !graph.edges[from].includes(to));
        const before = pageRank(graph)[to];
        const edges = graph.edges.map((targets, source) => (source === from ? [...targets, to] : targets));
        const after = pageRank({ size: graph.size, edges })[to];
        assert.ok(after >= before - 1e-12, `${after} < ${before}`);
      }
    )
  );
});

test("link scores top out at 100, ignore nofollow and self links, and count unique inbound pages", () => {
  const pages = [
    page("/", { internalLinks: [link("/a"), link("/a"), link("/b", "nofollow"), link("/")] }),
    page("/a", { internalLinks: [link("/")] }),
    page("/b", { internalLinks: [link("/a")] })
  ];
  const scores = internalLinkScores(pages);
  assert.equal(Math.max(...scores.map((item) => item.score)), 100);
  assert.deepEqual(
    scores.map((item) => item.inlinks),
    [1, 2, 0]
  );
  assert.deepEqual(linkGraph(pages).edges, [[1], [0], [1]]);
  fc.assert(
    fc.property(graphArbitrary(), (raw) => {
      const graph = withoutSelfLoops(raw);
      const built = graph.edges.map((targets, index) =>
        page(`/p${index}`, { internalLinks: targets.map((target) => link(`/p${target}`)) })
      );
      for (const { score } of internalLinkScores(built)) assert.ok(score >= 0 && score <= 100);
      assert.equal(Math.max(...internalLinkScores(built).map((item) => item.score)), 100);
    })
  );
});

test("comparableUrl is idempotent and ignores fragments", () => {
  fc.assert(
    fc.property(fc.webUrl({ withFragments: true, withQueryParameters: true }), (url) => {
      const once = comparableUrl(url);
      assert.equal(comparableUrl(once), once);
      assert.equal(once.includes("#"), false);
    })
  );
});

test("clean lowercase hyphenated paths raise no URL hygiene problem, and one uppercase letter always does", () => {
  const segment = fc.stringMatching(/^[a-z0-9]+(-[a-z0-9]+)*$/);
  fc.assert(
    fc.property(fc.array(segment, { maxLength: 4 }), (parts) => {
      const url = `${ORIGIN}/${parts.join("/")}`;
      fc.pre(url.length <= 115);
      assert.deepEqual(urlHygieneProblems(url), []);
      assert.ok(urlHygieneProblems(`${ORIGIN}/${parts.join("/")}X`).includes("uppercase"));
    })
  );
  assert.deepEqual(urlHygieneProblems(`${ORIGIN}/About_Us//x%20y`), [
    "uppercase",
    "underscore",
    "space",
    "double-slash"
  ]);
  assert.deepEqual(urlHygieneProblems(`${ORIGIN}/caf%C3%A9`), ["non-ascii"]);
  assert.deepEqual(urlHygieneProblems(`${ORIGIN}/?Query_String=Yes`), []);
});

test("a page is indexable exactly when no blocking reason applies", () => {
  const rules = robotsRules({ ok: true, url: `${ORIGIN}/robots.txt`, body: "User-agent: *\nDisallow: /private\n" });
  const reasons = fc.record({
    status: fc.constantFrom(200, 204, 301, 404, 500),
    redirected: fc.boolean(),
    metaNoindex: fc.boolean(),
    headerNoindex: fc.boolean(),
    canonicalElsewhere: fc.boolean(),
    blocked: fc.boolean()
  });
  fc.assert(
    fc.property(reasons, (r) => {
      const path = r.blocked ? "/private/page" : "/page";
      const target = page(path, {
        robots: r.metaNoindex ? "noindex, follow" : "index",
        canonical: r.canonicalElsewhere ? `${ORIGIN}/other` : `${ORIGIN}${path}`
      });
      target.status = r.status;
      target.redirected = r.redirected;
      target.headers = r.headerNoindex ? { "X-Robots-Tag": "noindex" } : {};
      const verdict = indexabilityOf(target, rules);
      const expectBlocked =
        r.status < 200 ||
        r.status >= 300 ||
        r.redirected ||
        r.metaNoindex ||
        r.headerNoindex ||
        r.canonicalElsewhere ||
        r.blocked;
      assert.equal(verdict.indexable, !expectBlocked);
      assert.equal(verdict.indexable, verdict.reasons.length === 0);
    })
  );
});

const fullProduct = {
  "@context": "https://schema.org",
  "@type": "Product",
  name: "Widget",
  offers: { "@type": "Offer", price: "12.00", priceCurrency: "USD" }
};

test("structured data checks never throw on arbitrary JSON and stay quiet on complete Product markup", () => {
  fc.assert(
    fc.property(fc.json(), (text) => {
      assert.ok(Array.isArray(structuredDataProblems([text])));
    })
  );
  fc.assert(
    fc.property(
      fc.dictionary(
        fc.string().filter((key) => !key.startsWith("@")),
        fc.jsonValue()
      ),
      (extra) => {
        fc.pre(!("name" in extra) && !("offers" in extra));
        assert.deepEqual(structuredDataProblems([JSON.stringify({ ...extra, ...fullProduct })]), []);
      }
    )
  );
  assert.deepEqual(structuredDataProblems(["{not json"]), []);
});

test("structured data reports each missing required property against Google's rules", () => {
  const problems = structuredDataProblems([
    JSON.stringify({ "@context": "https://schema.org", "@type": "Product", name: "Widget" }),
    JSON.stringify({
      "@context": "https://schema.org",
      "@graph": [
        {
          "@type": "BreadcrumbList",
          itemListElement: [
            { "@type": "ListItem", position: 1, name: "Home" },
            { "@type": "ListItem", position: 2, name: "Shop" }
          ]
        },
        {
          "@type": "FAQPage",
          mainEntity: [{ "@type": "Question", name: "Why?", acceptedAnswer: { "@type": "Answer" } }]
        },
        {
          "@type": "JobPosting",
          title: "Dev",
          description: "d",
          datePosted: "2026-01-01",
          hiringOrganization: "Acme",
          jobLocationType: "TELECOMMUTE"
        },
        { "@type": "Event", name: "Launch" },
        {
          "@type": "Organization",
          review: { "@type": "Review", author: "A", reviewRating: { "@type": "Rating", ratingValue: 5 } }
        }
      ]
    })
  ]);
  assert.deepEqual(
    problems.map((item) => `${item.type}: ${item.missing.join(", ")}`),
    [
      "Product: offers or review or aggregateRating",
      "BreadcrumbList: itemListElement[0].item",
      "Question: acceptedAnswer.text",
      "Event: startDate, location"
    ]
  );
  assert.match(problems[0].doc, /^https:\/\/developers\.google\.com\/search\/docs\/appearance\/structured-data\//);
});

test("identical raw and rendered facts never report a JavaScript change", () => {
  fc.assert(
    fc.property(
      fc.record({ title: fc.string(), robots: fc.option(fc.string()), canonical: fc.option(fc.webUrl()) }),
      (facts) => {
        assert.deepEqual(renderChanges({ ...facts, source: "static-html" }, { ...facts, source: "rendered-dom" }), []);
      }
    )
  );
  assert.deepEqual(
    renderChanges(
      { source: "static-html", title: "x", robots: "noindex" },
      { source: "static-html", title: "y", robots: null }
    ),
    []
  );
});

test("noindex removed by JavaScript is critical, because Google never runs that JavaScript", () => {
  const target = page("/js", { robots: null, title: "Rendered" });
  target.static = { ...target.static, robots: "noindex", title: "Raw", canonical: `${ORIGIN}/raw` };
  const findings = pageRuleFindings(target, "/js");
  assert.deepEqual(
    findings.map((item) => [item.severity, item.title]),
    [
      ["warning", "Canonical changed by JavaScript on /js"],
      ["critical", "Noindex in raw HTML on /js"],
      ["notice", "Title changed by JavaScript on /js"]
    ]
  );
});

test("head tags: one of each is clean, conflicting canonicals are critical", () => {
  fc.assert(
    fc.property(
      fc.integer({ min: 0, max: 1 }),
      fc.integer({ min: 0, max: 1 }),
      fc.integer({ min: 0, max: 1 }),
      (title, description, robots) => {
        assert.deepEqual(headTagProblems({ canonicals: [`${ORIGIN}/`], title, description, robots }).duplicates, []);
      }
    )
  );
  const conflict = pageRuleFindings(
    page("/", { headTags: { canonicals: [`${ORIGIN}/a`, `${ORIGIN}/b`], title: 2 } }),
    "home"
  );
  assert.equal(conflict[0].severity, "critical");
  assert.match(conflict[0].evidence, /2 canonical tags with different URLs/);
  const same = pageRuleFindings(page("/", { headTags: { canonicals: [`${ORIGIN}/`, `${ORIGIN}/#top`] } }), "home");
  assert.equal(same[0].severity, "warning");
});

test("meta refresh targets resolve against the page", () => {
  assert.equal(metaRefreshTarget("0; url=/new", `${ORIGIN}/old`), `${ORIGIN}/new`);
  assert.equal(metaRefreshTarget("5;URL='https://x.example/'", ORIGIN), "https://x.example/");
  assert.equal(metaRefreshTarget("30", ORIGIN), "");
});

test("sitemap findings only ever name URLs the sitemap lists", () => {
  const kinds = fc.constantFrom("ok", "noindex", "redirect", "error", "canonical");
  fc.assert(
    fc.property(fc.array(fc.tuple(kinds, fc.boolean()), { minLength: 1, maxLength: 8 }), (spec) => {
      const pages = spec.map(([kind], index) => {
        const target = page(`/p${index}`, {
          robots: kind === "noindex" ? "noindex" : null,
          canonical: kind === "canonical" ? `${ORIGIN}/` : `${ORIGIN}/p${index}`
        });
        if (kind === "redirect") target.redirected = true;
        if (kind === "error") target.status = 404;
        return target;
      });
      const listed = pages.filter((_, index) => spec[index][1]).map((item) => item.url);
      const findings = siteRuleFindings({ pages, sitemapUrls: listed }).filter((item) =>
        item.title.startsWith("Sitemap lists")
      );
      const named = findings.flatMap((item) =>
        pages.map((p) => p.url).filter((url) => item.evidence.includes(`${url},`) || item.evidence.includes(`${url}.`))
      );
      for (const url of named) assert.ok(listed.includes(url), `${url} was not in the sitemap`);
      const expectProblem = spec.some(([kind, inSitemap]) => inSitemap && kind !== "ok");
      assert.equal(findings.length > 0, expectProblem);
    })
  );
});

test("hreflang pairs: reciprocal is clean, one-way and non-indexable targets are reported", () => {
  const en = page("/", {
    hreflangs: [
      { hreflang: "en", href: `${ORIGIN}/` },
      { hreflang: "fr", href: `${ORIGIN}/fr/` }
    ]
  });
  const frBack = page("/fr/", {
    hreflangs: [
      { hreflang: "fr", href: `${ORIGIN}/fr/` },
      { hreflang: "en", href: `${ORIGIN}/` }
    ]
  });
  assert.equal(
    siteRuleFindings({ pages: [en, frBack] }).some((item) => /hreflang/i.test(item.title)),
    false
  );

  const frOneWay = page("/fr/");
  assert.deepEqual(
    siteRuleFindings({ pages: [en, frOneWay] })
      .filter((item) => /hreflang/i.test(item.title))
      .map((item) => item.title),
    ["Hreflang annotations are missing return links"]
  );

  const frNoindex = page("/fr/", { robots: "noindex" });
  assert.deepEqual(
    siteRuleFindings({ pages: [en, frNoindex] })
      .filter((item) => /hreflang/i.test(item.title))
      .map((item) => item.title),
    ["Hreflang points to pages that cannot be indexed"]
  );
});

test("host variants: redirects are clean, a second live copy is reported, a correct canonical softens it", () => {
  assert.deepEqual(
    hostVariantProbes("https://site.example/pricing").map((probe) => probe.url),
    ["http://site.example/", "https://www.site.example/"]
  );
  assert.deepEqual(hostVariantProbes("http://127.0.0.1:8080/"), []);
  assert.deepEqual(hostVariantProbes("http://localhost:3000/"), []);
  const probe = (kind, finalUrl, canonical = "") => ({
    kind,
    url: kind === "http" ? "http://site.example/" : "https://www.site.example/",
    expectedOrigin: ORIGIN,
    result: { status: 200, url: finalUrl, canonical }
  });
  assert.deepEqual(hostVariantFindings([probe("http", `${ORIGIN}/`), probe("www", `${ORIGIN}/`)]), []);
  const live = hostVariantFindings([
    probe("http", "http://site.example/"),
    probe("www", "https://www.site.example/", `${ORIGIN}/`)
  ]);
  assert.deepEqual(
    live.map((item) => [item.severity, item.title]),
    [
      ["warning", "HTTP version does not redirect to HTTPS"],
      ["notice", "Both www and non-www versions load"]
    ]
  );
  assert.deepEqual(hostVariantFindings([{ ...probe("www", ""), result: { status: null } }]), []);
});

test("links to robots-blocked URLs are a notice unless the link is nofollow", () => {
  const robots = { ok: true, url: `${ORIGIN}/robots.txt`, body: "User-agent: *\nDisallow: /cart\n" };
  const blocked = siteRuleFindings({ pages: [page("/", { internalLinks: [link("/cart")] })], robots });
  assert.ok(blocked.some((item) => item.title === "Pages link to URLs that robots.txt blocks"));
  const nofollow = siteRuleFindings({ pages: [page("/", { internalLinks: [link("/cart", "nofollow")] })], robots });
  assert.equal(
    nofollow.some((item) => item.title === "Pages link to URLs that robots.txt blocks"),
    false
  );
});

test("pages.csv lists indexability and link score, and spreadsheet formulas in page text are neutralised", () => {
  const files = buildFixKitFiles({
    url: `${ORIGIN}/`,
    findings: [],
    pageSummaries: [
      {
        url: `${ORIGIN}/`,
        finalUrl: `${ORIGIN}/`,
        status: 200,
        indexable: true,
        indexabilityReasons: [],
        linkScore: 100,
        inlinks: 2,
        title: '=HYPERLINK("x")',
        h1: "Home",
        wordCount: 300
      },
      {
        url: `${ORIGIN}/dup`,
        finalUrl: `${ORIGIN}/dup`,
        status: 200,
        indexable: false,
        indexabilityReasons: [`Canonical points to ${ORIGIN}/`],
        linkScore: 40,
        inlinks: 1,
        title: "Dup",
        h1: "",
        wordCount: 10
      }
    ]
  });
  const csv = files
    .find((file) => file.path === "pages.csv")
    .content.trim()
    .split("\n");
  assert.equal(
    csv[0],
    "URL,Final URL,Status,Indexable,Why not indexable,Internal link score,Inbound internal links,Title,H1,Words,Critical,Warnings,Notices"
  );
  assert.match(csv[1], /,Yes,,100,2,"'=HYPERLINK\(""x""\)",Home,300,0,0,0$/);
  assert.match(csv[2], /,No,Canonical points to https:\/\/site\.example\/,40,1,/);
  const sitemap = files.find((file) => file.path === "sitemap.xml").content;
  assert.match(sitemap, /<loc>https:\/\/site\.example\/<\/loc>/);
  assert.doesNotMatch(sitemap, /\/dup/);
});

test("accessibility: a finding appears exactly when a check fails, and is a warning exactly when a serious one does", () => {
  const keys = [
    "unlabeledControls",
    "unnamedButtons",
    "unnamedLinks",
    "lowContrast",
    "emptyHeadings",
    "untitledFrames",
    "positiveTabindex"
  ];
  const serious = new Set(keys.slice(0, 4));
  fc.assert(
    fc.property(
      fc.array(fc.nat(3), { minLength: keys.length, maxLength: keys.length }),
      fc.boolean(),
      (counts, zoomBlocked) => {
        const report = { zoomBlocked };
        keys.forEach((key, index) => {
          report[key] = {
            count: counts[index],
            examples: counts[index] ? [key === "lowContrast" ? { text: "x", ratio: 2, needed: 4.5 } : "<a>"] : []
          };
        });
        const finding = accessibilityFinding(report, "home");
        const anyFailure = zoomBlocked || counts.some(Boolean);
        assert.equal(Boolean(finding), anyFailure);
        if (finding) {
          const isSerious = zoomBlocked || keys.some((key, index) => serious.has(key) && counts[index] > 0);
          assert.equal(finding.severity, isSerious ? "warning" : "notice");
        }
      }
    )
  );
  assert.equal(accessibilityFinding(undefined, "home"), null);
});

test("field Core Web Vitals pass at or under Google's thresholds and turn poor past the poor line", () => {
  const metric = (percentile) => ({ percentile });
  fc.assert(
    fc.property(fc.nat(8000), fc.nat(1000), fc.double({ min: 0, max: 1, noNaN: true }), (lcp, inp, cls) => {
      const verdict = fieldVitalsVerdict({
        metrics: {
          largestContentfulPaint: metric(lcp),
          interactionToNextPaint: metric(inp),
          cumulativeLayoutShift: metric(cls)
        }
      });
      assert.equal(verdict.failing.length, [lcp > 2500, inp > 200, cls > 0.1].filter(Boolean).length);
      assert.equal(verdict.poor, lcp > 4000 || inp > 500 || cls > 0.25);
    })
  );
  assert.deepEqual(fieldVitalsVerdict({}).failing, []);
});

test("internal link suggestions point weak pages at real, unlinked mentions on stronger pages", () => {
  const titles = ["Widget pricing", "Repair guide", "About the workshop", "Spare parts list", "Shipping times"];
  fc.assert(
    fc.property(
      graphArbitrary(6).chain((graph) =>
        fc.tuple(
          fc.constant(withoutSelfLoops(graph)),
          fc.array(fc.subarray(titles), { minLength: graph.size, maxLength: graph.size })
        )
      ),
      ([graph, mentions]) => {
        const pages = graph.edges.map((targets, index) =>
          page(`/p${index}`, {
            title: `${titles[index % titles.length]} | Acme`,
            h1s: [titles[index % titles.length]],
            bodyText: `Intro. ${mentions[index].join(". ")}. End.`,
            internalLinks: targets.map((target) => link(`/p${target}`))
          })
        );
        internalLinkScores(pages).forEach((score, index) => {
          pages[index].linkScore = score.score;
          pages[index].indexability = { indexable: true, reasons: [] };
        });
        const suggestions = internalLinkSuggestions(pages);
        const byUrl = new Map(pages.map((item, index) => [item.url, index]));
        const perTarget = new Map();
        for (const item of suggestions) {
          const source = byUrl.get(item.source);
          const target = byUrl.get(item.target);
          assert.notEqual(source, target);
          assert.equal(graph.edges[source].includes(target), false, "suggested a link that already exists");
          assert.ok(pages[source].linkScore > pages[target].linkScore);
          assert.ok(pages[target].linkScore < 40);
          assert.ok(pages[source].rendered.bodyText.toLowerCase().includes(item.anchor));
          perTarget.set(target, (perTarget.get(target) || 0) + 1);
        }
        for (const count of perTarget.values()) assert.ok(count <= 3);
      }
    )
  );
  const hub = page("/", {
    title: "Acme",
    bodyText: "See our widget pricing and the repair guide.",
    internalLinks: [link("/repair")]
  });
  const pricing = page("/pricing", {
    title: "Widget pricing | Acme",
    h1s: ["Widget pricing"],
    internalLinks: [link("/")]
  });
  const repair = page("/repair", { title: "Repair guide", h1s: ["Repair guide"], internalLinks: [link("/")] });
  const pages = [hub, pricing, repair];
  internalLinkScores(pages).forEach((score, index) =>
    Object.assign(pages[index], { linkScore: score.score, indexability: { indexable: true } })
  );
  assert.deepEqual(
    internalLinkSuggestions(pages).map((item) => [item.sourcePath, item.anchor, item.targetPath]),
    [["/", "widget pricing", "/pricing"]]
  );
});

const FIXTURE = {
  "/robots.txt": [200, "text/plain", "User-agent: *\nDisallow: /private/\n\nSitemap: {origin}/sitemap.xml\n"],
  "/sitemap.xml": [
    200,
    "application/xml",
    '<?xml version="1.0"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">' +
      ["/", "/noindexed", "/moved", "/missing", "/private/secret"]
        .map((path) => `<url><loc>{origin}${path}</loc></url>`)
        .join("") +
      "</urlset>"
  ],
  "/": [
    200,
    "text/html",
    `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, user-scalable=no"><title>Fixture home page for checks</title>
<meta name="description" content="Fixture home page used to prove every new site check works in a real browser.">
<link rel="canonical" href="{origin}/"><link rel="canonical" href="{origin}/home">
<link rel="alternate" hreflang="en" href="{origin}/"><link rel="alternate" hreflang="fr" href="{origin}/fr/">
<script type="application/ld+json">{"@context":"https://schema.org","@type":"Product","name":"Widget"}</script>
</head><body><h1>Fixture home</h1><p>Plenty of words about widgets for the fixture page so it is not thin at all.</p>
<form><input type="email" name="email"><button type="submit"><svg width="16" height="16"><path d="M0 0h16v16H0z"/></svg></button>
<label for="name">Name</label><input id="name"></form><p style="color:#bbbbbb">Faint grey small print</p><p style="color:#222">Readable text</p>
<a href="/fr/">Français</a> <a href="/Products_Page">Products</a> <a href="/private/secret">Secret</a>
<a href="/old">Old</a> <a href="/js">JS</a> <a href="/about" rel="nofollow">About</a></body></html>`
  ],
  "/fr/": [
    200,
    "text/html",
    `<!doctype html><html lang="fr"><head><title>Page française du fixture</title></head><body><h1>Bonjour</h1><a href="/">Home</a></body></html>`
  ],
  "/Products_Page": [
    200,
    "text/html",
    `<!doctype html><html lang="en"><head><title>Products</title></head><body><h1>Products</h1><a href="/">Home</a></body></html>`
  ],
  "/private/secret": [
    200,
    "text/html",
    `<!doctype html><html lang="en"><head><title>Secret</title></head><body><h1>Secret</h1></body></html>`
  ],
  "/about": [
    200,
    "text/html",
    `<!doctype html><html lang="en"><head><title>About</title></head><body><h1>About</h1></body></html>`
  ],
  "/old": [
    200,
    "text/html",
    `<!doctype html><html lang="en"><head><title>Old</title><meta http-equiv="refresh" content="3; url=/"></head><body><h1>Old</h1></body></html>`
  ],
  "/js": [
    200,
    "text/html",
    `<!doctype html><html lang="en"><head><title>Raw title</title><meta name="robots" content="noindex"><link rel="canonical" href="{origin}/js">
<script>document.title="Rendered title";document.querySelector('meta[name=robots]').remove();document.querySelector('link[rel=canonical]').href="{origin}/elsewhere";</script>
</head><body><h1>JS</h1></body></html>`
  ],
  "/noindexed": [
    200,
    "text/html",
    `<!doctype html><html><head><meta name="robots" content="noindex"><title>Hidden</title></head><body>x</body></html>`
  ],
  "/missing": [404, "text/html", "<!doctype html><title>Not found</title>"]
};

async function withFixtureServer(run) {
  const server = http.createServer((request, response) => {
    const origin = `http://${request.headers.host}`;
    const path = new URL(request.url, origin).pathname;
    if (path === "/moved") {
      response.writeHead(301, { location: "/" });
      response.end();
      return;
    }
    const [status, type, body] = FIXTURE[path] || [404, "text/plain", "not found"];
    response.writeHead(status, { "content-type": `${type}; charset=utf-8` });
    response.end(body.replaceAll("{origin}", origin));
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  try {
    const { auditUrl } = await import("../server/audit/engine.js");
    await run(auditUrl, `http://127.0.0.1:${server.address().port}`);
  } finally {
    server.close();
  }
}

test("a real browser audit of a faulty site reports every new check", { timeout: 120_000 }, () =>
  withFixtureServer(async (auditUrl, origin) => {
    const report = await auditUrl(`${origin}/`, { maxPages: 8, pageSpeed: false, skipCompetitors: true });
    const titles = report.findings.map((item) => item.title);
    const has = (pattern) =>
      assert.ok(
        titles.some((title) => pattern.test(title)),
        `missing ${pattern}: ${titles.join(" | ")}`
      );
    has(/^Duplicate head tags on home$/);
    has(/^Structured data missing required properties on home$/);
    has(/^Nofollow on internal links on home$/);
    has(/^Meta refresh redirect on \/old$/);
    has(/^Canonical changed by JavaScript on \/js$/);
    has(/^Noindex in raw HTML on \/js$/);
    has(/^Title changed by JavaScript on \/js$/);
    has(/^Hreflang annotations are missing return links$/);
    has(/^Pages link to URLs that robots\.txt blocks$/);
    has(/^Internal URLs are hard to read or share$/);
    has(/^Sitemap lists URLs that return errors$/);
    has(/^Sitemap lists noindex URLs$/);
    has(/^Sitemap lists URLs that redirect$/);
    has(/^Sitemap lists URLs that robots\.txt blocks$/);
    const js = report.pageSummaries.find((item) => item.url === `${origin}/js`);
    assert.equal(js.indexable, false);
    assert.match(js.indexabilityReasons.join(), /Canonical points to .*\/elsewhere/);
    const secret = report.pageSummaries.find((item) => item.url === `${origin}/private/secret`);
    assert.deepEqual(secret.indexabilityReasons, ["Blocked for Googlebot by robots.txt"]);
    const fr = report.pageSummaries.find((item) => item.url === `${origin}/fr/`);
    assert.equal(fr.indexable, true);
    assert.equal(Math.max(...report.pageSummaries.map((item) => item.linkScore)), 100);
    assert.equal(report.indexability.nonIndexable, 2);
    assert.equal(
      report.pages.some((item) => "schemaJson" in item.rendered || "schemaJson" in item.static),
      false
    );
    const plan = report.repairPlan.find((item) => item.title === "Noindex in raw HTML on /js");
    assert.equal(plan.severity, "critical");
    assert.equal(plan.workType, "code");
    const access = report.findings.find((item) => item.title === "Accessibility barriers on home");
    assert.equal(access.severity, "warning");
    assert.match(
      access.evidence,
      /1 form field without a label \(WCAG 1\.3\.1 and 4\.1\.2\), e\.g\. <input type="email"/
    );
    assert.match(access.evidence, /1 button with no accessible name/);
    assert.match(
      access.evidence,
      /1 text below the contrast minimum \(WCAG 1\.4\.3\), e\.g\. "Faint grey small print" at 1\.92:1 \(needs 4\.5:1\)/
    );
    assert.match(access.evidence, /stops pinch zoom/);
    assert.equal(titles.includes("Accessibility barriers on /about"), false);
  })
);

test("Core Web Vitals are checked on the best-linked pages too, from real-user data", { timeout: 120_000 }, () =>
  withFixtureServer(async (auditUrl, origin) => {
    const asked = [];
    const pageSpeedFetcher = async (url) => {
      asked.push(url);
      const slow = url.endsWith("/fr/");
      return {
        id: url,
        lighthouseResult: { categories: { performance: { score: 0.95 } }, audits: {} },
        loadingExperience: {
          metrics: {
            LARGEST_CONTENTFUL_PAINT_MS: { percentile: slow ? 4600 : 1800 },
            INTERACTION_TO_NEXT_PAINT: { percentile: slow ? 260 : 120 },
            CUMULATIVE_LAYOUT_SHIFT_SCORE: { percentile: 5 }
          }
        }
      };
    };
    const report = await auditUrl(`${origin}/`, {
      maxPages: 8,
      pageSpeed: true,
      pageSpeedFetcher,
      skipCompetitors: true
    });
    assert.equal(asked.length, 3, `PageSpeed was asked for ${asked.join(", ")}`);
    assert.equal(asked[0], `${origin}/`);
    const fr = report.findings.find((item) => item.title === "Core Web Vitals fail for real visitors on /fr/");
    assert.equal(fr.severity, "critical");
    assert.match(fr.evidence, /LCP 4600ms \(good is 2500ms or less\); INP 260ms \(good is 200ms or less\)/);
    assert.equal(
      report.findings.some((item) => item.title === "Core Web Vitals fail for real visitors on home"),
      false
    );
    assert.equal(report.pagePerformance.length, 2);
  })
);
