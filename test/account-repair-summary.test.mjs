import assert from "node:assert/strict";
import test from "node:test";
import { repairAccountSummaryFromItems } from "../shared/account-repair-summary.js";

/** @param {{ newIssuesCount?: number, criticalDelta?: number, warningDelta?: number }} summary */
function regressionTitle(summary) {
  const report = {
    id: "r1",
    url: "https://example.com/",
    reportDelta: { summary, newIssues: [], persistentIssues: [] }
  };
  const response = { id: "r1", url: "https://example.com/", reportPath: "/beta/reports/r1" };
  const result = repairAccountSummaryFromItems([{ report, response, items: [] }], [{ lastReportId: "r1" }]);
  return result.nextItems.find((item) => item.kind === "monitor_regression")?.title;
}

test("a monitor regression with no named problem counts only problems that got worse", () => {
  assert.equal(
    regressionTitle({ newIssuesCount: 0, criticalDelta: -1, warningDelta: 2 }),
    "2 problems new or worse since the last run"
  );
  assert.equal(
    regressionTitle({ newIssuesCount: 0, criticalDelta: 1, warningDelta: 0 }),
    "1 problem new or worse since the last run"
  );
  assert.equal(
    regressionTitle({ newIssuesCount: 3, criticalDelta: 0, warningDelta: 0 }),
    "3 problems new or worse since the last run"
  );
  assert.equal(
    regressionTitle({ newIssuesCount: 1, criticalDelta: 2, warningDelta: 0 }),
    "1 problem new or worse since the last run"
  );
});
