import assert from "node:assert/strict";
import test from "node:test";
import { localPlan } from "../shared/local-plan.js";
import { buildGrowthPlaybook } from "../shared/playbook-files.js";
import { baselineFromReport, compareBaseline } from "../shared/local-baseline.js";

test("the 90-day local plan runs week by week with a tool for each step, and joins the growth playbook", () => {
  const report = {
    url: "https://plumb.example/",
    localRankGrid: { status: "ready", keywords: [{ keyword: "plumber", summary: { top3: 1, points: 9 } }] },
    serviceCity: { status: "ready", missing: [{ service: "Boiler repair", city: "Bradford" }] },
    pages: [{ url: "https://plumb.example/", ok: true, status: 200, static: { title: "Plumber" } }]
  };
  const plan = localPlan(report);
  assert.equal(plan[0].title, "Save a baseline");
  assert.equal(plan.at(-1).weeks, "Week 12");
  assert.ok(plan.every((step) => step.tool.href.startsWith("https://seofixkit.com/")));
  assert.match(plan.find((step) => step.weeks === "Week 11").detail, /"plumber"/);
  const playbook = buildGrowthPlaybook(report);
  if (playbook) assert.ok(playbook.sections.includes("90-day local plan"));
});

test("a saved baseline compares calls, clicks, grid and AI answers at week 12", () => {
  const savedAt = Date.parse("2026-09-01T10:00:00Z");
  const report = (calls, clicks, top3, named) => ({
    localDepth: {
      performance: {
        days: 28,
        through: "2026-08-28",
        current: { calls: 0, websiteClicks: 0, directions: 0 },
        yearOverYear: { months: "Jun–Aug 2026", current: { calls, websiteClicks: 30, directions: 5 } }
      },
      aiAnswers: { prompts: [{ prompt: "best plumber in Leeds", engine: "ChatGPT", named, rivalsNamed: ["Rival"] }] }
    },
    searchPerformance: {
      ranges: {
        months: [
          { month: "2026-06", clicks },
          { month: "2026-07", clicks },
          { month: "2026-08", clicks }
        ]
      }
    },
    localRankGrid: { status: "ready", keywords: [{ keyword: "plumber", summary: { top3, points: 10 } }] }
  });
  const baseline = baselineFromReport(report(40, 100, 2, false), savedAt);
  assert.equal(baseline.gsc.clicks, 300);
  const later = report(55, 120, 5, true);
  later.searchPerformance.ranges.months = [
    { month: "2026-09", clicks: 120 },
    { month: "2026-10", clicks: 120 },
    { month: "2026-11", clicks: 120 }
  ];
  const result = compareBaseline(baseline, later, Date.parse("2026-12-02T10:00:00Z"));
  assert.equal(result.week, 14);
  assert.equal(result.due, true);
  assert.deepEqual(
    result.rows.map((row) => [row.key, row.before, row.after, row.change]),
    [
      ["calls", 40, 55, 37.5],
      ["websiteClicks", 30, 30, 0],
      ["directions", 5, 5, 0],
      ["gscClicks", 300, 360, 20],
      ["gridTop3", 20, 50, 150],
      ["aiNamed", 0, 1, null]
    ]
  );
});
