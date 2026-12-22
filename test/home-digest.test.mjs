import assert from "node:assert/strict";
import test from "node:test";
import { buildHomeDigest } from "../shared/home-digest.js";
import { scoreFindings } from "../shared/fix-patterns.js";

const SITE = "https://shop.example";
const finding = (page, title, severity) => ({ pageUrl: `${SITE}${page}`, title, severity });
const pages = (...paths) => paths.map((path) => ({ url: `${SITE}${path}` }));

test("points lost per page match a full rescore without that page's problems", () => {
  const titles = ["Missing title", "Slow page"];
  const severities = ["critical", "warning", "notice"];
  const findings = [];
  for (let index = 0; index < 24; index += 1)
    findings.push(finding(`/p${index % 17}`, titles[(index * 7) % titles.length], severities[index % 2 ? 2 : 1]));
  findings.push(finding("/p3", "Page returns 404", "critical"), finding("/p5", "Duplicate H1", "warning"));
  findings.push(finding("/p5", "Missing canonical", "notice"), finding("/p9", "Missing canonical", "notice"));
  const report = { url: SITE, findings, pages: pages(...Array.from({ length: 17 }, (_, index) => `/p${index}`)) };
  const { topLosers } = buildHomeDigest(report);
  const score = scoreFindings(findings);
  assert.ok(topLosers.length > 0 && topLosers.length <= 5);
  for (const page of topLosers) {
    const without = scoreFindings(findings.filter((item) => item.pageUrl !== page.url));
    assert.equal(page.points, without - score, page.url);
    assert.equal(page.host, "shop.example");
  }
  assert.deepEqual(
    topLosers.map((page) => page.points),
    [...topLosers.map((page) => page.points)].sort((a, b) => b - a)
  );
});

test("page states count each page once, by its worst problem, and fixed pages against the last check", () => {
  const previous = {
    id: "before",
    url: SITE,
    pages: pages("/", "/a", "/b", "/c"),
    findings: [
      finding("/a", "Missing title", "critical"),
      finding("/b", "Slow page", "warning"),
      finding("/c", "Note", "notice")
    ]
  };
  const report = {
    url: SITE,
    pages: pages("/", "/a", "/b", "/c"),
    findings: [
      finding("/", "Broken link", "critical"),
      finding("/", "Slow page", "warning"),
      finding("/c", "Slow page", "warning"),
      finding("/c", "Fine", "good")
    ]
  };
  const delta = {
    status: "ready",
    newIssues: [{ title: "Broken link", pageUrl: `${SITE}/`, severity: "critical" }],
    fixedIssues: [{ title: "Missing title", pageUrl: `${SITE}/a`, severity: "critical" }]
  };
  const digest = buildHomeDigest(report, previous, delta);
  assert.deepEqual(digest.pageStates, { critical: 1, warning: 1, fixed: 2 });
  assert.deepEqual(digest.changes, {
    broke: [{ title: "Broken link", url: `${SITE}/`, severity: "critical" }],
    fixed: [{ title: "Missing title", url: `${SITE}/a`, severity: "critical" }],
    brokeCount: 1,
    fixedCount: 1
  });
});

test("a first audit has no fixed count and no changes, rather than zeros", () => {
  const digest = buildHomeDigest({ url: SITE, pages: pages("/"), findings: [] });
  assert.deepEqual(digest, {
    toFix: 0,
    gains: {},
    pageStates: { critical: 0, warning: 0, fixed: null },
    topLosers: [],
    changes: null
  });
});

test("each fix keeps the points its report's plan says it is worth", () => {
  const digest = buildHomeDigest({
    url: SITE,
    findings: [],
    repairPlan: [
      { title: "Add missing titles", scoreGain: 5 },
      { title: "Compress images", scoreGain: 0 },
      { title: "Add missing titles", scoreGain: 2 },
      { title: "Fix broken links", scoreGain: 3 }
    ]
  });
  assert.deepEqual(digest.gains, { "Add missing titles": 5, "Fix broken links": 3 });
});
