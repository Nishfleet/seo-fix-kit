/** @file A pull request's changed e2e tests are found from its diff, test by test. */
import assert from "node:assert/strict";
import { test } from "node:test";
import { changedLines, changedTests, listedTests } from "../e2e/changed-tests.mjs";

const diff = [
  "diff --git a/e2e/a.spec.mjs b/e2e/a.spec.mjs",
  "--- a/e2e/a.spec.mjs",
  "+++ b/e2e/a.spec.mjs",
  "@@ -12,0 +13,2 @@ test(",
  "+  await expect(page).toHaveTitle(/x/);",
  "+  await page.reload();",
  "diff --git a/e2e/b.spec.mjs b/e2e/b.spec.mjs",
  "--- a/e2e/b.spec.mjs",
  "+++ b/e2e/b.spec.mjs",
  "@@ -2 +2 @@",
  "+const helper = 1;",
  "diff --git a/e2e/gone.spec.mjs b/e2e/gone.spec.mjs",
  "--- a/e2e/gone.spec.mjs",
  "+++ /dev/null",
  "@@ -1,3 +0,0 @@"
].join("\n");

const report = {
  suites: [
    { file: "a.spec.mjs", specs: [{ file: "a.spec.mjs", line: 5 }], suites: [] },
    {
      file: "a.spec.mjs",
      suites: [
        {
          specs: [
            { file: "a.spec.mjs", line: 10 },
            { file: "a.spec.mjs", line: 20 }
          ]
        }
      ]
    },
    {
      file: "b.spec.mjs",
      specs: [
        { file: "b.spec.mjs", line: 8 },
        { file: "b.spec.mjs", line: 30 }
      ]
    },
    { file: "c.spec.mjs", specs: [{ file: "c.spec.mjs", line: 3 }] }
  ]
};

test("the diff gives the changed lines of each spec, and a deleted spec gives none", () => {
  const lines = changedLines(diff);
  assert.deepEqual([...lines.keys()], ["e2e/a.spec.mjs", "e2e/b.spec.mjs"]);
  assert.deepEqual(lines.get("e2e/a.spec.mjs"), [13, 14]);
  assert.deepEqual(lines.get("e2e/b.spec.mjs"), [2]);
});

test("a changed line picks the test it sits in, and a change above the first test picks the whole file", () => {
  const picked = changedTests(listedTests(report), changedLines(diff));
  assert.deepEqual(picked, ["e2e/a.spec.mjs:10", "e2e/b.spec.mjs:30", "e2e/b.spec.mjs:8"]);
});

test("nested describe blocks are walked", () => {
  assert.equal(listedTests(report).length, 6);
});
