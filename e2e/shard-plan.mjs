/**
 * @file Splits the e2e suite into CI shards of about equal running time. Playwright's own `--shard` gives each
 * shard the same number of tests, and our tests take from under a second to over twenty, so shards finished
 * minutes apart and the slowest held up every merge.
 * `node e2e/shard-plan.mjs <shard> <total>` prints that shard's tests in the `--test-list` form, packed longest
 * first onto the least loaded shard using e2e/test-times.json. A test with no recorded time counts as the median.
 * `node e2e/shard-plan.mjs --record <report.json>...` writes the times from `--reporter=json` runs into that file.
 */
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const TIMES_FILE = new URL("./test-times.json", import.meta.url);

/**
 * Every test in a `playwright test --list --reporter=json` report (or a run's report), with its id and, from a run,
 * the time its passing attempt took (0 for a test the run skipped, such as a desktop-only test on mobile).
 * @param {{ suites?: object[] }} report
 * @returns {{ id: string, ms: number | null }[]}
 */
export function reportTests(report) {
  const found = [];
  const walk = (suite, titles) => {
    const path = suite.title && !suite.title.endsWith(".spec.mjs") ? [...titles, suite.title] : titles;
    for (const spec of suite.specs || [])
      for (const test of spec.tests || []) {
        const named = [...path, spec.title].find((title) => title.includes("›"));
        if (named)
          throw new Error(`"${named}" (${spec.file}): a test title can't contain "›", the --test-list separator`);
        const results = (test.results || []).filter((result) => result.status === "passed");
        found.push({
          id: [`[${test.projectName}]`, spec.file, ...path, spec.title].join(" › "),
          ms: results.length
            ? results[results.length - 1].duration
            : (test.results || []).some((result) => result.status === "skipped")
              ? 0
              : null
        });
      }
    for (const child of suite.suites || []) walk(child, path);
  };
  for (const suite of report.suites || []) walk(suite, []);
  return found;
}

/**
 * Packs tests onto shards, longest first onto the least loaded shard (ties: the lower shard), so every shard gets
 * about the same total time. Deterministic, so every CI shard computes the same plan and each test runs once.
 * @param {string[]} ids every test, as `reportTests` names them
 * @param {Record<string, number>} times recorded milliseconds by id
 * @param {number} total number of shards
 * @returns {{ ids: string[], ms: number }[]}
 */
export function planShards(ids, times, total) {
  const known = ids
    .map((id) => times[id])
    .filter((ms) => Number.isFinite(ms))
    .sort((a, b) => a - b);
  const median = known.length ? known[Math.floor(known.length / 2)] : 1000;
  const shards = Array.from({ length: total }, () => ({ ids: [], ms: 0 }));
  const weighed = [...new Set(ids)].map((id) => ({ id, ms: Number.isFinite(times[id]) ? times[id] : median }));
  weighed.sort((a, b) => b.ms - a.ms || a.id.localeCompare(b.id));
  for (const test of weighed) {
    const lightest = shards.reduce((best, shard, index) => (shard.ms < shards[best].ms ? index : best), 0);
    shards[lightest].ids.push(test.id);
    shards[lightest].ms += test.ms;
  }
  for (const shard of shards) shard.ids.sort();
  return shards;
}

/**
 * Merges the passing times of one or more runs into the recorded times; tests that no longer exist are dropped.
 * @param {Record<string, number>} times @param {{ id: string, ms: number | null }[]} measured
 * @returns {Record<string, number>}
 */
export function recordTimes(times, measured) {
  const next = {};
  const seen = new Set(measured.map(({ id }) => id));
  for (const [id, ms] of Object.entries(times)) if (seen.has(id)) next[id] = ms;
  for (const { id, ms } of measured) if (ms !== null) next[id] = Math.max(100, Math.round(ms / 100) * 100);
  return Object.fromEntries(Object.entries(next).sort(([a], [b]) => a.localeCompare(b)));
}

const readTimes = () => JSON.parse(readFileSync(TIMES_FILE, "utf8"));

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  if (args[0] === "--record") {
    const measured = args.slice(1).flatMap((file) => reportTests(JSON.parse(readFileSync(file, "utf8"))));
    const times = recordTimes(readTimes(), measured);
    writeFileSync(TIMES_FILE, `${JSON.stringify(times, null, 2)}\n`);
    console.log(`Recorded ${Object.keys(times).length} test times in e2e/test-times.json`);
  } else {
    const [shard, total] = args.map(Number);
    if (!(shard >= 1 && shard <= total)) throw new Error("Usage: node e2e/shard-plan.mjs <shard> <total>");
    const listing = execFileSync("npx", ["playwright", "test", "--list", "--reporter=json"], {
      encoding: "utf8",
      maxBuffer: 64 * 1024 * 1024
    });
    const ids = reportTests(JSON.parse(listing)).map(({ id }) => id);
    const times = readTimes();
    const plan = planShards(ids, times, total);
    const unknown = ids.filter((id) => !Number.isFinite(times[id])).length;
    process.stderr.write(
      `Shard ${shard}/${total}: ${plan[shard - 1].ids.length} of ${ids.length} tests, about ${Math.round(plan[shard - 1].ms / 1000)} s of test time (shards: ${plan.map((item) => Math.round(item.ms / 1000)).join(", ")} s); ${unknown} with no recorded time\n`
    );
    if (unknown > ids.length / 10)
      process.stderr.write(
        `::warning title=Stale e2e test times::${unknown} of ${ids.length} tests have no recorded time, so shards are uneven. Refresh e2e/test-times.json from a merge queue run's e2e-times artifacts with --record.\n`
      );
    process.stdout.write(`${plan[shard - 1].ids.join("\n")}\n`);
  }
}
