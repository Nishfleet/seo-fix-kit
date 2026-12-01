import assert from "node:assert/strict";
import { test } from "node:test";
import fc from "fast-check";
import {
  brandGroups,
  brandKey,
  brandNames,
  claimSentences,
  contentTokens,
  hasByline,
  hasVisibleDate,
  planPrices,
  queryCoverage,
  sameBrand,
  schemaNodes,
  sourceLinks,
  unsupportedSuperlatives
} from "./aeo-signals.js";
import { AEO_LIMITS, buildAiAnswerReadiness } from "./ai-answer-readiness.js";
import { lastmodStats } from "./crawl-inventory.js";
import { teaseReport } from "./report-teaser.js";
import {
  AI_CRAWLERS,
  contentSubdomains,
  firewallBlocked,
  KEY_SECTION_PATTERN,
  robotsAccess,
  sectionBlocks
} from "./robots-access.js";

const RUNS = { numRuns: 300 };
const word = fc.stringMatching(/^[a-z]{3,9}$/);
const words = (min, max) => fc.array(word, { minLength: min, maxLength: max }).map((list) => list.join(" "));
const NOW = "2026-12-01T00:00:00.000Z";

function page(path, rendered = {}, staticFacts = {}) {
  const url = `https://acme.example${path}`;
  return {
    url,
    finalUrl: url,
    status: 200,
    static: { source: "static-html", wordCount: rendered.wordCount ?? 300, ...staticFacts },
    rendered: {
      source: "rendered-dom",
      finalUrl: url,
      title: "Acme invoicing for freelancers | Acme",
      description: "Acme sends invoices.",
      h1s: ["Acme invoicing for freelancers"],
      headings: [{ level: "h1", text: "Acme invoicing for freelancers" }],
      wordCount: 300,
      bodyText: "Acme sends invoices for freelancers in 30 seconds.",
      canonical: url,
      robots: "",
      internalLinks: [{ href: "https://acme.example/", text: "Home" }],
      externalLinks: [],
      schemaTypes: [],
      schemaJson: [],
      ...rendered
    }
  };
}

function readiness(pages, extra = {}) {
  return buildAiAnswerReadiness({ url: "https://acme.example/", scannedAt: NOW, pages, ...extra });
}

const ids = (audit) => audit.findings.map((finding) => finding.id);

test("tip 1: a page whose text arrives only through JavaScript is flagged for AI crawlers", () => {
  const audit = readiness([page("/", { wordCount: 600 }, { wordCount: 12 })]);
  const finding = audit.findings.find((item) => item.id === "ai-answer-readiness-js-content");
  assert.ok(finding);
  assert.equal(finding.severity, "warning");
  assert.match(finding.evidence, /12 words in the raw HTML, 600 after rendering/);
  assert.equal(audit.summary.jsDependentPages, 1);
});

test("tip 1 regression (#407-#409): every page the 'rendered content is not thin' guard excuses gets the AI crawler finding", () => {
  fc.assert(
    fc.property(fc.integer({ min: 0, max: 49 }), fc.integer({ min: 250, max: 20_000 }), (raw, rendered) => {
      const audit = readiness([page("/", { wordCount: rendered }, { wordCount: raw })]);
      assert.ok(ids(audit).includes("ai-answer-readiness-js-content"));
    }),
    RUNS
  );
});

test("tip 1: never flags a page whose raw HTML already carries the threshold share of its text", () => {
  fc.assert(
    fc.property(fc.integer({ min: 0, max: 20_000 }), fc.integer({ min: 0, max: 20_000 }), (rendered, raw) => {
      fc.pre(raw >= rendered * AEO_LIMITS.jsStaticShare || rendered < AEO_LIMITS.jsMinRenderedWords);
      const audit = readiness([page("/", { wordCount: rendered }, { wordCount: raw })]);
      assert.ok(!ids(audit).includes("ai-answer-readiness-js-content"));
    }),
    RUNS
  );
});

