import assert from "node:assert/strict";
import test from "node:test";
import { bulkReach, bulkReachNote, bulkResultMessage } from "../src/lib/bulk-reach.js";
import { mergeRepairQueueWithCollaboration } from "../src/lib/repair-board.js";

const rows = mergeRepairQueueWithCollaboration(
  [
    { issueId: "a", sourceKind: "finding", latestAction: null },
    { issueId: "b", sourceKind: "finding", latestAction: { id: "x" } },
    { issueId: "plan-1", sourceKind: "repair_plan", latestAction: null },
    { issueId: "c", sourceKind: "finding", latestAction: null }
  ],
  [
    { issueId: "a", dueOn: "2027-01-05" },
    { issueId: "b", dueOn: "" },
    { issueId: "c", dueOn: "" }
  ]
);

test("each bulk action reaches only the picked rows it can change", () => {
  const reach = bulkReach(rows, new Set(["a", "b", "plan-1"]));
  assert.deepEqual(reach, { all: ["a", "b", "plan-1"], team: ["a", "b"], dated: ["a"], draftable: ["a", "plan-1"] });
  assert.equal(
    bulkReachNote(reach),
    "Assign, Due and Ignore skip 1 fix: plan steps or an older check, not problems in this report."
  );
  assert.equal(bulkReachNote(bulkReach(rows, new Set(["a", "c"]))), "");
  assert.equal(bulkReachNote(bulkReach(rows, new Set(["b"]))), "It has a draft.");
});

test("a partial bulk result says why the rest were skipped", () => {
  assert.equal(
    bulkResultMessage("ignore", { changed: 4, skipped: 8 }),
    "Ignored 4 problems. They drop out of future reports. 8 fixes skipped: plan steps or an older check, not problems in this report."
  );
  assert.equal(
    bulkResultMessage("draft", { changed: 1, skipped: 1 }),
    "Drafted 1 change for review. 1 fix skipped: already drafted."
  );
  assert.equal(bulkResultMessage("due", { changed: 2, skipped: 0 }), "Set the due date on 2 problems.");
});
