import assert from "node:assert/strict";
import test from "node:test";
import fc from "fast-check";
import { buildKeywordRankAudit } from "./keyword-rank-audit.js";
import { pageKey } from "./search-data.js";
import {
  CTR_FLOORS,
  LIST_LIMIT,
  SEARCH_CONSOLE_ROW_LIMIT,
  brandToken,
  breakoutQueries,
  buildSearchOpportunities,
  cannibalization,
  classifyInspection,
  ctrFloor,
  ctrLeaks,
  inPropertyScope,
  inspectionCandidates,
  isBrandQuery,
  queryPageRows,
  searchOpportunityBriefLines,
  searchOpportunityRepairs,
  sitemapProblems,
  strikingDistancePages,
  unseenCrawledPages,
  vanishedPages,
  wordCount
} from "./search-opportunities.js";

const HOST = "example.com";
const RUNS = { numRuns: 300 };

const word = fc.constantFrom("seo", "audit", "tool", "how", "to", "fix", "best", "price", "example", "vs", "guide");
const query = fc.array(word, { minLength: 1, maxLength: 7 }).map((words) => words.join(" "));
const path = fc.constantFrom("/", "/pricing", "/blog/a", "/blog/b", "/docs", "/x/");
const host = fc.constantFrom("example.com", "www.example.com", "shop.example.com", "other.com");
const position = fc.double({ min: 1, max: 40, noNaN: true });
const gscRow = fc
  .record({
    query,
    host,
    path,
    impressions: fc.nat(3000),
    clickShare: fc.double({ min: 0, max: 1, noNaN: true }),
    position
  })
  .map((row) => ({
    keys: [row.query, `https://${row.host}${row.path}`],
    impressions: row.impressions,
    clicks: Math.floor(row.impressions * row.clickShare * 0.3),
    position: row.position
  }));
const gscRows = fc.array(gscRow, { maxLength: 80 });
const denseRows = fc.array(
  fc
    .record({
      query: fc.constantFrom("seo audit", "fix kit"),
      path: fc.constantFrom("/a", "/b", "/c"),
      impressions: fc.integer({ min: 20, max: 800 }),
      clicks: fc.nat(60),
      position: fc.double({ min: 1, max: 12, noNaN: true })
    })
    .map((row) => ({
      keys: [row.query, `https://example.com${row.path}`],
      impressions: row.impressions,
      clicks: Math.min(row.clicks, row.impressions),
      position: row.position
    })),
  { maxLength: 8 }
);

test("ctrFloor is zero outside positions 1 to 8 and never rises as position worsens", () => {
  fc.assert(
    fc.property(fc.double({ min: -5, max: 50, noNaN: true }), fc.double({ min: -5, max: 50, noNaN: true }), (a, b) => {
      const [low, high] = a <= b ? [a, b] : [b, a];
      if (low >= 1) assert.ok(ctrFloor(low) >= ctrFloor(high));
      if (a < 1 || a > 8) assert.equal(ctrFloor(a), 0);
      else assert.ok(CTR_FLOORS.some((band) => band.floor === ctrFloor(a)));
    }),
    RUNS
  );
  assert.equal(ctrFloor(1), 0.14);
  assert.equal(ctrFloor(1.6), 0.07);
  assert.equal(ctrFloor(8), 0.012);
  assert.equal(ctrFloor(8.01), 0);
});

test("brand detection matches the site's own name however it is spaced, and nothing short", () => {
  assert.equal(brandToken("www.seo-fix-kit.com"), "seofixkit");
  assert.equal(brandToken("shop.acme.co.uk"), "acme");
  assert.equal(brandToken("ab.io"), "");
  assert.equal(brandToken("localhost"), "");
  assert.ok(isBrandQuery("SEO Fix-Kit pricing", "seofixkit"));
  assert.ok(!isBrandQuery("seo audit", "seofixkit"));
  assert.ok(!isBrandQuery("anything", ""));
  fc.assert(
    fc.property(fc.stringMatching(/^[a-z]{3,12}$/), fc.constantFrom(".com", ".io", ".co.uk"), (label, tld) => {
      const brand = brandToken(`www.${label}${tld}`);
      assert.equal(brand, label);
      assert.ok(isBrandQuery(`${label.slice(0, 2)} ${label.slice(2)} reviews`, brand));
    }),
    RUNS
  );
});

