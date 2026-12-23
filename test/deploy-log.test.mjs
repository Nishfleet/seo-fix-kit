import assert from "node:assert/strict";
import test from "node:test";
import { redactDeployLog } from "../server/deploy-log.mjs";

const ESC = "\u001b";

test("deploy logs never show a dashboard variable's value, and key-like plain-text ones are named", () => {
  const log = [
    "Total Upload: 1234 KiB / gzip: 300 KiB",
    "▲  The local configuration being used differs from the remote configuration of your Worker set via the Cloudflare Dashboard:",
    "│   {",
    "│     vars: {",
    '│  -    X_BEARER_TOKEN: "fake-bearer-value-1234"',
    `${ESC}[90m│${ESC}[39m  ${ESC}[31m-    SOME_API_KEY: "fake-api-value-5678"${ESC}[39m`,
    '│  -    PLAIN_FLAG: "fake-flag-value"',
    '│       SEOFIXKIT_LAUNCH_DATE: "2026-12-01"',
    "│     }",
    '│  +  compatibility_date: "2026-12-01"',
    "│   }",
    "■  Aborting the upload operation because of conflicts.",
    '│  env.SEOFIXKIT_LAUNCH_DATE   Environment Variable   "fake-table-value"',
    "Uploaded seo-fix-kit (3.1 sec)"
  ].join("\n");
  const { text, flagged } = redactDeployLog(log);
  for (const value of ["fake-bearer-value", "fake-api-value", "fake-flag-value", "fake-table-value", "2026-12-01"])
    assert.ok(!text.includes(value), value);
  assert.match(text, /X_BEARER_TOKEN: <hidden>/);
  assert.match(text, /Total Upload: 1234 KiB/);
  assert.match(text, /Uploaded seo-fix-kit/);
  assert.deepEqual(flagged, ["SOME_API_KEY", "X_BEARER_TOKEN"]);
  assert.deepEqual(redactDeployLog("Uploaded seo-fix-kit (3.1 sec)").flagged, []);
});

test("the CI deploy steps never send cf output straight to the log", async () => {
  const { readFile } = await import("node:fs/promises");
  const workflow = await readFile(new URL("../.github/workflows/ci.yml", import.meta.url), "utf8");
  const cfRuns = workflow
    .split("\n")
    .filter((line) => /npx cf (previews )?deploy|script -qefc "npx cf deploy/.test(line));
  assert.ok(cfRuns.length >= 3);
  for (const line of cfRuns) {
    assert.doesNotMatch(line, /\|\s*tee\b/, line);
    assert.match(line, />\s*"\$RUNNER_TEMP\/[\w.-]+"\s*2>&1/, line);
  }
});

test("a skipped gate on main never skips the production deploy", async () => {
  const { readFile } = await import("node:fs/promises");
  const workflow = await readFile(new URL("../.github/workflows/ci.yml", import.meta.url), "utf8");
  const condition = workflow.split("\n  deploy:\n")[1]?.match(/^ {4}if: (.+)$/m)?.[1] || "";
  // Without a status function GitHub adds success(), which is false when any earlier job was skipped.
  assert.match(condition, /!cancelled\(\)/);
  assert.match(condition, /needs\.check\.result == 'success'/);
  assert.match(condition, /github\.event_name == 'push'/);
});
