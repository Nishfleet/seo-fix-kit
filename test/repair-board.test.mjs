import assert from "node:assert/strict";
import test from "node:test";
import { reportProblemCounts, sameSiteIssues } from "../src/lib/repair-board.js";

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
