import assert from "node:assert/strict";
import test from "node:test";
import { finalizeReport, scoreReport } from "../shared/audit/finalize-report.js";
import { scoreFindings } from "../shared/fix-patterns.js";

const START = "https://example.com/";
const page = {
  url: START,
  status: 200,
  rendered: { title: "Home", h1s: ["Home"], wordCount: 300, internalLinks: [] },
  static: { wordCount: 300, h1s: ["Home"], internalLinks: [] },
  linkChecks: [],
  imageChecks: []
};
const finding = (id, title, severity = "warning") => ({
  id,
  type: "test",
  severity,
  title,
  evidence: `${title} on the home page.`,
  fix: `Fix ${title}.`,
  pageUrl: START,
  confidence: "verified"
});
const context = (extraRepairs = []) => ({ pages: [page], startUrl: START, maxPages: 10, extraRepairs });

test("findings added after the first scoring reach the score, summary, repair plan, score gains and projected score", () => {
  const early = [finding("a-1", "Missing meta description")];
  const report = scoreReport({ url: START }, early, context());
  assert.equal(report.repairPlan.length, 1);

  const late = [...early, finding("ai-1", "AI Answer Readiness: question-led sections are missing")];
  finalizeReport(report, late, context());

  assert.equal(report.score, scoreFindings(late));
  assert.equal(report.summary.totalFindings, 2);
  assert.equal(report.pageSummaries[0].warnings, 2);
  assert.deepEqual(report.repairPlan.map((item) => item.title).sort(), [
    "AI Answer Readiness: question-led sections are missing",
    "Missing meta description"
  ]);
  assert.ok(report.repairPlan.every((item) => typeof item.scoreGain === "number"));
  assert.equal(report.projectedScore.from, report.score);
});

test("extra repairs follow the findings' repairs in the order they were added, numbered from 1", () => {
  const extra = [[{ title: "Answer the top search query" }], [{ title: "Refresh the pricing page" }]];
  const report = scoreReport({ url: START }, [finding("a-1", "Missing meta description")], context(extra));
  assert.deepEqual(
    report.repairPlan.map((item) => [item.priority, item.title]),
    [
      [1, "Missing meta description"],
      [2, "Answer the top search query"],
      [3, "Refresh the pricing page"]
    ]
  );
});

test("a served-error report keeps a score of 0 while its summary still counts the findings", () => {
  const report = scoreReport({ url: START }, [finding("e-1", "We got an error page", "critical")], {
    ...context(),
    unscored: true
  });
  assert.equal(report.score, 0);
  assert.equal(report.summary.critical, 1);
  assert.equal(report.repairPlan.length, 1);
});
