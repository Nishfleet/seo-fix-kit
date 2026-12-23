import assert from "node:assert/strict";
import { existsSync, readdirSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";

const ROOT = new URL("../", import.meta.url);
const ROOT_PATH = fileURLToPath(ROOT);
const WHEN_NAMED = /(?:^|[-_.])(?:sweep|round|gaps|phase|batch|leftovers?)\d*(?:[-_.]|$)/i;

const NOT_YET_RENAMED = new Set([
  "e2e/ai-visibility-round3.spec.mjs",
  "e2e/app-leftovers-new-look.spec.mjs",
  "e2e/look-leftovers-new-look.spec.mjs",
  "e2e/report-round3.spec.mjs",
  "e2e/report-round4.spec.mjs",
  "e2e/round6-app-rows-new-look.spec.mjs",
  "test/agency-round2.test.mjs",
  "test/ai-visibility-round3.test.mjs",
  "test/audit-recheck-gaps.test.mjs",
  "test/local-gaps-two.test.mjs",
  "test/local-gaps.test.mjs",
  "test/report-round3.test.mjs",
  "test/sweep10.test.mjs",
  "test/sweep12-api.test.mjs",
  "test/sweep13.test.mjs",
  "test/sweep14.test.mjs",
  "test/sweep15.test.mjs",
  "test/sweep16.test.mjs",
  "test/sweep18.test.mjs",
  "test/sweep19.test.mjs",
  "test/sweep20.test.mjs",
  "test/sweep21.test.mjs",
  "test/sweep22.test.mjs",
  "test/sweep23.test.mjs",
  "test/sweep24.test.mjs",
  "test/sweep25.test.mjs",
  "test/sweep26.test.mjs",
  "test/sweep27.test.mjs",
  "test/sweep28.test.mjs",
  "test/sweep29.test.mjs",
  "test/sweep30.test.mjs",
  "test/sweep31.test.mjs",
  "test/sweep37.test.mjs",
  "test/sweep6.test.mjs",
  "test/sweep7.test.mjs",
  "test/sweep9.test.mjs",
  "test/team-sweep-15.test.mjs"
]);

/** @param {string} dir a folder under the repo root, such as test or e2e */
function testFiles(dir) {
  return readdirSync(new URL(`${dir}/`, ROOT), { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() && /\.(test|spec)\.m?js$/.test(entry.name))
    .map((entry) =>
      relative(ROOT_PATH, join(entry.parentPath ?? entry.path, entry.name))
        .split("\\")
        .join("/")
    );
}

test("test files are named after the behaviour they guard, not the sweep or round that wrote them", () => {
  const offenders = [...testFiles("test"), ...testFiles("e2e")].filter(
    (file) => WHEN_NAMED.test(file.split("/").pop()) && !NOT_YET_RENAMED.has(file)
  );
  assert.deepEqual(
    offenders,
    [],
    "Name a test file for what it checks (rank-tracking.test.mjs), not when it was written (sweep38.test.mjs). Put new tests in the behaviour file they belong to."
  );
});

test("the list of files still to rename only shrinks", () => {
  for (const file of NOT_YET_RENAMED) {
    assert.ok(existsSync(new URL(file, ROOT)), `${file} is gone: take it off NOT_YET_RENAMED`);
  }
});
