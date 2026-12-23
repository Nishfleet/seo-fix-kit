import assert from "node:assert/strict";
import { test } from "node:test";
import { scoreBreakdown, scoreFindings } from "../shared/fix-patterns.js";
import { withScoreGains } from "../shared/audit-engine.js";

const distinct = (count, severity, label = severity) =>
  Array.from({ length: count }, (_item, index) => ({ title: `${label} problem ${index + 1}`, severity }));

test("20 distinct warnings or 100 distinct notices no longer take a score to 0", () => {
  assert.equal(scoreFindings(distinct(20, "warning")), 70);
  assert.equal(scoreFindings(distinct(100, "notice")), 90);
  assert.equal(scoreFindings([...distinct(20, "warning"), ...distinct(100, "notice")]), 60);
  assert.equal(scoreBreakdown(distinct(20, "warning")).method, "deduped-template-penalty-v2");
});

test("a site with only warnings and notices never scores below 60, however many there are", () => {
  for (const [warnings, notices] of [
    [0, 500],
    [500, 0],
    [200, 200],
    [7, 11]
  ]) {
    assert.ok(scoreFindings([...distinct(warnings, "warning"), ...distinct(notices, "notice")]) >= 60);
  }
});

test("one critical problem still costs 12 points, also on a site already full of minor problems", () => {
  assert.equal(scoreFindings(distinct(1, "critical")), 88);
  const minor = [...distinct(20, "warning"), ...distinct(100, "notice")];
  assert.equal(scoreFindings(minor) - scoreFindings([...minor, ...distinct(1, "critical")]), 12);
  assert.equal(scoreFindings(distinct(9, "critical")), 0);
});

test("fixing a critical problem on a site full of minor problems shows its whole gain", () => {
  const findings = [...distinct(20, "warning"), ...distinct(100, "notice"), ...distinct(1, "critical")];
  const [critical] = withScoreGains([{ title: "critical problem 1" }], findings);
  assert.equal(critical.scoreGain, 12);
});
