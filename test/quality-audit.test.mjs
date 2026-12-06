import assert from "node:assert/strict";
import test from "node:test";
import { extractStaticFacts } from "../shared/audit-engine.js";
import { issueCategory } from "../shared/issue-list.js";
import { schemaNodes } from "../shared/aeo-signals.js";
import { readImageMetadata } from "../shared/vertical-rules.js";
import {
  authorImageTargets,
  buildQualityAudit,
  qualitySchemaFacts,
  qualityTextFacts,
  searchQualityPages
} from "../shared/quality-audit.js";
import { teaserArea } from "../shared/report-teaser.js";
import { yearAgoRange } from "../worker/lib/google.js";

const ORIGIN = "https://acme.example";
const letters = (value) =>
  String(value)
    .replace(/[^a-z]/gi, "")
    .toLowerCase() +
  String(value)
    .replace(/\d/g, (d) => "abcdefghij"[d])
    .replace(/[^a-z]/gi, "");
const lorem = (seed, words = 400) =>
  Array.from(
    { length: words / 8 },
    (_, index) => `Detail ${letters(seed)} part ${letters(index)} explains widget care ${letters(`${seed}${index}`)}.`
  ).join(" ");

function page(
  path,
  { title = `Page ${path}`, text = lorem(path), words, noindex = false, article = false, ...rest } = {}
) {
  const url = `${ORIGIN}${path}`;
  return {
    url,
    finalUrl: url,
    isHtml: true,
    static: {
      title,
      h1s: [rest.h1 || title],
      headings: rest.headings || [{ level: "h1", text: title }],
      bodyText: text,
      wordCount: words ?? text.split(/\s+/).length,
      links: [],
      internalLinks: (rest.links || []).map((href) => ({ href: `${ORIGIN}${href}`, text: "" })),
      externalLinks: rest.external || [],
      images: rest.images || [],
      robots: rest.robots || (noindex ? "noindex" : ""),
      qualityFacts: { sentences: qualityTextFacts(text), ogImageWidth: rest.ogImageWidth || 0 }
    },
    indexability: noindex
      ? { indexable: false, reasons: [{ code: "noindex", label: "noindex" }] }
      : { indexable: true, reasons: [] },
    schemaArticle: { isArticle: article, author: Boolean(rest.author), newestDate: rest.dated ? Date.now() : null },
    qualitySchema: rest.qualitySchema || { authors: [], orgName: "" }
  };
}

const titles = (audit) => audit.findings.map((finding) => finding.title);

test("template pages that only swap a place name are flagged; distinct pages are not", () => {
  const template = (city) =>
    `Need a plumber in ${city}? Our team in ${city} fixes leaks fast. We serve every street in ${city} with care. Call our ${city} office today for a free quote. Licensed and insured plumbers working across ${city}. Same-day visits for burst pipes, blocked drains and boilers in ${city}. Ask about our ${city} maintenance plan and seasonal checks.`;
  const pages = [
    page("/", { text: lorem("home") }),
    ...["Austin", "Dallas", "Houston", "Denver", "Boston"].map((city) =>
      page(`/plumber-${city.toLowerCase()}`, { title: `Plumber in ${city}`, text: template(city) })
    ),
    page("/guide", { text: lorem("guide") })
  ];
  const audit = buildQualityAudit({ pages });
  assert.ok(titles(audit).includes("Template pages with little unique text"));
  assert.equal(audit.templatePages.length, 5);
  assert.ok(!audit.templatePages.some((item) => item.url.endsWith("/guide")));
});

test("a best-of list ranking the site's own brand first is self-promotional; an honest one is not", () => {
  const list = (first) =>
    page(`/best-crm-${first}`, {
      title: "Best CRM software in 2026",
      headings: [
        { level: "h1", text: "Best CRM software in 2026" },
        { level: "h2", text: `1. ${first}` },
        { level: "h2", text: "2. Pipedrive" },
        { level: "h2", text: "3. Salesforce" }
      ]
    });
  const audit = buildQualityAudit({ pages: [page("/"), list("Acme CRM"), list("HubSpot")], origin: ORIGIN });
  assert.deepEqual(
    audit.selfPromotingLists.map((item) => item.url),
    [`${ORIGIN}/best-crm-Acme CRM`]
  );
  assert.ok(titles(audit).includes("Best-of lists rank your own product first"));
});

