import assert from "node:assert/strict";
import test from "node:test";
import { countToFix, groupByProblem } from "../shared/fix-patterns.js";

test("one problem found on several pages is one group, as on the report's To fix list", () => {
  const items = [
    { title: "Slow rendered load on /products" },
    { title: "Slow rendered load on /about" },
    { title: "Broken links" },
    { title: "Missing meta description on home" },
    { title: "Missing meta description on /blog" }
  ];
  const groups = groupByProblem(items);
  assert.deepEqual(
    groups.map((group) => [group.key, group.items.length]),
    [
      ["Slow rendered load", 2],
      ["Broken links", 1],
      ["Missing meta description", 2]
    ]
  );
});

test("countToFix counts open problems once each and leaves out passed checks", () => {
  const report = {
    findings: [
      { title: "Slow rendered load on /a", severity: "warning" },
      { title: "Slow rendered load on /b", severity: "warning" },
      { title: "Broken links", severity: "critical" },
      { title: "HTTPS works", severity: "good" }
    ]
  };
  assert.equal(countToFix(report), 2);
});
