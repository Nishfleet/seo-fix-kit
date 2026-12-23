import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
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
