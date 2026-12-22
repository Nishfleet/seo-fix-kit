import assert from "node:assert/strict";
import test from "node:test";
import { openPatterns, reportSteps } from "../shared/report-steps.js";

const finding = (title, severity = "warning") => ({ title, severity });

test("open problems count patterns, not pages", () => {
  const report = {
    findings: [
      finding("Missing meta description on /a"),
      finding("Missing meta description on /b"),
      finding("Canonical points to staging on /c", "critical"),
      finding("HTTPS works", "good")
    ]
  };
  const patterns = openPatterns(report);
  assert.equal(patterns.size, 2);
  assert.deepEqual(
    [...patterns.values()].map((item) => item.title),
    ["Missing meta description", "Canonical points to staging"]
  );
});

test("each check lists what was fixed and what is new since the one before", () => {
  const steps = reportSteps([
    { id: "a", createdAt: "2026-12-01", score: 40, report: { findings: [finding("Old on /x"), finding("Kept")] } },
    { id: "b", createdAt: "2026-12-08", score: 47, report: { findings: [finding("Kept"), finding("Fresh on /y")] } }
  ]);
  assert.equal(steps[0].fixedCount, null);
  assert.equal(steps[0].change, null);
  assert.equal(steps[0].open, 2);
  assert.equal(steps[1].change, 7);
  assert.equal(steps[1].fixedCount, 1);
  assert.equal(steps[1].newCount, 1);
  assert.equal(steps[1].open, 2);
  assert.equal(steps[1].fixed[0].title, "Old");
  assert.equal(steps[1].new[0].title, "Fresh");
});
