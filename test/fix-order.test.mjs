import assert from "node:assert/strict";
import test from "node:test";
import { fixFirst, fixNextList, openFindings, problemGroups } from "../shared/fix-order.js";
import { buildHomeDigest } from "../shared/home-digest.js";
import { countToFix } from "../shared/fix-patterns.js";

const SITE = "https://seofixkit.example";
const finding = (id, title, severity, page = "/") => ({ id, title, severity, pageUrl: `${SITE}${page}` });

const REPORT = {
  url: SITE,
  findings: [
    finding("n1", "Missing alt text on /blog", "notice", "/blog"),
    finding("w1", "Slow rendered load on /", "warning"),
    finding("w2", "Slow rendered load on /pricing", "warning", "/pricing"),
    finding("w3", "Accessibility barriers", "warning"),
    finding("w4", "Broken external links on /ai-answer-readiness", "warning", "/ai-answer-readiness"),
    finding("n2", "Thin meta description", "notice"),
    finding("g1", "Canonical present", "good")
  ],
  repairPlan: [
    { title: "Search Console reports sitemap problems", scoreGain: 4 },
    { title: "Slow rendered load on /", scoreGain: 10 },
    { title: "Accessibility barriers", scoreGain: 6 },
    { title: "Broken external links on /ai-answer-readiness", scoreGain: 5 },
    { title: "Faceted or variant URLs are crawlable", scoreGain: 3 }
  ]
};

test("Fix next is the report's To fix list in its own order, one entry per problem", () => {
  const list = fixNextList(REPORT);
  assert.deepEqual(
    list.map((item) => [item.title, item.points, item.first]),
    [
      ["Slow rendered load", 10, true],
      ["Accessibility barriers", 6, true],
      ["Missing alt text", null, false],
      ["Broken external links", 5, false],
      ["Thin meta description", null, false]
    ]
  );
  assert.equal(list[0].severity, "warning");
  assert.equal(list[0].issueId, "w1");
});

test("Fix next never names a plan item that has no open finding", () => {
  const titles = new Set(problemGroups(openFindings(REPORT)).map((group) => group.key));
  for (const item of fixNextList(REPORT, 50)) assert.ok(titles.has(item.title), item.title);
  assert.equal(fixNextList(REPORT, 50).length, countToFix(REPORT));
});

test("the report's first fixes and Home's stored list agree", () => {
  const digest = buildHomeDigest(REPORT);
  assert.deepEqual(digest.fixNext, fixNextList(REPORT));
  assert.deepEqual(
    fixFirst(REPORT).map((fix) => fix.title),
    ["Search Console reports sitemap problems", "Slow rendered load on /", "Accessibility barriers"]
  );
});

test("without a plan the first fixes are the most severe findings", () => {
  const report = {
    url: SITE,
    findings: [finding("n", "Notice one", "notice"), finding("c", "Critical one", "critical")]
  };
  assert.deepEqual(
    fixNextList(report).map((item) => [item.title, item.first]),
    [
      ["Critical one", true],
      ["Notice one", true]
    ]
  );
});
