import assert from "node:assert/strict";
import test from "node:test";
import { applyIgnoredIssues, ignoreRuleFor } from "../shared/ignored-issues.js";
import { buildReportDelta } from "../shared/report-delta.js";
import { scoreFindings } from "../shared/fix-patterns.js";
import { projectedScore, withScoreGains } from "../shared/audit-engine.js";
import { buildHomeDigest } from "../shared/home-digest.js";
import { proposalPlan, proposalScore } from "../shared/proposal-scope.js";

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

test("ignoring one page of a two-page problem rescores its points and the score after the first fixes", () => {
  const canonical = "Canonical tag points to the staging site";
  const site = "https://shop.example";
  const found = [
    finding("c1", `${canonical} on /a`, `${site}/a`, "critical"),
    finding("c2", `${canonical} on /b`, `${site}/b`, "critical"),
    ...Array.from({ length: 6 }, (_, index) =>
      finding(`p${index}`, `Product schema has no price on /p${index}`, `${site}/p${index}`)
    ),
    finding("n1", "Title too long on /n", `${site}/n`, "notice")
  ];
  const score = scoreFindings(found);
  const plan = withScoreGains(
    [
      { title: `${canonical} on /a`, severity: "critical", pageUrl: `${site}/a` },
      { title: "Product schema has no price on /p0", severity: "warning", pageUrl: `${site}/p0` },
      { title: "Title too long on /n", severity: "notice", pageUrl: `${site}/n` }
    ],
    found,
    score
  );
  assert.equal(plan[0].scoreGain, 16);
  const audited = {
    url: `${site}/`,
    findings: found,
    score,
    repairPlan: plan,
    projectedScore: projectedScore(plan, found, score)
  };

  const after = applyIgnoredIssues(audited, [ignoreRuleFor(found[1])]);
  const kept = found.filter((item) => item.id !== "c2");
  const gain = scoreFindings(kept.filter((item) => !item.title.startsWith(canonical))) - scoreFindings(kept);
  const row = after.repairPlan.find((item) => item.title.startsWith(canonical));
  assert.ok(gain > 0 && gain < 16);
  assert.equal(row.scoreGain, gain);
  assert.equal(row.sameIssueCount, 1);
  assert.deepEqual(
    after.repairPlan.map((item) => item.scoreGain),
    withScoreGains(plan, kept).map((item) => item.scoreGain)
  );
  assert.deepEqual(after.projectedScore, projectedScore(plan, kept, after.score));
  assert.equal(after.projectedScore.from, after.score);

  const digest = buildHomeDigest(after);
  assert.equal(digest.fixNext.find((item) => item.title === canonical)?.points, gain);
  assert.equal(digest.gains[row.title], gain);
  assert.equal(digest.topLosers.find((item) => item.url === `${site}/a`)?.points, gain);

  const scope = proposalPlan(after).find((item) => item.key === canonical);
  assert.equal(scope?.scoreGain, gain);
  assert.equal(proposalScore(after, [scope]), after.score + gain);
  const everything = proposalPlan(after);
  assert.equal(
    proposalScore(after, everything),
    Math.min(100, after.score + after.repairPlan.reduce((sum, item) => sum + item.scoreGain, 0))
  );
});

test("ignoring the page a plan row is titled after moves the row to a page that still has the problem", () => {
  const canonical = "Canonical tag points to the staging site";
  const site = "https://shop.example";
  const page = (path, id) => ({
    ...finding(id, `${canonical} on ${path}`, `${site}${path}`, "critical"),
    pageLabel: path,
    evidence: `Seen on ${path}.`
  });
  const found = [page("/a", "c1"), page("/b", "c2"), finding("n1", "Title too long on /n", `${site}/n`, "notice")];
  const score = scoreFindings(found);
  const plan = withScoreGains(
    [
      {
        title: `${canonical} on /a`,
        severity: "critical",
        pageUrl: `${site}/a`,
        pageLabel: "/a",
        proof: "Seen on /a.",
        fix: "Point it at the live URL."
      },
      { title: "Title too long on /n", severity: "notice", pageUrl: `${site}/n` }
    ],
    found,
    score
  );
  const audited = { url: `${site}/`, findings: found, score, repairPlan: plan };

  const after = applyIgnoredIssues(audited, [ignoreRuleFor(found[0])]);
  const kept = found.slice(1);
  assert.deepEqual(after.repairPlan[0], {
    ...plan[0],
    title: `${canonical} on /b`,
    pageUrl: `${site}/b`,
    pageLabel: "/b",
    proof: "Seen on /b.",
    scoreGain: scoreFindings(kept.slice(1)) - scoreFindings(kept),
    sameIssueCount: 1
  });
  assert.equal(after.repairPlan.length, 2);

  const gone = applyIgnoredIssues(audited, [ignoreRuleFor(found[0]), ignoreRuleFor(found[1])]);
  assert.deepEqual(
    gone.repairPlan.map((item) => item.title),
    ["Title too long on /n"]
  );
});
