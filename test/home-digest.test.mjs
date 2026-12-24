import assert from "node:assert/strict";
import test from "node:test";
import { buildHomeDigest } from "../shared/home-digest.js";
import { scoreFindings } from "../shared/fix-patterns.js";
import { withScoreGains } from "../shared/audit-engine.js";
import { applyIgnoredIssues, ignoreRuleFor } from "../shared/ignored-issues.js";
import { fixNextList } from "../shared/fix-order.js";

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

test("after an ignore leaves a problem on one page, that page, the plan and a rescore give the same points", () => {
  const canonical = "Canonical tag points to the staging site";
  const findings = [
    finding("/a", `${canonical} on /a`, "critical"),
    finding("/b", `${canonical} on /b`, "critical"),
    ...Array.from({ length: 6 }, (_, index) =>
      finding(`/p${index}`, `Product schema has no price on /p${index}`, "warning")
    )
  ];
  const plan = withScoreGains(
    [
      { title: `${canonical} on /a`, severity: "critical", pageUrl: `${SITE}/a` },
      { title: "Product schema has no price on /p0", severity: "warning" }
    ],
    findings
  );
  const audited = { url: SITE, findings, repairPlan: plan, score: scoreFindings(findings) };
  const report = applyIgnoredIssues(audited, [ignoreRuleFor(findings[1])]);
  const planned = fixNextList(report).find((item) => item.title === canonical);
  const page = buildHomeDigest(report).topLosers.find((item) => item.url === `${SITE}/a`);
  const rescored = scoreFindings(report.findings.filter((item) => item.pageUrl !== `${SITE}/a`)) - report.score;
  assert.ok(planned?.points > 0);
  assert.equal(planned.points, rescored);
  assert.equal(page?.points, planned.points);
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
  assert.deepEqual(digest.pageStates, { critical: 1, warning: 1, notice: 0, fixed: 2 });
  assert.deepEqual(digest.changes, {
    broke: [{ title: "Broken link", url: `${SITE}/`, severity: "critical", pages: 1 }],
    fixed: [
      { title: "Missing title", url: `${SITE}/a`, severity: "critical", pages: 1 },
      { title: "Note", url: `${SITE}/c`, severity: "notice", pages: 1 }
    ],
    brokeCount: 1,
    fixedCount: 2
  });
});

test("changes count problems the way the report groups them, with the pages each one is on", () => {
  const previous = { id: "before", url: SITE, findings: [finding("/", "Slow page", "warning")] };
  const report = {
    url: SITE,
    findings: [
      finding("/", "Slow page", "warning"),
      finding("/", "Missing meta description on home", "critical"),
      finding("/about", "Missing meta description on /about", "critical"),
      finding("/p/1", "Product schema has no price on /p/1", "warning"),
      finding("/p/2", "Product schema has no price on /p/2", "warning"),
      finding("/p/3", "Product schema has no price on /p/3", "warning")
    ]
  };
  const digest = buildHomeDigest(report, previous, { status: "ready" });
  assert.equal(digest.toFix, 3);
  assert.equal(digest.changes.brokeCount, 2);
  assert.equal(digest.changes.fixedCount, 0);
  assert.deepEqual(
    digest.changes.broke.map((item) => [item.title, item.pages]),
    [
      ["Missing meta description", 2],
      ["Product schema has no price", 3]
    ]
  );
  assert.equal(buildHomeDigest(report, previous, { status: "skipped_served_error" }).changes, null);
  assert.ok(digest.topLosers.every((page) => typeof page.problem === "string" && !/ on \//.test(page.problem)));
});

test("a first audit has no fixed count and no changes, rather than zeros", () => {
  const digest = buildHomeDigest({ url: SITE, pages: pages("/"), findings: [] });
  assert.deepEqual(digest, {
    toFix: 0,
    toFixBefore: null,
    fixNext: [],
    fixNextComplete: true,
    gains: {},
    pageStates: { critical: 0, warning: 0, notice: 0, fixed: null },
    topLosers: [],
    changes: null
  });
});

test("Home's repair items know the points of every problem, the plan's and the ones it leaves out", () => {
  const digest = buildHomeDigest({
    url: SITE,
    findings: [
      finding("/", "Missing title on home", "critical"),
      finding("/", "Images missing alt attributes on home", "warning"),
      finding("/", "Apple touch icon missing on home", "notice")
    ],
    repairPlan: [
      { title: "Missing title on home", scoreGain: 12 },
      { title: "Refresh the buying guide" },
      { title: "Missing title on home", scoreGain: 12 }
    ]
  });
  assert.deepEqual(digest.gains, {
    "Missing title on home": 12,
    "Images missing alt attributes on home": 5,
    "Apple touch icon missing on home": 1
  });
});