test("an off-topic coupon section is flagged as third-party content", () => {
  const pages = [
    page("/", { title: "Acme garden tools" }),
    page("/tools/rake", { title: "Garden rake" }),
    page("/tools/spade", { title: "Garden spade" }),
    page("/coupons/nike", { title: "Nike promo codes" }),
    page("/coupons/adidas", { title: "Adidas discount codes" })
  ];
  const audit = buildQualityAudit({ pages });
  assert.deepEqual(
    audit.thirdPartySections.map((item) => item.section),
    ["/coupons/"]
  );
  assert.equal(audit.findings.find((f) => f.title.startsWith("A section looks like"))?.severity, "critical");
});

test("missing trust pages and unlinked authors are findings; Person sameAs clears it", () => {
  const nodes = schemaNodes([
    JSON.stringify({
      "@type": "BlogPosting",
      author: { "@type": "Person", name: "Ana", sameAs: ["https://linkedin.com/in/ana"] }
    })
  ]);
  const linked = qualitySchemaFacts(nodes);
  assert.equal(linked.authors[0].sameAs, 1);
  const unlinked = qualitySchemaFacts(schemaNodes([JSON.stringify({ "@type": "Article", author: "Staff" })]));
  const articles = [1, 2, 3].map((n) =>
    page(`/blog/post-${n}`, { article: true, author: true, qualitySchema: unlinked })
  );
  const bad = buildQualityAudit({ pages: [page("/"), ...articles] });
  assert.ok(titles(bad).includes("Trust pages are missing"));
  assert.ok(titles(bad).includes("Articles don't show a verifiable author"));
  const good = buildQualityAudit({
    pages: [
      page("/", { links: ["/about", "/contact", "/editorial-policy", "/authors/ana"] }),
      ...[1, 2, 3].map((n) => page(`/blog/post-${n}`, { article: true, author: true, qualitySchema: linked }))
    ]
  });
  assert.ok(!titles(good).includes("Trust pages are missing"));
  assert.ok(!titles(good).includes("Articles don't show a verifiable author"));
});

test("stock images and clickbait titles are detected", () => {
  const stock = [
    "https://images.unsplash.com/photo-1",
    `${ORIGIN}/img/shutterstock_123456.jpg`,
    `${ORIGIN}/img/AdobeStock_99.jpeg`,
    `${ORIGIN}/img/our-team.jpg`
  ].map((src) => ({ src }));
  const audit = buildQualityAudit({
    pages: [
      page("/"),
      page("/blog/a", { images: stock }),
      page("/blog/b", { title: "You won't believe this SHOCKING TRICK" })
    ]
  });
  assert.equal(audit.images.stock, 3);
  assert.ok(titles(audit).includes("Most content images are stock photos"));
  assert.deepEqual(
    audit.clickbait.map((item) => item.url),
    [`${ORIGIN}/blog/b`]
  );
});

test("Discover readiness needs max-image-preview:large and a 1200px image on articles", () => {
  const ready = page("/blog/ready", { article: true, robots: "max-image-preview:large", ogImageWidth: 1600 });
  const notReady = page("/blog/small", { article: true });
  const audit = buildQualityAudit({ pages: [page("/"), ready, notReady] });
  assert.equal(audit.discover.pages, 2);
  assert.equal(audit.discover.ready, 1);
  const finding = audit.findings.find((f) => f.title === "Articles aren't ready for Google Discover");
  assert.deepEqual(finding.affectedPages, [{ url: `${ORIGIN}/blog/small` }]);
});

test("Search Console items degrade cleanly when not connected", () => {
  const audit = buildQualityAudit({ pages: [page("/"), page("/a"), page("/b")] });
  assert.equal(audit.status, "ready");
  assert.equal(audit.hasSearchData, false);
  assert.equal(audit.qualityRatio, null);
  assert.equal(audit.clicksAtRisk, null);
  assert.deepEqual(audit.decay, []);
  assert.deepEqual(audit.noindexedShown, []);
  assert.equal(buildQualityAudit({ pages: [] }).status, "empty");
});

const gscRow = (path, clicks, impressions, position) => ({
  keys: [`${ORIGIN}${path}`],
  clicks,
  impressions,
  position
});

