/**
 * @file Picks the e2e tests a pull request adds or changes, so CI can repeat them before they merge.
 * `node e2e/changed-tests.mjs <base-ref>` prints one `file:line` per changed test, the form `playwright test` takes.
 * A test is changed when a line from its `test(` call up to the next test in the file changed; a changed line
 * above the first test (imports, helpers) counts for every test in that file.
 */
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

/**
 * Line numbers on the new side of a `git diff -U0`, by file.
 * @param {string} diff
 * @returns {Map<string, number[]>}
 */
export function changedLines(diff) {
  const files = new Map();
  let current = null;
  for (const line of diff.split("\n")) {
    const file = /^\+\+\+ b\/(.+)$/.exec(line);
    if (file) {
      current = file[1];
      files.set(current, []);
      continue;
    }
    if (line.startsWith("+++ ")) current = null;
    const hunk = /^@@ -\d+(?:,\d+)? \+(\d+)(?:,(\d+))? @@/.exec(line);
    if (!hunk || !current) continue;
    const start = Number(hunk[1]);
    const count = hunk[2] === undefined ? 1 : Number(hunk[2]);
    for (let offset = 0; offset < count; offset += 1) files.get(current).push(start + offset);
  }
  return files;
}

/**
 * Every test in a `playwright test --list --reporter=json` report, as `{ file, line }`.
 * @param {{ suites?: object[] }} report
 * @returns {{ file: string, line: number }[]}
 */
export function listedTests(report) {
  const found = [];
  const walk = (suite) => {
    for (const spec of suite.specs || []) found.push({ file: spec.file, line: spec.line });
    for (const child of suite.suites || []) walk(child);
  };
  for (const suite of report.suites || []) walk(suite);
  return found;
}

/**
 * The tests whose block holds a changed line, as `e2e/<file>:<line>`.
 * @param {{ file: string, line: number }[]} tests file is relative to e2e/
 * @param {Map<string, number[]>} lines keys are repo paths
 * @returns {string[]}
 */
export function changedTests(tests, lines) {
  const picked = new Set();
  const byFile = Map.groupBy(tests, ({ file }) => file);
  for (const [file, specs] of byFile) {
    const changed = lines.get(`e2e/${file}`);
    if (!changed?.length) continue;
    const starts = [...new Set(specs.map(({ line }) => line))].sort((a, b) => a - b);
    for (const line of changed) {
      const owner = starts.findLast((start) => start <= line);
      for (const start of owner === undefined ? starts : [owner]) picked.add(`e2e/${file}:${start}`);
    }
  }
  return [...picked].sort();
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const base = process.argv[2] || "origin/main";
  const diff = execFileSync("git", ["diff", "-U0", "--diff-filter=AM", `${base}...HEAD`, "--", "e2e/*.spec.mjs"], {
    encoding: "utf8"
  });
  const lines = changedLines(diff);
  if (lines.size) {
    const report = JSON.parse(
      execFileSync("npx", ["playwright", "test", "--list", "--reporter=json", ...lines.keys()], {
        encoding: "utf8",
        maxBuffer: 64 * 1024 * 1024
      })
    );
    for (const test of changedTests(listedTests(report), lines)) console.log(test);
  }
}
