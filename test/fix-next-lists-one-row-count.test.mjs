import assert from "node:assert/strict";
import test from "node:test";
import { FIX_NEXT_ROWS, fixNextRows } from "../src/lib/home-summary.js";

test("Fix next lists the same number of rows on every site, scored fixes first, while the report has that many", () => {
  const fixes = [
    { title: "a", points: null },
    { title: "b", points: 12 },
    { title: "c", points: 0 },
    { title: "d", points: 16 },
    { title: "e", points: null },
    { title: "f", points: 3 }
  ];
  const rows = fixNextRows(fixes);
  assert.equal(rows.length, FIX_NEXT_ROWS);
  assert.deepEqual(
    rows.map((row) => row.title),
    ["b", "d", "f", "a", "c"]
  );
  assert.equal(fixNextRows(fixes.slice(0, 2)).length, 2);
  assert.deepEqual(fixNextRows([]), []);
});