test("quality ratio, prune plan with clicks at risk, decay reasons and noindexed-in-Google use Search Console", () => {
  const words = [
    "apple",
    "banana",
    "cherry",
    "damson",
    "elder",
    "fennel",
    "grape",
    "hazel",
    "iris",
    "juniper",
    "kale",
    "lemon"
  ];
  const paths = words.map((_, n) => `/p${n}`);
  const pages = [
    page("/"),
    ...paths.map((path, n) => page(path, { title: `${words[n]} growing notes` })),
    page("/blue-widget-guide", { title: "Blue widget guide" }),
    page("/blue-widget-guide-2", { title: "Blue widget guide", words: 120, text: lorem("dup", 120) }),
    page("/thin", { title: "Thin page", words: 40, text: "Short text here only. Nothing else at all." }),
    page("/hidden", { noindex: true })
  ];
  const current = [
    gscRow("/", 500, 9000, 2),
    gscRow("/blue-widget-guide", 80, 2000, 3),
    gscRow("/blue-widget-guide-2", 1, 50, 30),
    gscRow("/p0", 5, 100, 4),
    gscRow("/p1", 10, 1000, 9),
    gscRow("/p2", 2, 30, 2),
    gscRow("/p3", 30, 3000, 4),
    gscRow("/p4", 0, 400, 12),
    gscRow("/hidden", 0, 25, 20)
  ];
  const previous = [gscRow("/p1", 60, 1000, 3), gscRow("/p2", 50, 1000, 2), gscRow("/p0", 4, 90, 4)];
  const yearAgo = [gscRow("/p3", 100, 3200, 4)];
  const search = searchQualityPages({ current, previous, yearAgo, long: current, host: "acme.example" });
  assert.equal(search.complete, true);
  const audit = buildQualityAudit({ pages, search });
  assert.equal(audit.qualityRatio.indexable, 16);
  assert.equal(audit.qualityRatio.earning, 7);
  assert.ok(titles(audit).includes("Most indexable pages earn no search clicks"));
  const merge = audit.prunePlan.find((item) => item.action === "merge");
  assert.equal(merge.url, `${ORIGIN}/blue-widget-guide-2`);
  assert.equal(merge.into, `${ORIGIN}/blue-widget-guide`);
  assert.equal(audit.prunePlan.find((item) => item.url.endsWith("/p4")).action, "improve");
  assert.equal(audit.prunePlan.find((item) => item.url.endsWith("/thin")).action, "noindex");
  assert.equal(audit.clicksAtRisk, 1);
  const reasons = Object.fromEntries(audit.decay.map((item) => [item.url.replace(ORIGIN, ""), item.reason]));
  assert.deepEqual(reasons, { "/p1": "rank-slip", "/p2": "lost", "/p3": "ctr-drop" });
  assert.equal(audit.decay.find((item) => item.url.endsWith("/p3")).peakWindow, "year-ago");
  assert.deepEqual(
    audit.noindexedShown.map((item) => item.url),
    [`${ORIGIN}/hidden`]
  );
  assert.ok(titles(audit).includes("Noindexed pages still show in Google"));
});

test("property: every finding has evidence and a repair, and sits in the Content quality area", () => {
  for (let seed = 0; seed < 40; seed += 1) {
    const pages = Array.from({ length: 3 + (seed % 9) }, (_, n) =>
      page(n === 0 ? "/" : `/blog/x${seed}-${n}`, {
        article: n % 2 === 1,
        title: n % 5 === 4 ? "SHOCKING NEWS TODAY!!" : `Post ${seed} ${n}`,
        words: (seed * 37 + n * 101) % 900,
        images: n % 3 ? [{ src: "https://images.pexels.com/x.jpg" }] : []
      })
    );
    const audit = buildQualityAudit({ pages });
    const score = audit.helpfulness.score;
    assert.ok(score === null || (score >= 0 && score <= 100));
    for (const finding of audit.findings) {
      assert.ok(finding.evidence && finding.fix && finding.why && finding.acceptance, finding.title);
      assert.ok(["critical", "warning", "notice"].includes(finding.severity));
      assert.equal(issueCategory(finding), "quality", finding.title);
      assert.equal(teaserArea(finding.title), "Content quality", finding.title);
    }
  }
});

