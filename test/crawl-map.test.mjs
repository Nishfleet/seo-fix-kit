import assert from "node:assert/strict";
import test from "node:test";
import { countBy, crawlMapSections, sectionSummary } from "../src/lib/crawl-map.js";

const page = (path, critical = 0, warnings = 0, notices = 0) => ({
  url: `https://shop.example${path}`,
  critical,
  warnings,
  notices
});

test("the crawl map groups pages by first path segment, biggest first, and keeps one square per real page", () => {
  const pages = [
    ...Array.from({ length: 30 }, (_, i) => page(`/products/p-${i}`, 1)),
    ...Array.from({ length: 5 }, (_, i) => page(`/blog/b-${i}`, 0, i % 2)),
    page("/"),
    page("/about", 0, 0, 1)
  ];
  const sections = crawlMapSections(pages);
  assert.deepEqual(
    sections.map((section) => [section.label, section.pages.length]),
    [
      ["/products", 30],
      ["/blog", 5],
      ["Other", 2]
    ]
  );
  assert.equal(
    sections.reduce((sum, section) => sum + section.pages.length, 0),
    pages.length
  );
  assert.equal(sectionSummary(sections[0]), "/products: 30 pages, 30 critical");
});

test("a square shows the worst problem, and turns green only when the previous audit had a problem there", () => {
  const before = [page("/a/1", 1), page("/a/2", 0, 1), page("/a/3"), page("/a/4", 0, 0, 1)];
  const now = [page("/a/1"), page("/a/2"), page("/a/3"), page("/a/4"), page("/a/5", 0, 2, 3)];
  const tones = crawlMapSections(now, before)[0].pages.map((square) => square.tone);
  assert.deepEqual(tones, ["fixed", "fixed", "clean", "clean", "warning"]);
  assert.equal(countBy(crawlMapSections(now, before)).fixed, 2);
  const firstAudit = crawlMapSections(now).flatMap((section) => section.pages.map((square) => square.tone));
  assert.equal(firstAudit.includes("fixed"), false);
});

test("past six named sections the rest fold into Other", () => {
  const pages = Array.from({ length: 9 }, (_, s) =>
    Array.from({ length: 10 - s }, (_, i) => page(`/s${s}/p${i}`))
  ).flat();
  const labels = crawlMapSections(pages).map((section) => section.label);
  assert.deepEqual(labels, ["/s0", "/s1", "/s2", "/s3", "/s4", "/s5", "Other"]);
});
