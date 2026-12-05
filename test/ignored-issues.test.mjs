import assert from "node:assert/strict";
import test from "node:test";
import { applyIgnoredIssues, ignoreRuleFor } from "../shared/ignored-issues.js";
import { buildReportDelta } from "../shared/report-delta.js";
import { scoreFindings } from "../shared/fix-patterns.js";

const finding = (id, title, pageUrl, severity = "warning") => ({ id, type: "issue", title, pageUrl, severity });
const report = (findings) => ({
  id: "r",
  url: "https://shop.example/",
  findings,
  score: scoreFindings(findings),
  summary: { pagesScanned: 2 },
  repairPlan: findings.map((item, index) => ({
    priority: index + 1,
    title: item.title,
    pageUrl: item.pageUrl,
    severity: item.severity
  }))
});

const A = "https://shop.example/a";
const B = "https://www.shop.example/b/";
const findings = [
  finding("1", "Missing meta description on /a", A),
  finding("2", "Missing meta description on /b", B),
  finding("3", "Title too long on /a", A, "notice"),
  finding("4", "False positive guarded on /a: x", A, "good")
];

test("an ignored problem leaves findings, score, counts and the repair plan, on one page or every page", () => {
  const onePage = applyIgnoredIssues(report(findings), [ignoreRuleFor(findings[0], { note: "on purpose" })]);
  assert.deepEqual(
    onePage.findings.map((item) => item.id),
    ["2", "3", "4"]
  );
  assert.equal(onePage.ignoredFindings[0].ignoreNote, "on purpose");
  assert.equal(onePage.summary.ignored, 1);
  assert.equal(onePage.summary.warnings, 1);
  assert.ok(onePage.score > report(findings).score);
  assert.equal(onePage.repairPlan.length, 3);

  const everyPage = applyIgnoredIssues(report(findings), [ignoreRuleFor(findings[1], { everyPage: true })]);
  assert.deepEqual(
    everyPage.findings.map((item) => item.id),
    ["3", "4"]
  );
  assert.equal(
    everyPage.ignoredFindings.every((item) => item.ignoredEveryPage),
    true
  );

  const www = applyIgnoredIssues(report(findings), [
    { pattern: "Missing meta description", pageUrl: "https://shop.example/b" }
  ]);
  assert.deepEqual(
    www.ignoredFindings.map((item) => item.id),
    ["2"]
  );

  const untouched = report(findings);
  assert.equal(applyIgnoredIssues(untouched, []), untouched);
  assert.equal(applyIgnoredIssues(untouched, [{ pattern: "Nothing like it", pageUrl: "" }]), untouched);
  assert.equal(applyIgnoredIssues(null, [{ pattern: "x" }]), null);
});

test("ignoring between two audits shows neither a fix nor a new problem in the delta", () => {
  const rules = [ignoreRuleFor(findings[0])];
  const before = applyIgnoredIssues(report(findings), rules);
  const after = applyIgnoredIssues(report(findings), rules);
  const delta = buildReportDelta(after, { ...before, id: "old" });
  assert.equal(delta.summary.fixedIssuesCount, 0);
  assert.equal(delta.summary.newIssuesCount, 0);
});
