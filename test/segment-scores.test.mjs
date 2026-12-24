import assert from "node:assert/strict";
import test from "node:test";
import { inSectionOrder, OTHER_SEGMENT, segmentScore, summarizeSegments } from "../shared/page-segments.js";
import { crawlMapSections } from "../src/lib/crawl-map.js";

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
