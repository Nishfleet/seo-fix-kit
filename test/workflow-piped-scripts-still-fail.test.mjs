import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import test from "node:test";

const DIR = new URL("../.github/workflows/", import.meta.url);

test("a workflow that pipes a script's output still fails when the script fails", () => {
  for (const name of readdirSync(DIR).filter((file) => file.endsWith(".yml"))) {
    const yaml = readFileSync(new URL(name, DIR), "utf8");
    const piped = yaml
      .split("\n")
      .filter((line) => /^\s*(?:- run:\s*|run:\s*)?(node|npx|npm)\b[^|#]*\|\s*(tee|grep|head|jq)\b/.test(line));
    if (!piped.length) continue;
    assert.match(
      yaml,
      /shell:\s*bash\b|set -[a-z]*o pipefail/,
      `${name} pipes "${piped[0].trim()}" without pipefail, so a failing script would pass`
    );
  }
});