test("static facts gain main-content sentence hashes and og:image:width without changing other fields", () => {
  const html = `<!doctype html><html><head><title>T</title><meta property="og:image:width" content="1200"></head><body><nav>Home About Contact us today now</nav><main><p>First real sentence is here.</p><p>Second real sentence is here too.</p></main></body></html>`;
  const facts = extractStaticFacts(html, `${ORIGIN}/`);
  assert.equal(facts.qualityFacts.ogImageWidth, 1200);
  assert.equal(facts.qualityFacts.sentences.length, 2);
  assert.equal(facts.title, "T");
});

test("the year-ago window is the same 28 days shifted back 52 weeks", () => {
  assert.deepEqual(yearAgoRange({ startDate: "2026-11-05", endDate: "2026-12-02" }), {
    startDate: "2025-11-06",
    endDate: "2025-12-03"
  });
});

test("made-up authors: AI or stock headshots and names that lead nowhere are flagged for review", () => {
  const facts = (author) => qualitySchemaFacts(schemaNodes([JSON.stringify({ "@type": "BlogPosting", author })]));
  const ghost = facts({ "@type": "Person", name: "Jane Placeholder" });
  const aiFace = facts({
    "@type": "Person",
    name: "Mark Synth",
    image: "https://acme.example/img/mark.jpg",
    url: "/authors/mark-synth"
  });
  const stockFace = facts({
    "@type": "Person",
    name: "Lisa Stock",
    image: { "@type": "ImageObject", url: "https://media.istockphoto.com/id/1/photo/smiling-woman.jpg" },
    sameAs: ["https://linkedin.com/in/lisa"]
  });
  const real = facts({
    "@type": "Person",
    name: "Ana Real",
    image: "https://acme.example/img/ana.jpg",
    sameAs: ["https://x.com/ana"]
  });
  const pages = [
    page("/"),
    page("/blog/ghost", { article: true, author: true, qualitySchema: ghost }),
    page("/blog/ai", { article: true, author: true, qualitySchema: aiFace }),
    page("/blog/stock", { article: true, author: true, qualitySchema: stockFace }),
    page("/blog/real", { article: true, author: true, qualitySchema: real })
  ];
  assert.deepEqual(
    authorImageTargets(pages).map((target) => [target.author, target.kind]),
    [
      ["Mark Synth", "author"],
      ["Lisa Stock", "author"],
      ["Ana Real", "author"]
    ]
  );
  const xmp = (source) =>
    new TextEncoder().encode(
      `<x:xmpmeta><Iptc4xmpExt:DigitalSourceType>http://cv.iptc.org/newscodes/digitalsourcetype/${source}</Iptc4xmpExt:DigitalSourceType></x:xmpmeta>`
    );
  const imageProbes = [
    {
      url: "https://acme.example/img/mark.jpg",
      kind: "author",
      ok: true,
      meta: readImageMetadata(xmp("trainedAlgorithmicMedia"))
    },
    {
      url: "https://acme.example/img/ana.jpg",
      kind: "author",
      ok: true,
      meta: readImageMetadata(xmp("digitalCapture"))
    }
  ];
  const audit = buildQualityAudit({ pages, imageProbes });
  const flagged = audit.findings.find((item) => item.title === "Author profiles may not be real people");
  assert.equal(flagged.severity, "notice");
  assert.equal(flagged.confidence, "needs-review");
  assert.match(
    flagged.evidence,
    /Mark Synth's photo is marked as AI-made \(IPTC digitalSourceType trainedAlgorithmicMedia\)/
  );
  assert.match(flagged.evidence, /Lisa Stock's photo is from a stock library/);
  assert.match(flagged.evidence, /Jane Placeholder has no profile page, no sameAs links and appears on no other page/);
  assert.doesNotMatch(flagged.evidence, /Ana Real/);
  assert.equal(
    readImageMetadata(new TextEncoder().encode("<x:xmpmeta>photoshop:Credit Getty Images</x:xmpmeta>")).stock,
    "Getty Images"
  );

  const named = buildQualityAudit({
    pages: [
      page("/", { links: ["/authors/jane-placeholder"] }),
      page("/blog/ghost", { article: true, author: true, qualitySchema: ghost })
    ]
  });
  assert.ok(!titles(named).includes("Author profiles may not be real people"), "an author page clears the name");
});
