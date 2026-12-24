import assert from "node:assert/strict";
import test from "node:test";
import { teaserSummary } from "../shared/report-teaser.js";

test("locked problems group the same problem across pages, so the count matches the unlocked list", () => {
  const summary = teaserSummary({
    findings: [
      { id: "a", severity: "critical", title: "Missing meta description on home", pageUrl: "https://a.example/" },
      {
        id: "b",
        severity: "critical",
        title: "Missing meta description on /pricing",
        pageUrl: "https://a.example/pricing"
      },
      { id: "c", severity: "critical", title: "Missing H1 on /pricing", pageUrl: "https://a.example/pricing" },
      { id: "d", severity: "notice", title: "Apple touch icon missing on home", pageUrl: "https://a.example/" }
    ],
    repairPlan: [
      { title: "Missing meta description on home", scoreGain: 16 },
      { title: "Missing H1 on /pricing", scoreGain: 12 }
    ]
  });
  assert.equal(summary.total, 4);
  assert.equal(summary.problems.length, 3);
  assert.deepEqual(
    summary.problems.map(({ severity, pages, scoreGain }) => [severity, pages, scoreGain]),
    [
      ["critical", 2, 16],
      ["critical", 1, 12],
      ["notice", 1, 1]
    ]
  );
});
