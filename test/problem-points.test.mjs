import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import { issuePatternKey, problemPoints, scoreFindings } from "../shared/fix-patterns.js";
import { fixNextList, toFixList } from "../shared/fix-order.js";
import { buildHomeDigest } from "../shared/home-digest.js";
import { applyIgnoredIssues } from "../shared/ignored-issues.js";
import { issueRows } from "../shared/issue-list.js";
import { teaserSummary } from "../shared/report-teaser.js";
import { withScoreGains } from "../shared/score-gains.js";

const FIXTURE = JSON.parse(fs.readFileSync(new URL("../e2e/fixtures/report.json", import.meta.url), "utf8"));
const REPORT = { ...FIXTURE, repairPlan: withScoreGains(FIXTURE.repairPlan, FIXTURE.findings) };
const LEFT_OUT = ["Social share image incomplete", "Images missing alt attributes", "Apple touch icon missing"];

test("a problem the repair plan leaves out has the same points on every reader as one it lists", () => {
  const planned = new Set(REPORT.repairPlan.map((item) => issuePatternKey(item.title)));
  for (const title of LEFT_OUT) assert.ok(!planned.has(title), `${title} is left out of the seeded plan`);
  const points = problemPoints(REPORT);
  const expected = Object.fromEntries(toFixList(REPORT).map((item) => [item.key, points(item.finding)]));
  assert.deepEqual(expected, {
    "Missing meta description": 16,
    "Missing H1": 12,
    "Social share image incomplete": 5,
    "Images missing alt attributes": 5,
    "Apple touch icon missing": 1
  });
  const fixNext = Object.fromEntries(fixNextList(REPORT, Infinity).map((item) => [item.title, item.points]));
  assert.deepEqual(fixNext, expected, "Fix next on Home and the site page");
  const digest = buildHomeDigest(REPORT);
  assert.deepEqual(Object.fromEntries(digest.fixNext.map((item) => [item.title, item.points])), expected);
  for (const finding of REPORT.findings)
    assert.equal(digest.gains[finding.title], expected[issuePatternKey(finding.title)], "Home's repair items");
  const teaser = teaserSummary(REPORT).problems.map((row) => row.scoreGain);
  assert.deepEqual(teaser, Object.values(expected), "the locked teaser");
  const exported = issueRows(REPORT.findings, points)
    .slice(1)
    .filter((row) => row[6] !== "")
    .map((row) => [issuePatternKey(row[2]), row[6]]);
  assert.deepEqual(Object.fromEntries(exported), expected, "the problems export");
  const full = withScoreGains(
    REPORT.findings.map((finding) => ({ title: finding.title })),
    REPORT.findings
  );
  for (const item of full) assert.equal(item.scoreGain, expected[issuePatternKey(item.title)], "a plan that lists it");
});

test("a problem's points are exactly how far the score rises once it is fixed everywhere", () => {
  const points = problemPoints(REPORT);
  const score = scoreFindings(REPORT.findings);
  for (const item of toFixList(REPORT)) {
    const rest = REPORT.findings.filter((finding) => issuePatternKey(finding.title) !== item.key);
    assert.equal(score + points(item.finding), scoreFindings(rest), item.key);
  }
});

test("a plan item with no rule id gets the points of the stamped finding it names", () => {
  const findings = [
    { title: "Missing H1 on /a", severity: "critical", ruleId: "missing-h1" },
    { title: "Missing H1 on /b", severity: "critical", ruleId: "missing-h1" },
    { title: "Thin page", severity: "warning", ruleId: "thin-content" }
  ];
  const points = problemPoints({ findings });
  assert.equal(points({ title: "Missing H1 on /b" }), 16);
  assert.equal(points({ title: "Missing H1" }), 16);
  assert.equal(points(findings[2]), 5);
  assert.equal(points({ title: "Refresh the buying guide" }), 0, "an item no finding backs has no points");
  assert.deepEqual(withScoreGains([{ title: "Missing H1 on /a" }, { title: "Refresh the buying guide" }], findings), [
    { title: "Missing H1 on /a", scoreGain: 16, sameIssueCount: 2 },
    { title: "Refresh the buying guide" }
  ]);
});

test("advice, passed checks and a site that served an error carry no points", () => {
  const findings = [
    { title: "Consider a FAQ", severity: "notice", advisory: true },
    { title: "Canonical present", severity: "good" },
    { title: "Missing title", severity: "critical" }
  ];
  const points = problemPoints({ findings });
  assert.equal(points(findings[0]), 0);
  assert.equal(points(findings[1]), 0);
  assert.equal(points(findings[2]), 12);
  assert.equal(problemPoints({ findings, servedError: { kind: "blocked" } })(findings[2]), 0);
  assert.equal(problemPoints(null)({ title: "Missing title" }), 0);
});

test("after an ignore rule the stored plan and every reader give the rescored points", () => {
  const ignored = applyIgnoredIssues(REPORT, [{ pattern: "Missing meta description", pageUrl: "", note: "" }]);
  const points = problemPoints(ignored);
  const stored = ignored.repairPlan.find((item) => item.title.startsWith("Missing H1"));
  const listed = toFixList(ignored).find((item) => item.key === "Missing H1");
  assert.equal(stored.scoreGain, points(listed.finding));
  assert.equal(listed.scoreGain, stored.scoreGain);
  assert.equal(
    scoreFindings(ignored.findings) + listed.scoreGain,
    scoreFindings(ignored.findings.filter((finding) => issuePatternKey(finding.title) !== "Missing H1"))
  );
});
