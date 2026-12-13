import assert from "node:assert/strict";
import { test } from "node:test";
import { CASES } from "./fix-eval/cases.mjs";
import { runFixEval, summarize } from "./fix-eval/harness.mjs";

const FAMILIES = [
  "html",
  "next-app",
  "next-pages",
  "nuxt",
  "sveltekit",
  "astro",
  "remix",
  "react-router",
  "vite-spa",
  "wordpress"
];

const KNOWN_SHORTFALLS = [
  "vite-spa: content only rendered by JavaScript",
  "vite-spa: missing meta description on a client-side route"
];

test("the fix eval has at least 3 defect fixtures per framework family", () => {
  for (const family of FAMILIES)
    assert.ok(CASES.filter((item) => item.framework === family).length >= 3, `${family} has 3 or more cases`);
});

test("fix eval: every fixture shows its defect, and the audit, fix and re-audit run without errors", async () => {
  const results = await runFixEval(CASES);
  const broken = results.filter((row) => row.status === "invalid" || row.status === "error");
  assert.deepEqual(broken, [], "every fixture reproduces its defect and runs end to end");
  const summary = summarize(results);
  assert.equal(summary.total, CASES.length);
  const failing = results
    .filter((row) => row.status !== "pass")
    .map((row) => `${row.framework}: ${row.name}`)
    .sort();
  assert.deepEqual(failing, KNOWN_SHORTFALLS, "only the known shortfalls fail; fix one and drop it from the list");
});
