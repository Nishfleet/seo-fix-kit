import assert from "node:assert/strict";
import test from "node:test";
import { buildRepairProofReceipt } from "../shared/repair-proof-receipt.js";

const url = "https://example.com/";
const finding = { id: "issue-1", title: "Missing H1 on home", pageUrl: url, severity: "critical" };
const report = { id: "acme-report-0001", url, scannedAt: "2026-01-01T00:00:00.000Z", findings: [finding] };
const action = {
  id: "action-1",
  report_id: report.id,
  issue_id: "issue-1",
  approval_state: "approved",
  execution_state: "applied",
  rerun_state: "fixed",
  rerun_report_id: "acme-report-0002",
  applied_at: "2026-01-02T00:00:00.000Z"
};
const item = { id: "item-1", rerunStatus: "fixed", ...finding };
const fixedIssue = (index) => ({ key: `fixed-${index}`, title: `Fixed problem ${index}`, severity: "warning" });

/** @param {unknown} reportDelta */
const receiptFor = (reportDelta) => {
  const rerunReport = {
    id: "acme-report-0002",
    url,
    scannedAt: "2026-01-03T00:00:00.000Z",
    score: 90,
    findings: [],
    pages: [{ url }],
    pageSummaries: [{ url }],
    reportDelta
  };
  const result = buildRepairProofReceipt({ report, item, action, rerunReport });
  assert.equal(result.ok, true, JSON.stringify(result));
  return result.markdown;
};

test("the proof receipt counts every fixed issue the rerun recorded, not only the 20 the report lists", () => {
  const markdown = receiptFor({
    status: "ready",
    summary: { fixedIssuesCount: 35 },
    fixedIssues: Array.from({ length: 20 }, (_, index) => fixedIssue(index))
  });
  assert.match(markdown, /^- Fixed issues recorded by the rerun report: 35$/m);
});

test("the proof receipt still counts the listed fixed issues when the rerun has no fixed count", () => {
  const markdown = receiptFor({ status: "ready", fixedIssues: [fixedIssue(1), fixedIssue(2)] });
  assert.match(markdown, /^- Fixed issues recorded by the rerun report: 2$/m);
});

test("the proof receipt says not recorded when the rerun has no delta", () => {
  assert.match(receiptFor(undefined), /^- Fixed issues recorded by the rerun report: not recorded$/m);
});