test("tip 1: pages without a raw-HTML fetch (sitemap probes, imported rows) are never judged", () => {
  const audit = readiness([page("/", { wordCount: 600 }, { wordCount: 0, source: "" })]);
  assert.ok(!ids(audit).includes("ai-answer-readiness-js-content"));
});

test("tip 2: searches that land on a page but go unanswered are listed, busiest first", () => {
  const rows = [
    { query: "acme invoice late fees", pageUrl: "https://acme.example/", impressions: 900 },
    { query: "acme recurring retainer billing", pageUrl: "https://acme.example/", impressions: 400 },
    { query: "acme invoicing freelancers", pageUrl: "https://acme.example/", impressions: 2000 }
  ];
  const audit = readiness([page("/", { wordCount: 9 })], { keywordRankAudit: { rows } });
  const finding = audit.findings.find((item) => item.id === "ai-answer-readiness-query-coverage");
  assert.ok(finding);
  assert.match(finding.evidence, /"acme invoice late fees", "acme recurring retainer billing"/);
  assert.doesNotMatch(finding.evidence, /invoicing freelancers"/);
});

test("tip 2: a long page whose text sample was cut short is not judged on words past the cut", () => {
  const rows = [
    { query: "acme invoice late fees", pageUrl: "https://acme.example/", impressions: 900 },
    { query: "acme recurring retainer billing", pageUrl: "https://acme.example/", impressions: 400 }
  ];
  const audit = readiness([page("/", { wordCount: 3000 })], { keywordRankAudit: { rows } });
  assert.ok(!ids(audit).includes("ai-answer-readiness-query-coverage"));
});

test("tip 2: skipped without Search Console rows, so no paid data or LLM call is needed", () => {
  const audit = readiness([page("/")]);
  assert.equal(audit.checks.queryCoverage.status, "skipped");
});

test("query coverage is a share in [0, 1], is 1 when the page holds every word, and never drops as the page grows", () => {
  fc.assert(
    fc.property(
      words(1, 6),
      fc.array(word, { maxLength: 30 }),
      fc.array(word, { maxLength: 10 }),
      (query, page, more) => {
        const tokens = new Set(contentTokens(page.join(" ")));
        const grown = new Set([...tokens, ...contentTokens(more.join(" "))]);
        const before = queryCoverage(query, tokens);
        assert.ok(before >= 0 && before <= 1);
        assert.ok(queryCoverage(query, grown) >= before);
        assert.equal(queryCoverage(query, new Set([...tokens, ...contentTokens(query)])), 1);
      }
    ),
    RUNS
  );
});

test("content tokens are unique, at least 3 characters, and grow monotonically with the text", () => {
  fc.assert(
    fc.property(fc.string(), fc.string(), (a, b) => {
      const left = contentTokens(a);
      assert.equal(new Set(left).size, left.length);
      assert.ok(left.every((token) => token.length >= 3));
      const both = new Set(contentTokens(`${a} ${b}`));
      assert.ok(left.every((token) => both.has(token)));
    }),
    RUNS
  );
});

test("tip 3: openaeo's crawler list is covered, each bot is either answers or training", () => {
  const agents = AI_CRAWLERS.map((bot) => bot.agent);
  for (const agent of [
    "OAI-SearchBot",
    "ChatGPT-User",
    "GPTBot",
    "PerplexityBot",
    "Perplexity-User",
    "ClaudeBot",
    "Claude-User",
    "Claude-SearchBot",
    "Google-Extended",
    "DuckAssistBot",
    "MistralAI-User",
    "Meta-ExternalAgent",
    "Amazonbot",
    "Applebot-Extended"
  ]) {
    assert.ok(agents.includes(agent), agent);
  }
  assert.ok(AI_CRAWLERS.every((bot) => ["answers", "training"].includes(bot.purpose)));
  assert.equal(new Set(agents).size, agents.length);
});

test("tip 3: a robots rule on /blog/ is caught even when the homepage is open", () => {
  const robots = {
    ok: true,
    url: "https://acme.example/robots.txt",
    body: "User-agent: OAI-SearchBot\nDisallow: /blog/\n\nUser-agent: *\nAllow: /\n"
  };
  const sections = sectionBlocks(robots, [
    "https://acme.example/",
    "https://acme.example/blog/a",
    "https://acme.example/blog/b",
    "https://acme.example/pricing"
  ]);
  assert.deepEqual(
    sections.map((row) => [row.path, row.blocked.map((bot) => bot.agent)]),
    [["/blog/a", ["OAI-SearchBot"]]]
  );
  assert.equal(robotsAccess(robots, "https://acme.example/").blockedAnswerBots.length, 0);

  const access = { ...robotsAccess(robots, "https://acme.example/"), sections };
  const audit = readiness([page("/")], { crawlerAccess: access });
  const finding = audit.findings.find((item) => item.id === "ai-answer-readiness-section-blocks");
  assert.ok(finding);
  assert.match(finding.snippet, /User-agent: OAI-SearchBot\nAllow: \/blog\//);
});

test("section probes: open robots.txt never blocks, one row per section, never more than the limit", () => {
  const url = fc
    .tuple(fc.constantFrom("blog", "docs", "pricing", "compare", "about", "team", "x"), word)
    .map(([section, slug]) => `https://acme.example/${section}/${slug}`);
  fc.assert(
    fc.property(fc.array(url, { maxLength: 40 }), fc.integer({ min: 1, max: 8 }), (urls, limit) => {
      const open = { ok: true, url: "https://acme.example/robots.txt", body: "User-agent: *\nAllow: /\n" };
      assert.deepEqual(sectionBlocks(open, urls, limit), []);
      const closed = { ok: true, url: "https://acme.example/robots.txt", body: "User-agent: *\nDisallow: /\n" };
      const rows = sectionBlocks(closed, urls, limit);
      assert.ok(rows.length <= limit);
      const sections = rows.map((row) => row.path.split("/")[1]);
      assert.equal(new Set(sections).size, sections.length);
      assert.ok(rows.every((row) => KEY_SECTION_PATTERN.test(row.path)));
    }),
    RUNS
  );
});

test("tip 3: docs and blog subdomains are found, other hosts are not", () => {
  assert.deepEqual(
    contentSubdomains("https://www.acme.example/", [
      "https://docs.acme.example/start",
      "https://blog.acme.example/",
      "https://shop.acme.example/",
      "https://docs.other.example/",
      "https://evilacme.example/"
    ]),
    ["https://docs.acme.example", "https://blog.acme.example"]
  );
});

test("tip 3: CDN blocks only count when a normal browser got in", () => {
  assert.equal(firewallBlocked({ status: 200 }, { status: 403 }), true);
  assert.equal(firewallBlocked({ status: 200 }, { status: 200, headers: { "cf-mitigated": "challenge" } }), true);
  assert.equal(firewallBlocked({ status: 200 }, { status: 200, body: "<title>Just a moment...</title>" }), true);
  fc.assert(
    fc.property(fc.integer({ min: 100, max: 599 }), fc.integer({ min: 100, max: 599 }), (baseline, probe) => {
      if (baseline >= 400) assert.equal(firewallBlocked({ status: baseline }, { status: probe }), false);
      if (probe >= 200 && probe < 400)
        assert.equal(firewallBlocked({ status: baseline }, { status: probe, body: "" }), false);
    }),
    RUNS
  );
  const audit = readiness([page("/")], {
    crawlerAccess: {
      ...robotsAccess({ ok: true, url: "https://acme.example/robots.txt", body: "" }, "https://acme.example/"),
      firewall: [{ agent: "PerplexityBot", status: 403, url: "https://acme.example/" }],
      firewallBaselineStatus: 200
    }
  });
  const finding = audit.findings.find((item) => item.id === "ai-answer-readiness-firewall");
  assert.ok(finding);
  assert.equal(finding.confidence, "needs-review");
  assert.match(finding.fix, /verify real bots by IP/);
});

test("tip 4: an old brand name in titles across the site is flagged", () => {
  const audit = readiness([
    page("/", { title: "Acme invoicing" }),
    page("/features", { title: "Features | Acme" }),
    page("/blog/a", { title: "Late fees explained | Billfold" }),
    page("/blog/b", { title: "Retainers explained | Billfold" })
  ]);
  const finding = audit.findings.find((item) => item.id === "ai-answer-readiness-entity");
  assert.ok(finding);
  assert.match(finding.evidence, /"Billfold" \(page titles, 2 pages\)/);
});

test("tip 4: legal-suffix and casing variants of one name are one brand, section words are ignored", () => {
  const audit = readiness([
    page("/", { title: "Acme" }),
    page("/a", { title: "A | Acme Inc." }),
    page("/b", { title: "B | ACME" }),
    page("/c", { title: "C | Blog" }),
    page("/d", { title: "D | Blog" })
  ]);
  assert.ok(!ids(audit).includes("ai-answer-readiness-entity"));
  assert.deepEqual(brandNames({ title: "Post | Blog" }), { schema: [], suffix: "" });
});

test("brand grouping: sameBrand is symmetric and any spelling of one name lands in one group", () => {
  const suffix = fc.constantFrom("", " Inc", " LLC", ", Ltd.", ".com", " Corp");
  fc.assert(
    fc.property(
      fc.stringMatching(/^[A-Z][a-z]{3,10}$/),
      fc.array(suffix, { minLength: 2, maxLength: 8 }),
      (name, suffixes) => {
        const pages = suffixes.map((tail, index) => ({ url: `/p${index}`, names: [`${name}${tail}`] }));
        const groups = brandGroups(pages, 1);
        assert.equal(groups.length, 1);
        assert.equal(groups[0].pages.length, pages.length);
        assert.ok(sameBrand(brandKey(name), brandKey(`${name} Inc`)));
      }
    ),
    RUNS
  );
  fc.assert(
    fc.property(word, word, (a, b) => assert.equal(sameBrand(a, b), sameBrand(b, a))),
    RUNS
  );
});

test("tip 4: two different Organization names in schema are flagged", () => {
  const org = (name) => [JSON.stringify({ "@context": "https://schema.org", "@type": "Organization", name })];
  const audit = readiness([
    page("/", { schemaJson: org("Acme") }),
    page("/about", { schemaJson: org("Billfold Labs") })
  ]);
  assert.ok(ids(audit).includes("ai-answer-readiness-entity"));
});

test("tip 5: superlatives without a number are flagged, the GlowLab-style factual version is not", () => {
  const fluff =
    "We are the leading invoicing platform for modern teams. Our award-winning support is second to none. Trusted by thousands of happy customers everywhere.";
  const facts =
    "GlowLab 15% Vitamin C Serum is fragrance-free and formulated for sensitive skin. In an independent 8-week trial with 120 people, 84% saw fewer dark spots.";
  assert.equal(
    readiness([page("/", { bodyText: fluff })]).findings.some((f) => f.id === "ai-answer-readiness-fact-density"),
    true
  );
  assert.equal(
    readiness([page("/", { bodyText: facts })]).findings.some((f) => f.id === "ai-answer-readiness-fact-density"),
    false
  );
  assert.deepEqual(unsupportedSuperlatives("Follow these best practices for every invoice you send."), []);
});

test("an unsupported claim never contains a digit, and adding a number to each sentence clears them all", () => {
  const sentence = fc
    .tuple(fc.constantFrom("leading", "best", "award-winning", "world-class", "plain"), words(3, 8))
    .map(([claim, rest]) => `Our ${claim} ${rest}.`.replace(/^./, (c) => c.toUpperCase()));
  fc.assert(
    fc.property(fc.array(sentence, { maxLength: 12 }), (list) => {
      const text = list.join(" ");
      assert.ok(unsupportedSuperlatives(text).every((item) => !/\d/.test(item)));
      const withNumbers = list.map((item) => item.replace(/\.$/, " in 12 days.")).join(" ");
      assert.deepEqual(unsupportedSuperlatives(withNumbers), []);
    }),
    RUNS
  );
});

test("tip 7: a first paragraph that never names the subject is flagged; one that does is not", () => {
  const vague = "We believe every team deserves tools that just work, and we have spent years making that real.";
  const direct =
    "Acme invoicing sends branded invoices to freelancers' clients and chases late payments automatically.";
  const flagged = readiness([page("/", { leadText: vague })]);
  assert.ok(ids(flagged).includes("ai-answer-readiness-answer-first"));
  assert.ok(!ids(readiness([page("/", { leadText: direct })])).includes("ai-answer-readiness-answer-first"));
});

const article = (rendered = {}) =>
  page("/blog/late-fees", {
    title: "How to charge late fees | Acme",
    h1s: ["How to charge late fees"],
    wordCount: 900,
    bodyText:
      "How to charge late fees on an invoice. According to a 2025 survey, 61% of freelancers were paid late. Research shows a 2% fee cuts late payments.",
    ...rendered
  });

test("tip 8: articles without author, date or sources are flagged, each as its own fix", () => {
  const audit = readiness([article()]);
  for (const id of ["ai-answer-readiness-author", "ai-answer-readiness-dates", "ai-answer-readiness-sources"]) {
    assert.ok(ids(audit).includes(id), id);
  }
});

test("tip 8: a byline, schema dates and a source link clear the trust findings", () => {
  const schema = JSON.stringify({
    "@context": "https://schema.org",
    "@type": "BlogPosting",
    author: { "@type": "Person", name: "Dana Reyes" },
    datePublished: "2026-03-02",
    dateModified: "2026-10-01"
  });
  const audit = readiness([
    article({ schemaJson: [schema], externalLinks: [{ href: "https://www.bls.gov/data/late-payments" }] })
  ]);
  for (const id of [
    "ai-answer-readiness-author",
    "ai-answer-readiness-dates",
    "ai-answer-readiness-sources",
    "ai-answer-readiness-stale"
  ]) {
    assert.ok(!ids(audit).includes(id), id);
  }
});

test("tip 8: an article last dated over two years before the audit is stale", () => {
  const schema = JSON.stringify({ "@type": "Article", author: "Dana", dateModified: "2023-01-10" });
  const finding = readiness([article({ schemaJson: [schema] })]).findings.find(
    (f) => f.id === "ai-answer-readiness-stale"
  );
  assert.ok(finding);
  assert.match(finding.evidence, /2023-01-10/);
});

test("trust signal parsers: bylines, visible dates, claims and social links", () => {
  assert.equal(hasByline("By Dana Reyes, senior accountant"), true);
  assert.equal(hasByline("by default the invoice is sent"), false);
  assert.equal(hasVisibleDate("Updated March 3, 2026"), true);
  assert.equal(hasVisibleDate("Published 2026-03-03"), true);
  assert.equal(hasVisibleDate("Call us on 2026 3030"), false);
  assert.equal(claimSentences("Our team likes tea and biscuits.").length, 0);
  assert.equal(sourceLinks([{ href: "https://twitter.com/acme" }, { href: "https://www.irs.gov/x" }]).length, 1);
});

test("tip 8: a different plan price outside the pricing page is flagged; matching prices are not", () => {
  const pricing = page("/pricing", { bodyText: "Starter $29/mo. Team $99/mo. Billed monthly." });
  const old = page("/features", { bodyText: "Plans start at $19/mo for one user." });
  const same = page("/features", { bodyText: "Plans start at $29 per month." });
  const flagged = readiness([pricing, old]).findings.find((f) => f.id === "ai-answer-readiness-price-conflict");
  assert.ok(flagged);
  assert.match(flagged.evidence, /\$19\/mo/);
  assert.ok(!ids(readiness([pricing, same])).includes("ai-answer-readiness-price-conflict"));
});

test("plan prices are normalized and independent of where they appear in the text", () => {
  const price = fc
    .tuple(
      fc.constantFrom("$", "€", "£"),
      fc.integer({ min: 1, max: 9999 }),
      fc.constantFrom("/mo", " per month", "/year", " per user")
    )
    .map(([currency, amount, unit]) => `${currency}${amount}${unit}`);
  fc.assert(
    fc.property(fc.array(price, { maxLength: 8 }), (list) => {
      const found = planPrices(list.join(". "));
      assert.ok(found.every((item) => /^[$€£]\d+(\.\d+)?\/(mo|yr|user)$/.test(item)));
      assert.deepEqual(new Set(planPrices([...list].reverse().join(" and "))), new Set(found));
    }),
    RUNS
  );
});

test("openaeo: a pricing page with prices but no Offer schema gets a JSON-LD snippet", () => {
  const audit = readiness([page("/pricing", { bodyText: "Starter $29/mo. Team $99/mo." })]);
  const finding = audit.findings.find((f) => f.id === "ai-answer-readiness-offer-schema");
  assert.ok(finding);
  assert.match(finding.snippet, /"@type": "Offer"/);
});

test("openaeo: sitemap dates that are missing or all the same are flagged", () => {
  const inventory = (urls) => ({
    status: "ready",
    summary: { urlsDiscovered: urls.length, sitemapsFetched: 1, ...lastmodStats(urls) }
  });
  const same = Array.from({ length: 20 }, (_, i) => ({ url: `/p${i}`, lastmod: "2026-12-01" }));
  const real = Array.from({ length: 20 }, (_, i) => ({
    url: `/p${i}`,
    lastmod: `2026-${String((i % 12) + 1).padStart(2, "0")}-0${(i % 9) + 1}`
  }));
  const none = Array.from({ length: 20 }, (_, i) => ({ url: `/p${i}`, lastmod: "" }));
  assert.ok(
    ids(readiness([page("/")], { crawlInventory: inventory(same) })).includes("ai-answer-readiness-sitemap-dates")
  );
  assert.ok(
    ids(readiness([page("/")], { crawlInventory: inventory(none) })).includes("ai-answer-readiness-sitemap-dates")
  );
  assert.ok(
    !ids(readiness([page("/")], { crawlInventory: inventory(real) })).includes("ai-answer-readiness-sitemap-dates")
  );
});

test("lastmod stats stay within bounds for any sitemap", () => {
  const lastmod = fc.oneof(
    fc.constant(""),
    fc.string(),
    fc
      .date({ min: new Date("2000-01-01"), max: new Date("2030-12-31"), noInvalidDate: true })
      .map((d) => d.toISOString())
  );
  fc.assert(
    fc.property(fc.array(fc.record({ url: fc.webUrl(), lastmod }), { maxLength: 60 }), (urls) => {
      const stats = lastmodStats(urls);
      assert.ok(stats.urlsWithLastmod <= urls.length);
      assert.ok(stats.topLastmodShare >= 0 && stats.topLastmodShare <= 100);
      assert.ok(stats.topLastmodDate <= stats.newestLastmod);
      assert.equal(stats.urlsWithLastmod === 0, stats.newestLastmod === "");
    }),
    RUNS
  );
});

const anyPage = fc
  .record({
    path: fc.constantFrom("/", "/pricing", "/features", "/blog/a", "/blog/b", "/docs/x", "/about"),
    raw: fc.integer({ min: 0, max: 3000 }),
    rendered: fc.integer({ min: 0, max: 3000 }),
    body: fc.array(
      fc.constantFrom(
        "We are the leading platform.",
        "Plans start at $19/mo.",
        "Starter $29/mo.",
        "According to a survey, 40% agree.",
        "By Dana Reyes.",
        "Updated March 3, 2026.",
        "Acme sends invoices in 30 seconds."
      ),
      { maxLength: 8 }
    ),
    title: fc.constantFrom("Acme", "Page | Acme", "Page | Billfold", "Page | Blog"),
    lead: fc.constantFrom(
      "",
      "We believe in great things for every team out there today.",
      "Acme sends invoices in 30 seconds."
    )
  })
  .map((p) =>
    page(
      p.path,
      { wordCount: p.rendered, bodyText: p.body.join(" "), title: p.title, leadText: p.lead },
      { wordCount: p.raw }
    )
  );

test("for any site: score in [0, 100], unique finding ids, and every repair carries proof, fix and acceptance", () => {
  fc.assert(
    fc.property(fc.uniqueArray(anyPage, { selector: (p) => p.url, maxLength: 7 }), (pages) => {
      fc.pre(pages.length > 0);
      const audit = readiness(pages);
      const score = audit.summary.readinessScore;
      assert.ok(Number.isInteger(score) && score >= 0 && score <= 100);
      assert.equal(new Set(ids(audit)).size, audit.findings.length);
      for (const item of audit.repairOpportunities) {
        assert.ok(item.title && item.proof && item.fix && item.acceptance, item.issueId);
        assert.ok(["critical", "warning", "notice"].includes(item.severity), item.issueId);
      }
      assert.deepEqual(
        audit.repairOpportunities.map((item) => item.priority),
        audit.repairOpportunities.map((_, index) => index + 1)
      );
    }),
    { numRuns: 200 }
  );
});

test("noindex and error pages never produce AEO findings", () => {
  fc.assert(
    fc.property(anyPage, fc.constantFrom("noindex", "404"), (base, kind) => {
      const hidden =
        kind === "noindex"
          ? { ...base, rendered: { ...base.rendered, robots: "noindex" } }
          : { ...base, status: 404, rendered: { ...base.rendered, status: 404 } };
      const pageLevel = [
        "ai-answer-readiness-js-content",
        "ai-answer-readiness-fact-density",
        "ai-answer-readiness-answer-first",
        "ai-answer-readiness-author",
        "ai-answer-readiness-dates",
        "ai-answer-readiness-sources",
        "ai-answer-readiness-offer-schema",
        "ai-answer-readiness-entity"
      ];
      const found = ids(readiness([hidden]));
      assert.ok(pageLevel.every((id) => !found.includes(id)));
    }),
    RUNS
  );
});

test("paid teaser: AEO fixes, snippets and evidence never reach an unpaid visitor", () => {
  const audit = readiness([
    article(),
    page("/pricing", { bodyText: "Starter $29/mo." }),
    page("/", { wordCount: 600 }, { wordCount: 10 })
  ]);
  assert.ok(audit.findings.length >= 4);
  const teaser = teaseReport({ findings: audit.findings, repairPlan: audit.repairOpportunities });
  const text = JSON.stringify(teaser);
  for (const finding of audit.findings) {
    assert.ok(!text.includes(finding.fix), finding.id);
    if (finding.snippet) assert.ok(!text.includes(finding.snippet), finding.id);
    assert.ok(!text.includes(finding.evidence), finding.id);
  }
  assert.ok(teaser.locked.areas.some((area) => area.area === "AI answers"));
});

test("schema nodes flatten @graph and nested items and ignore invalid JSON", () => {
  const nodes = schemaNodes([
    "{ not json",
    JSON.stringify({
      "@graph": [
        { "@type": "Organization", name: "Acme" },
        { "@type": ["WebSite"], name: "Acme" }
      ]
    })
  ]);
  assert.deepEqual(
    nodes.map((item) => item.types[0]),
    ["organization", "website"]
  );
});
