import assert from "node:assert/strict";
import test from "node:test";
import { inSectionOrder, OTHER_SEGMENT, segmentScore, summarizeSegments } from "../shared/page-segments.js";
import { scaleDomain } from "../src/lib/chart-domain.js";
import { crawlMapSections } from "../src/lib/crawl-map.js";
import { reportProblemCounts, sameSiteIssues } from "../src/lib/repair-board.js";

const page = (path, score = 100, critical = 0, warnings = 0) => ({
  url: `https://shop.example${path}`,
  score,
  critical,
  warnings,
  notices: 0
});

test("a segment with a critical page never scores 100, even when the average rounds up", () => {
  const pages = [page("/collections/a", 88, 1), ...Array.from({ length: 40 }, (_, i) => page(`/collections/c-${i}`))];
  const [row] = summarizeSegments(pages, [{ name: "/collections/", pattern: "/collections/" }]);
  assert.equal(row.critical, 1);
  assert.ok(row.score < 100, `scored ${row.score}`);
  assert.equal(segmentScore(Array.from({ length: 5 }, (_, i) => page(`/p/${i}`))), 100);
  assert.equal(segmentScore([page("/a", 100, 1)]), 99);
  assert.equal(segmentScore([]), null);
});

test("segments and the section map follow one order: most losing pages first, then most pages, Other last", () => {
  const pages = [
    ...Array.from({ length: 30 }, (_, i) => page(`/products/p-${i}`, 90, 0, 1)),
    ...Array.from({ length: 50 }, (_, i) => page(`/blog/b-${i}`)),
    ...Array.from({ length: 10 }, (_, i) => page(`/collections/c-${i}`, i ? 100 : 80, i ? 0 : 1)),
    page("/about")
  ];
  const segments = [
    { name: "/blog/", pattern: "/blog/" },
    { name: "/products/", pattern: "/products/" },
    { name: "/collections/", pattern: "/collections/" }
  ];
  const rows = inSectionOrder(summarizeSegments(pages, segments));
  assert.deepEqual(
    rows.map((row) => row.name),
    ["/products/", "/collections/", "/blog/", OTHER_SEGMENT]
  );
  assert.deepEqual(
    crawlMapSections(pages).map((section) => section.label),
    ["/products", "/collections", "/blog", "Other"]
  );
});

test("the score axis covers every point: 53 to 61 is labelled up to 65", () => {
  const { domain, ticks } = scaleDomain(51, 63);
  assert.deepEqual(domain, [50, 65]);
  assert.deepEqual(ticks, [50, 55, 60, 65]);
  assert.ok(ticks[ticks.length - 1] >= 61 && ticks[0] <= 53);
});

test("the repair board drops items on another site and counts problems the way the report does", () => {
  const items = [
    { issueId: "a", pageUrl: "https://orbitbikes.example/products/x" },
    { issueId: "b", pageUrl: "https://www.orbitbikes.example/blog/y" },
    { issueId: "c", pageUrl: "https://fernway-supply.example/collections/oak-shelf-1" },
    { issueId: "d", pageUrl: "" }
  ];
  assert.deepEqual(
    sameSiteIssues(items, "https://orbitbikes.example/").map((item) => item.issueId),
    ["a", "b", "d"]
  );
  assert.equal(sameSiteIssues(items, "").length, 4);
  const findings = [
    { title: "Product schema has no price on /products/a", severity: "warning" },
    { title: "Product schema has no price on /products/b", severity: "warning" },
    { title: "Canonical tag points to the staging site on /c", severity: "critical" },
    { title: "Fine in a browser", severity: "good" }
  ];
  assert.deepEqual(reportProblemCounts(findings), { problems: 2, pageFixes: 3 });
});