test("queryPageRows keeps only the audited host, never has more clicks than impressions, and conserves impressions", () => {
  fc.assert(
    fc.property(gscRows, (rows) => {
      const merged = queryPageRows(rows, HOST);
      const onHost = rows.filter((row) => /^https:\/\/(www\.)?example\.com\//.test(String(row.keys[1])));
      const sum = (list) => list.reduce((total, row) => total + row.impressions, 0);
      assert.equal(sum(merged), sum(onHost));
      const ids = new Set();
      for (const row of merged) {
        assert.ok(row.clicks <= row.impressions);
        assert.ok(row.position >= 0);
        const id = `${row.query}\n${pageKey(row.page)}`;
        assert.ok(!ids.has(id), "one row per query and page");
        ids.add(id);
      }
    }),
    RUNS
  );
});

test("every CTR leak is a non-brand top-8 row with enough impressions below its floor, and none is missed", () => {
  fc.assert(
    fc.property(gscRows, fc.constantFrom("", "example", "seo"), (rows, brand) => {
      const merged = queryPageRows(rows, HOST);
      const leaks = ctrLeaks(merged, { brand });
      for (const leak of leaks) {
        assert.ok(leak.position >= 1 && leak.position <= 8.05);
        assert.ok(leak.impressions >= 200);
        assert.ok(!isBrandQuery(leak.query, brand));
        assert.ok(leak.ctr < leak.expectedCtr);
        assert.ok(leak.missedClicks >= 1);
      }
      for (let index = 1; index < leaks.length; index += 1) {
        assert.ok(leaks[index - 1].missedClicks >= leaks[index].missedClicks);
      }
      const eligible = merged.filter(
        (row) =>
          row.position >= 1 &&
          row.position <= 8 &&
          row.impressions >= 200 &&
          !isBrandQuery(row.query, brand) &&
          row.clicks / row.impressions < ctrFloor(row.position)
      );
      assert.equal(leaks.length, Math.min(eligible.length, LIST_LIMIT));
    }),
    RUNS
  );
});

test("striking-distance pages only hold non-brand searches at positions 5 to 20", () => {
  fc.assert(
    fc.property(gscRows, fc.constantFrom(30, 100), (rows, minImpressions) => {
      const pages = strikingDistancePages(queryPageRows(rows, HOST), { brand: "example", minImpressions });
      const keys = new Set();
      for (const page of pages) {
        assert.ok(!keys.has(pageKey(page.url)));
        keys.add(pageKey(page.url));
        assert.ok(page.queries.length >= 1 && page.queries.length <= 5);
        const listed = page.queries.reduce((total, item) => total + item.impressions, 0);
        assert.ok(listed <= page.impressions);
        for (const item of page.queries) {
          assert.ok(item.position >= 5 && item.position <= 20);
          assert.ok(item.impressions >= minImpressions);
          assert.ok(!isBrandQuery(item.query, "example"));
        }
      }
      for (let index = 1; index < pages.length; index += 1) {
        assert.ok(pages[index - 1].impressions >= pages[index].impressions);
      }
    }),
    RUNS
  );
});

test("breakouts are new or tripled queries, and a truncated previous window never invents new ones", () => {
  fc.assert(
    fc.property(gscRows, gscRows, fc.boolean(), (now, before, complete) => {
      const current = queryPageRows(now, HOST);
      const previous = queryPageRows(before, HOST);
      const { breakouts, fanOut } = breakoutQueries(current, previous, { previousComplete: complete });
      const previousImpressions = new Map();
      for (const row of previous) {
        previousImpressions.set(row.query, (previousImpressions.get(row.query) || 0) + row.impressions);
      }
      for (const item of breakouts) {
        if (item.kind === "new") {
          assert.ok(complete, "no new-query claims when the previous pull was cut off");
          assert.ok(!previousImpressions.has(item.query));
          assert.ok(item.impressions >= 50);
        } else {
          assert.ok(item.previousImpressions > 0);
          assert.ok(item.impressions >= 75 && item.impressions >= 3 * item.previousImpressions);
        }
      }
      for (const item of fanOut) {
        assert.ok(wordCount(item.query) >= 5);
        assert.ok(item.impressions >= 20);
      }
    }),
    RUNS
  );
});

test("cannibalization never flags a query one page owns, and always needs two real competitors", () => {
  fc.assert(
    fc.property(fc.oneof(gscRows, denseRows), (rows) => {
      const merged = queryPageRows(rows, HOST);
      for (const group of cannibalization(merged)) {
        assert.ok(group.impressions >= 100);
        assert.ok(group.position >= 4);
        assert.ok(group.pages.length >= 2);
        for (const page of group.pages) assert.ok(page.share >= 0.15);
        const all = merged.filter((row) => row.query === group.query);
        const owner = all.find(
          (row) => row.position > 0 && row.position <= 2.5 && group.clicks > 0 && row.clicks >= 0.85 * group.clicks
        );
        assert.equal(owner, undefined);
      }
    }),
    RUNS
  );
  const owned = queryPageRows(
    [
      { keys: ["seo", "https://example.com/a"], impressions: 900, clicks: 90, position: 6 },
      { keys: ["seo", "https://example.com/b"], impressions: 900, clicks: 0, position: 6 }
    ],
    HOST
  );
  assert.equal(cannibalization(owned).length, 1, "two pages splitting a search at position 6");
  owned[0].position = 2;
  assert.equal(cannibalization(owned).length, 0, "one page at position 2 with all the clicks owns it");
});

test("vanished pages had impressions before and have none now", () => {
  fc.assert(
    fc.property(gscRows, gscRows, (nowRows, beforeRows) => {
      const toPages = (rows) =>
        rows.map((row) => ({ keys: [row.keys[1]], impressions: row.impressions, clicks: row.clicks }));
      const current = toPages(nowRows);
      const lost = vanishedPages(current, toPages(beforeRows), HOST);
      const live = new Set(current.filter((row) => row.impressions > 0).map((row) => pageKey(row.keys[0])));
      for (const page of lost) {
        assert.ok(!live.has(pageKey(page.url)));
        assert.ok(page.previousImpressions >= 50);
      }
    }),
    RUNS
  );
});

test("URL inspection candidates are unique, in the property, bounded, and start with the audited URL", () => {
  fc.assert(
    fc.property(
      gscRows,
      fc.constantFrom(
        "sc-domain:example.com",
        "https://example.com/",
        "https://www.example.com/",
        "http://example.com/"
      ),
      fc.integer({ min: 0, max: 20 }),
      (rows, siteUrl, limit) => {
        const urls = inspectionCandidates({
          siteUrl,
          targetUrl: "https://example.com/",
          host: HOST,
          ga4Pages: [{ path: "/pricing", keyEvents: 3 }],
          gscPages: rows.map((row) => ({ keys: [row.keys[1]], impressions: row.impressions })),
          limit
        });
        assert.ok(urls.length <= limit);
        assert.equal(new Set(urls.map(pageKey)).size, urls.length);
        for (const url of urls) assert.ok(inPropertyScope(siteUrl, url));
        if (limit > 0 && inPropertyScope(siteUrl, "https://example.com/"))
          assert.equal(urls[0], "https://example.com/");
      }
    ),
    RUNS
  );
  assert.ok(!inPropertyScope("https://example.com/", "https://example.com.evil.net/"));
  assert.ok(!inPropertyScope("sc-domain:example.com", "https://notexample.com/"));
  assert.ok(inPropertyScope("sc-domain:example.com", "https://shop.example.com/x"));
});

test("an inspection is indexed exactly when Google says PASS, and a blocked page always names its blocker", () => {
  const verdicts = fc.constantFrom("PASS", "FAIL", "PARTIAL", "NEUTRAL", "VERDICT_UNSPECIFIED");
  fc.assert(
    fc.property(
      verdicts,
      fc.constantFrom("ALLOWED", "DISALLOWED"),
      fc.constantFrom("INDEXING_ALLOWED", "BLOCKED_BY_META_TAG", "BLOCKED_BY_HTTP_HEADER"),
      fc.constantFrom("SUCCESSFUL", "SOFT_404", "NOT_FOUND", "SERVER_ERROR"),
      fc.constantFrom("", "Crawled - currently not indexed"),
      (verdict, robots, indexing, fetchState, coverage) => {
        const result = classifyInspection("https://example.com/a", {
          indexStatusResult: {
            verdict,
            robotsTxtState: robots,
            indexingState: indexing,
            pageFetchState: fetchState,
            coverageState: coverage
          }
        });
        assert.equal(result.indexed, verdict === "PASS");
        if (robots === "DISALLOWED") assert.ok(result.problems.some((item) => /robots/.test(item)));
        if (indexing !== "INDEXING_ALLOWED") assert.ok(result.problems.some((item) => /noindex/.test(item)));
        if (verdict !== "PASS" && coverage) assert.ok(result.problems.length > 0);
        assert.equal(new Set(result.problems).size, result.problems.length);
      }
    ),
    RUNS
  );
  const moved = classifyInspection("https://example.com/a", {
    indexStatusResult: {
      verdict: "PASS",
      userCanonical: "https://example.com/a",
      googleCanonical: "https://example.com/b"
    }
  });
  assert.deepEqual(moved.problems, ["Google picked a different canonical than the page declares"]);
  assert.deepEqual(
    classifyInspection("https://example.com/a", {
      indexStatusResult: {
        verdict: "PASS",
        userCanonical: "https://example.com/a/",
        googleCanonical: "https://www.example.com/a"
      }
    }).problems,
    [],
    "trailing slash and www are the same page"
  );
});

test("sitemap problems cover missing, failing, pending and stale sitemaps", () => {
  const now = Date.parse("2026-12-01T00:00:00Z");
  assert.deepEqual(sitemapProblems([], now), [{ path: "", problem: "No sitemap is submitted in Search Console" }]);
  assert.deepEqual(
    sitemapProblems(
      [
        { path: "/a.xml", errors: "1", warnings: "3", lastDownloaded: "2026-11-30T00:00:00Z" },
        { path: "/b.xml", isPending: true },
        { path: "/c.xml", lastDownloaded: "2026-09-01T00:00:00Z" }
      ],
      now
    ),
    [
      { path: "/a.xml", problem: "1 error" },
      { path: "/a.xml", problem: "3 warnings" },
      { path: "/b.xml", problem: "Google has not processed it yet" },
      { path: "/c.xml", problem: "last read by Google 91 days ago" }
    ]
  );
});

test("crawled pages without impressions skip noindexed, non-HTML and failing pages, and need trusted data", () => {
  const seen = new Set(["example.com/pricing"]);
  const pages = [
    { url: "https://example.com/pricing", status: 200, isHtml: true },
    { url: "https://example.com/new", status: 200, isHtml: true },
    { url: "https://www.example.com/new/", status: 200, isHtml: true },
    { url: "https://example.com/hidden", status: 200, isHtml: true, rendered: { robots: "noindex, follow" } },
    { url: "https://example.com/header", status: 200, isHtml: true, headers: { "x-robots-tag": "noindex" } },
    { url: "https://example.com/gone", status: 404, isHtml: true },
    { url: "https://example.com/file.pdf", status: 200, isHtml: false }
  ];
  assert.deepEqual(unseenCrawledPages(pages, seen), ["https://example.com/new"]);
  assert.deepEqual(unseenCrawledPages(pages, null), [], "a truncated Search Console page list proves nothing");
  assert.deepEqual(unseenCrawledPages(pages, new Set()), []);
});

test("every repair is on the audited host, has a valid severity, and the brief credits the skill", () => {
  fc.assert(
    fc.property(gscRows, gscRows, gscRows, (now, before, long) => {
      const report = buildSearchOpportunities({
        host: HOST,
        queries: now,
        previousQueries: before,
        longQueries: long,
        gscPages: now.map((row) => ({ keys: [row.keys[1]], impressions: row.impressions })),
        gscPagesPrevious: before.map((row) => ({ keys: [row.keys[1]], impressions: row.impressions })),
        inspections: [],
        sitemaps: null
      });
      const repairs = searchOpportunityRepairs(report);
      if (report.status !== "ready") assert.deepEqual(repairs, []);
      const ids = new Set();
      for (const item of repairs) {
        assert.ok(["critical", "warning", "notice"].includes(item.severity));
        assert.ok(!ids.has(item.issueId));
        ids.add(item.issueId);
        assert.ok(item.proof && item.fix && item.acceptance);
        for (const page of item.affectedPages) {
          assert.match(new URL(page.url).hostname, /^(www\.)?example\.com$/);
        }
      }
      if (report.status === "ready") {
        assert.ok(searchOpportunityBriefLines(report).some((line) => line.includes("Illyism/seo-skills")));
      }
    }),
    { numRuns: 150 }
  );
});

test("a full previous window that hit the row limit is treated as incomplete", () => {
  const filler = Array.from({ length: SEARCH_CONSOLE_ROW_LIMIT }, (_, index) => ({
    keys: [`filler ${index}`, "https://example.com/"],
    impressions: 1,
    clicks: 0,
    position: 30
  }));
  const report = buildSearchOpportunities({
    host: HOST,
    queries: [{ keys: ["brand new search", "https://example.com/a"], impressions: 500, clicks: 1, position: 9 }],
    previousQueries: filler
  });
  assert.equal(report.breakouts.length, 0);
  const complete = buildSearchOpportunities({
    host: HOST,
    queries: [{ keys: ["brand new search", "https://example.com/a"], impressions: 500, clicks: 1, position: 9 }],
    previousQueries: filler.slice(1)
  });
  assert.deepEqual(
    complete.breakouts.map((item) => [item.query, item.kind]),
    [["brand new search", "new"]]
  );
});

test("Search Console opportunities replace the keyword audit's duplicate repairs only for Search Console rows", () => {
  const rows = [
    { query: "seo audit tool", pageUrl: "https://example.com/a", clicks: 1, impressions: 900, position: 4 },
    { query: "seo audit tool", pageUrl: "https://example.com/b", clicks: 1, impressions: 800, position: 14 }
  ];
  const report = { url: "https://example.com/", pages: [] };
  const titles = (audit) => audit.repairOpportunities.map((item) => item.title);
  const full = titles(buildKeywordRankAudit(report, rows));
  const trimmed = titles(
    buildKeywordRankAudit(report, rows, { supersededRepairs: ["lowCtr", "pageTwo", "cannibalization"] })
  );
  assert.ok(full.includes("High-impression keywords have low CTR"));
  assert.ok(full.includes("Multiple landing pages compete for the same query"));
  assert.ok(!trimmed.includes("High-impression keywords have low CTR"));
  assert.ok(!trimmed.includes("Page-two keywords are close to traffic"));
  assert.ok(!trimmed.includes("Multiple landing pages compete for the same query"));
  assert.equal(full.length - trimmed.length, 3);
});
