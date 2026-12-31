import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import test from "node:test";

/** @description Each CI job's `if` and `needs`, read from the top level of ci.yml's jobs. @returns {Map<string, {when: string, needs: string[]}>} */
function ciJobs() {
  const text = readFileSync(new URL("../.github/workflows/ci.yml", import.meta.url), "utf8");
  const body = text.slice(text.indexOf("\njobs:\n"));
  const jobs = new Map();
  for (const block of body.split(/\n(?= {2}[a-z][\w-]*:\n)/).slice(1)) {
    const name = block.match(/^ {2}([\w-]+):/)[1];
    const when = (block.match(/\n {4}if: (?:>-\n((?: {6}.*\n?)+)|(.*))/) || []).slice(1).join(" ").replace(/\s+/g, " ");
    const needs = (block.match(/\n {4}needs: \[([^\]]*)\]/)?.[1] || "")
      .split(",")
      .map((n) => n.trim())
      .filter(Boolean);
    jobs.set(name, { when: when.trim(), needs });
  }
  return jobs;
}

const STATUS = /always\(\)|!cancelled\(\)|failure\(\)|cancelled\(\)/;

test("a job that needs a job which can be skipped says how to treat skips, or GitHub skips it too", () => {
  const jobs = ciJobs();
  assert.ok(jobs.has("deploy") && jobs.has("check"), [...jobs.keys()].join(" "));
  const canSkip = (name, seen = new Set()) => {
    if (seen.has(name)) return false;
    seen.add(name);
    const job = jobs.get(name);
    return Boolean(job.when && !STATUS.test(job.when)) || job.needs.some((n) => canSkip(n, seen));
  };
  for (const [name, job] of jobs)
    if (job.needs.some((n) => canSkip(n)))
      assert.match(job.when, STATUS, `${name} needs a job that can be skipped but its if has no status check`);
});

test("deploy runs only when every check passed, and a green main run that skipped it fails", () => {
  const jobs = ciJobs();
  const deploy = jobs.get("deploy");
  assert.match(deploy.when, /needs\.check\.result == 'success'/);
  assert.match(deploy.when, /github\.event_name == 'push'/);
  const guard = jobs.get("deploy-ran");
  assert.ok(guard, "the deploy-ran guard job exists");
  assert.deepEqual([...guard.needs].sort(), ["check", "deploy"]);
  assert.match(guard.when, /always\(\)/);
});

test("main skips the gates only when the merge queue passed the same commit, and check and deploy still hold", () => {
  const jobs = ciJobs();
  const lookup = jobs.get("queue-passed");
  assert.ok(lookup, "the queue-passed lookup job exists");
  assert.match(lookup.when, /github\.event_name == 'push'/);
  for (const gate of ["static", "unit", "e2e", "perf"]) {
    const job = jobs.get(gate);
    assert.deepEqual(job.needs, ["queue-passed"], gate);
    assert.match(job.when, /!cancelled\(\)/, gate);
    assert.match(job.when, /needs\.queue-passed\.outputs\.tested != 'true'/, gate);
  }
  const check = jobs.get("check");
  assert.ok(check.needs.includes("queue-passed"));
  const text = readFileSync(new URL("../.github/workflows/ci.yml", import.meta.url), "utf8");
  const lookupScript = text.slice(text.indexOf("\n  queue-passed:\n"), text.indexOf("\n  static:\n"));
  assert.match(lookupScript, /event=merge_group&head_sha=\$SHA&status=success/);
  assert.match(lookupScript, /\|\| found=0/, "a failed lookup runs everything");
  const checkScript = text.slice(text.indexOf("\n  check:\n"), text.indexOf("\n  dependency-review:\n"));
  assert.match(checkScript, /\[ "\$QUEUE_PASSED" = true \] && \[ "\$r" = skipped \]/);
});

test("the watchdog Worker deploys in its own job after the same checks, so a failed watchdog deploy never holds up the site's", () => {
  const jobs = ciJobs();
  const watchdog = jobs.get("deploy-watchdog");
  assert.ok(watchdog, "the deploy-watchdog job exists");
  assert.equal(watchdog.when, jobs.get("deploy").when);
  assert.deepEqual(watchdog.needs, ["check"]);
  for (const [name, job] of jobs) assert.ok(!job.needs.includes("deploy-watchdog"), `${name} must not wait on it`);
  const text = readFileSync(new URL("../.github/workflows/ci.yml", import.meta.url), "utf8");
  const script = text.slice(text.indexOf("\n  deploy-watchdog:\n"), text.indexOf("\n  deploy-ran:\n"));
  assert.match(script, /working-directory: watchdog/);
  assert.match(
    script,
    /deploy-log\.mjs "\$RUNNER_TEMP\/watchdog\.log"/,
    "cf output reaches the public log only through deploy-log"
  );
});

/** @description Runs the check job's script with the given job results and returns whether it passed. */
function checkPasses(env) {
  const text = readFileSync(new URL("../.github/workflows/ci.yml", import.meta.url), "utf8");
  const block = text.slice(text.indexOf("\n  check:\n"), text.indexOf("\n  dependency-review:\n"));
  const script = block
    .slice(block.indexOf("run: |\n") + 8)
    .split("\n")
    .map((line) => line.replace(/^ {10}/, ""))
    .join("\n");
  const base = {
    RESULTS: "success success success",
    CHANGED: "success",
    QUEUE_PASSED: "",
    E2E: "success",
    EVENT: "merge_group"
  };
  try {
    execFileSync("bash", ["-c", script], { env: { PATH: process.env.PATH, ...base, ...env }, stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
}

test("the full e2e suite runs in the merge queue and on main, and a pull request may skip it but not fail it", () => {
  const e2e = ciJobs().get("e2e");
  assert.match(e2e.when, /github\.event_name != 'pull_request'/);
  assert.doesNotMatch(e2e.when, /merge_group/);
  assert.equal(checkPasses({ EVENT: "pull_request", E2E: "skipped" }), true);
  assert.equal(checkPasses({ EVENT: "pull_request", E2E: "failure" }), false);
  assert.equal(checkPasses({ EVENT: "merge_group", E2E: "skipped" }), false);
  assert.equal(checkPasses({ EVENT: "merge_group", E2E: "failure" }), false);
  assert.equal(checkPasses({ EVENT: "push", E2E: "skipped", QUEUE_PASSED: "false" }), false);
  assert.equal(
    checkPasses({ EVENT: "push", E2E: "skipped", QUEUE_PASSED: "true", RESULTS: "skipped skipped skipped" }),
    true
  );
  assert.equal(checkPasses({ EVENT: "pull_request", E2E: "skipped", RESULTS: "success skipped success" }), false);
});

test("only the deploy jobs record a production deployment, so live-lag reads real deploys", () => {
  const folder = new URL("../.github/workflows/", import.meta.url);
  const recording = [];
  for (const file of readdirSync(folder).filter((name) => name.endsWith(".yml"))) {
    const text = readFileSync(new URL(file, folder), "utf8");
    for (const block of text
      .slice(text.indexOf("\njobs:\n"))
      .split(/\n(?= {2}[a-z][\w-]*:\n)/)
      .slice(1)) {
      const production = /\n {4}environment:(?: production\n|\n {6}name: production\n)/.test(block);
      if (production && !block.includes("\n      deployment: false\n")) {
        recording.push(`${file}:${block.match(/^ {2}([\w-]+):/)[1]}`);
      }
    }
  }
  assert.deepEqual(
    recording.filter((job) => !job.startsWith("front-door") && !job.startsWith("pages-edge")),
    ["ci.yml:deploy", "ci.yml:deploy-watchdog"]
  );
});
