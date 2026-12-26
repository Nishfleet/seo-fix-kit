import assert from "node:assert/strict";
import test from "node:test";
import {
  problemStatus,
  proposalChoices,
  proposalStatuses,
  repairBoardCounts,
  reportProblemCounts,
  sameSiteIssues,
  withProblemStatus
} from "../src/lib/repair-board.js";

test("the repair board drops items on another site and counts problems the way the report does", () => {
  const items = [
    { issueId: "a", pageUrl: "https://orbitbikes.example/products/x" },
    { issueId: "b", pageUrl: "https://www.orbitbikes.example/blog/y" },
    { issueId: "c", pageUrl: "https://fernway-supply.example/collections/oak-shelf-1" },
    { issueId: "d", pageUrl: "" }
  ];
  assert.deepEqual(
    sameSiteIssues(items, "https://orbitbikes.example/").map((item) => item.issueId),
    ["a", "b", "d"]
  );
  assert.equal(sameSiteIssues(items, "").length, 4);
  const findings = [
    { title: "Product schema has no price on /products/a", severity: "warning" },
    { title: "Product schema has no price on /products/b", severity: "warning" },
    { title: "Canonical tag points to the staging site on /c", severity: "critical" },
    { title: "Fine in a browser", severity: "good" }
  ];
  assert.deepEqual(reportProblemCounts(findings), { problems: 2, pageFixes: 3 });
});

test("each problem has one status: an approval or dismissal shows until real work on the queue overrides it", () => {
  assert.equal(problemStatus("open", "approved"), "approved");
  assert.equal(problemStatus("drafted", "approved"), "approved");
  assert.equal(problemStatus("open", "dismissed"), "ignored");
  assert.equal(problemStatus("open", "pending"), "open");
  assert.equal(
    problemStatus("applied", "approved"),
    "applied",
    "a fix already live is live, whatever the proposal says"
  );
  assert.equal(problemStatus("fixed", "pending"), "fixed");
  assert.equal(problemStatus("in_progress", "approved"), "in_progress", "a hand-set status wins");
  assert.equal(problemStatus("", ""), "open");
});

test("the board's counts and the proposals read the same status for the same problem", () => {
  const issues = [
    { issueId: "a", title: "Missing meta description on home", status: "open" },
    { issueId: "b", title: "Canonical tag points to the staging site on /c", status: "open" },
    { issueId: "c", title: "Missing H1 on /pricing", status: "applied" },
    { issueId: "d", title: "Images missing alt attributes on home", status: "open" }
  ];
  const proposals = [
    { id: "p1", issueId: "a", issueTitle: "Missing meta description on home", approvalStatus: "approved" },
    {
      id: "p2",
      issueId: "repair-1-canonical",
      issueTitle: "Canonical tag points to the staging site on /c",
      approvalStatus: "dismissed"
    },
    { id: "p3", issueId: "c", issueTitle: "Missing H1 on /pricing", approvalStatus: "pending" },
    { id: "p4", issueId: "x", issueTitle: "Not on the queue", approvalStatus: "approved" }
  ];
  const rows = withProblemStatus(issues, proposals);
  assert.deepEqual(
    rows.map((row) => row.status),
    ["approved", "ignored", "applied", "open"]
  );
  assert.equal(rows[0].queueStatus, "open", "the queue's own status stays alongside");
  assert.deepEqual(repairBoardCounts(rows), {
    total: 4,
    in_progress: 0,
    drafted: 0,
    approved: 1,
    applied: 1,
    fixed: 0
  });
  assert.deepEqual(Object.fromEntries(proposalStatuses(proposals, issues)), {
    p1: "approved",
    p2: "ignored",
    p3: "applied",
    p4: "approved"
  });
  assert.equal(withProblemStatus(issues, []), issues);
});

test("a proposed fix offers only the decisions that still mean something", () => {
  assert.deepEqual(proposalChoices("open"), { approve: true, dismiss: true });
  assert.deepEqual(proposalChoices("approved"), { approve: false, dismiss: true });
  assert.deepEqual(proposalChoices("ignored"), { approve: true, dismiss: false });
  assert.deepEqual(proposalChoices("applied"), { approve: false, dismiss: false });
  assert.deepEqual(proposalChoices("fixed"), { approve: false, dismiss: false });
});

test("fixes marked In progress are counted by the board", () => {
  assert.equal(repairBoardCounts([{ status: "in_progress" }, { status: "open" }]).in_progress, 1);
});
