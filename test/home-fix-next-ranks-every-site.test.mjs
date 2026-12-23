import assert from "node:assert/strict";
import test from "node:test";
import { buildHomeDigest } from "../shared/home-digest.js";
import { fixNextList } from "../shared/fix-order.js";
import { issuePatternKey } from "../shared/fix-patterns.js";
import { chartDomain } from "../src/lib/chart-domain.js";
import { fixNextFrom, rankFixes, scoreSeries, trendWait } from "../src/lib/home-summary.js";

const SITE = "https://ranked.example/";
const finding = (id, title, severity = "warning") => ({ id, title, severity, pageUrl: SITE });

test("the stored Fix next list holds the report's whole To fix list, while the report's own list stays at five", () => {
  const titles = ["One", "Two", "Three", "Four", "Five", "Six", "Seven"];
  const report = { url: SITE, findings: titles.map((title, index) => finding(`f${index}`, title)) };
  const digest = buildHomeDigest(report);
  assert.equal(digest.fixNext.length, 7);
  assert.equal(digest.fixNextComplete, true);
  assert.equal(fixNextList(report).length, 5);
  assert.deepEqual(digest.fixNext.slice(0, 5), fixNextList(report));
});

const site = (host, list) => ({
  host,
  reportPath: `/beta/reports/${host}`,
  fixNext: list.map(([title, points]) => ({ title, severity: "notice", points }))
});

test("Fix next counts every site that has a problem, even past a site's fifth fix, and ranks by points", () => {
  const filler = [
    ["Canonical tag points to the staging site", 16],
    ["Product schema has no price", 10],
    ["Hero image is lazy-loaded, so it paints late", 5],
    ["Blog posts marked noindex by mistake", 5],
    ["Breadcrumb schema is invalid", 4]
  ];
  const sites = [
    site("a.example", [...filler, ["Missing meta description", 3]]),
    site("b.example", [["Missing meta description", 16]]),
    site("c.example", [
      ["Missing meta description", 3],
      ["Two or more pages share a title", 12]
    ]),
    site("d.example", [["Missing meta description", 3]])
  ];
  const ranked = rankFixes(fixNextFrom(sites), issuePatternKey);
  assert.deepEqual(
    ranked.map((fix) => [fix.item.title, fix.high, fix.hosts.length]),
    [
      ["Missing meta description", 16, 4],
      ["Canonical tag points to the staging site", 16, 1],
      ["Two or more pages share a title", 12, 1],
      ["Product schema has no price", 10, 1],
      ["Hero image is lazy-loaded, so it paints late", 5, 1],
      ["Blog posts marked noindex by mistake", 5, 1],
      ["Breadcrumb schema is invalid", 4, 1]
    ]
  );
  const meta = ranked[0];
  assert.equal(meta.low, 3);
  assert.equal(meta.item.targetHost, "b.example");
});

test("Fix next leaves out problems with no known points when others have them, and keeps them when none do", () => {
  const mixed = rankFixes(
    fixNextFrom([
      site("a.example", [
        ["Social share image incomplete", null],
        ["Missing H1", 12]
      ])
    ]),
    issuePatternKey
  );
  assert.deepEqual(
    mixed.map((fix) => fix.item.title),
    ["Missing H1"]
  );
  const unknown = rankFixes(fixNextFrom([site("a.example", [["Old problem", null]])]), issuePatternKey);
  assert.deepEqual(
    unknown.map((fix) => [fix.item.title, fix.high]),
    [["Old problem", 0]]
  );
});

test("every screen words the trend rule the same way: a line from the third check", () => {
  assert.equal(trendWait(1), "One check so far. The trend line shows from the third check.");
  assert.equal(trendWait(2), "Two checks so far. The trend line shows from the third check.");
  for (const checks of [1, 2]) assert.ok(trendWait(checks).endsWith("The trend line shows from the third check."));
});

test("three checks inside two weeks still give Home three points to draw", () => {
  const now = Date.parse("2026-12-22T12:00:00Z");
  const at = (days) => new Date(now - days * 86_400_000).toISOString();
  const series = scoreSeries(
    [
      {
        host: "a.example",
        points: [
          { score: 60, createdAt: at(9) },
          { score: 62, createdAt: at(4) },
          { score: 64, createdAt: at(1) }
        ]
      }
    ],
    { weeks: 12, now }
  );
  assert.equal(series.length, 3);
});

test("a chart with a minimum span keeps a small move small", () => {
  assert.deepEqual(chartDomain([69, 73], undefined), [67, 75]);
  const [low, high] = chartDomain([69, 73], undefined, 20);
  assert.equal(high - low, 20);
  assert.ok(low <= 69 && high >= 73);
  assert.deepEqual(chartDomain([2, 4], undefined, 20), [0, 20]);
  assert.deepEqual(chartDomain([40, 80], undefined, 20), [34, 86]);
});
