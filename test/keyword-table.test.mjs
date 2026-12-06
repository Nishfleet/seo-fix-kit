import assert from "node:assert/strict";
import test from "node:test";
import fc from "fast-check";
import { defaultDirection, filterKeywordRows, sortKeywordRows } from "../shared/keyword-table.js";

const rows = [
  { keyword: "best running shoes", monthly: 9000, difficulty: 70, cpc: 1.2, intent: "commercial" },
  { keyword: "running shoes price", monthly: 1200, difficulty: 35, cpc: 0.8, intent: "transactional" },
  { keyword: "how to clean running shoes", monthly: 800, difficulty: 12, cpc: null, intent: "informational" },
  { keyword: "free running plan", monthly: null, difficulty: null, cpc: null, intent: null }
];

test("filters by included and excluded words, volume, difficulty and intent", () => {
  const keys = (filters) => filterKeywordRows(rows, filters).map((row) => row.keyword);
  assert.deepEqual(
    keys({ include: "running, shoes" }),
    rows.slice(0, 3).map((row) => row.keyword)
  );
  assert.deepEqual(keys({ exclude: "free\nclean" }), ["best running shoes", "running shoes price"]);
  assert.deepEqual(keys({ minVolume: "1000" }), ["best running shoes", "running shoes price"]);
  assert.deepEqual(keys({ maxDifficulty: 40 }), ["running shoes price", "how to clean running shoes"]);
  assert.deepEqual(keys({ intent: "informational" }), ["how to clean running shoes"]);
  assert.equal(filterKeywordRows(rows, {}).length, rows.length);
});

test("sorts either way and keeps rows with no value last", () => {
  const byVolume = sortKeywordRows(rows, "monthly", "desc").map((row) => row.monthly);
  assert.deepEqual(byVolume, [9000, 1200, 800, null]);
  const easiest = sortKeywordRows(rows, "difficulty", defaultDirection("difficulty")).map((row) => row.difficulty);
  assert.deepEqual(easiest, [12, 35, 70, null]);
  assert.equal(sortKeywordRows(rows, "nope"), rows);
});

test("property: filtering never adds rows and sorting keeps every row", () => {
  const row = fc.record({
    keyword: fc.string({ maxLength: 12 }),
    monthly: fc.option(fc.nat(100000), { nil: null }),
    difficulty: fc.option(fc.nat(100), { nil: null }),
    cpc: fc.option(fc.double({ min: 0, max: 50, noNaN: true }), { nil: null }),
    intent: fc.constantFrom(null, "commercial", "informational")
  });
  fc.assert(
    fc.property(
      fc.array(row, { maxLength: 30 }),
      fc.constantFrom("monthly", "difficulty", "cpc", "keyword"),
      fc.boolean(),
      (list, key, asc) => {
        const sorted = sortKeywordRows(list, key, asc ? "asc" : "desc");
        const filtered = filterKeywordRows(list, { minVolume: 10, maxDifficulty: 50 });
        return (
          sorted.length === list.length && sorted.every((item) => list.includes(item)) && filtered.length <= list.length
        );
      }
    )
  );
});
