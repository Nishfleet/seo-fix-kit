import assert from "node:assert/strict";
import test from "node:test";
import { tagHistory } from "../shared/serp-insights.js";
import { performanceRanges, summarizePerformance } from "../shared/gbp-performance.js";
import { serviceCityAudit } from "../shared/local-offers.js";
import { authorityTarget, authorityTargetFindings } from "../shared/authority-target.js";
import { prospectKind } from "../shared/link-opportunities.js";
import { localPlan } from "../shared/local-plan.js";
import { buildGrowthPlaybook } from "../shared/playbook-files.js";
import { baselineFromReport, compareBaseline } from "../shared/local-baseline.js";

test("tag history gives each group's weekly position, top 3, top 10 and share from stored checks", () => {
  const row = (keyword, checkedAt, position) => ({ keyword, checkedAt, position, results: [] });
  const history = [
    row("emergency plumber", "2026-11-30T09:00:00Z", 8),
    row("boiler repair", "2026-11-30T09:00:00Z", 0),
    row("emergency plumber", "2026-12-07T09:00:00Z", 3),
    row("boiler repair", "2026-12-07T09:00:00Z", 9)
  ];
  const tags = [
    { keyword: "emergency plumber", tag: "Emergency" },
    { keyword: "boiler repair", tag: "Emergency" }
  ];
  const [group] = tagHistory(history, tags, { domain: "plumb.example" });
  assert.equal(group.tag, "Emergency");
  assert.deepEqual(
    group.points.map((point) => [point.week, point.top3, point.top10, point.averagePosition]),
    [
      ["2026-11-30", 0, 1, 8],
      ["2026-12-07", 1, 2, 6]
    ]
  );
});

test("Business Profile performance compares the last three full months with the same months a year before", () => {
  const ranges = performanceRanges(Date.parse("2026-12-06T12:00:00Z"));
  const point = (year, month, value) => ({ date: { year, month, day: 10 }, value: String(value) });
  const series = {
    multiDailyMetricTimeSeries: [
      {
        dailyMetricTimeSeries: [
          {
            dailyMetric: "CALL_CLICKS",
            timeSeries: { datedValues: [point(2026, 10, 11), point(2025, 10, 8), point(2025, 6, 99)] }
          },
          { dailyMetric: "WEBSITE_CLICKS", timeSeries: { datedValues: [point(2026, 9, 20), point(2025, 9, 25)] } }
        ]
      }
    ]
  };
  const { yearOverYear } = summarizePerformance(series, null, ranges);
  assert.equal(yearOverYear.months, "Sep–Nov 2026");
  assert.equal(yearOverYear.priorMonths, "Sep–Nov 2025");
  assert.deepEqual(yearOverYear.current, { calls: 11, websiteClicks: 20, directions: 0 });
  assert.deepEqual(yearOverYear.previous, { calls: 8, websiteClicks: 25, directions: 0 });
  assert.equal(yearOverYear.change.calls, 37.5);
});

test("service-in-town pages are checked for both names, ranges, local proof and a soft offer; missing pairs get questions", () => {
  const listing = {
    title: "Leeds Plumbing",
    storefrontAddress: { addressLines: ["12 Kirkgate"], locality: "Leeds" },
    serviceArea: { places: { placeInfos: [{ placeName: "Bradford, UK" }] } },
    categories: { primaryCategory: { displayName: "Plumber" } }
  };
  const page = {
    url: "https://plumb.example/services/boiler-repair-leeds/",
    static: {
      title: "Boiler repair in Leeds",
      h1s: ["Boiler repair in Leeds"],
      leadText: "Fast boiler repair across Leeds.",
      bodyText: "Fast boiler repair across Leeds. Most jobs cost £80–£250 and take 1-3 hours. Visit us at 12 Kirkgate.",
      links: []
    }
  };
  const audit = serviceCityAudit({ listing, host: "plumb.example", pages: [page] });
  assert.deepEqual(audit.cities, ["Leeds", "Bradford"]);
  const [checked] = audit.pages;
  assert.deepEqual(checked.gaps, ["no review from a customer in Leeds", "no next step for visitors not ready to call"]);
  assert.ok(audit.missing.some((row) => row.service === "Boiler repair" && row.city === "Bradford"));
  assert.match(audit.missing[0].questions[0], /How much does .* cost in/);
  assert.equal(audit.findings.length, 2);
});

test("authority target is the median of top 3 organic and map rivals, and local prospects come first", () => {
  const rankTracking = {
    status: "ready",
    domain: "plumb.example",
    ownAuthority: 20,
    keywords: [
      {
        keyword: "plumber leeds",
        top: [
          { domain: "a.example", authority: 30 },
          { domain: "plumb.example", authority: 20 },
          { domain: "b.example", authority: 40 },
          { domain: "c.example", authority: 50 }
        ]
      }
    ]
  };
  const grid = { status: "ready", rivals: [{ name: "Rival", authority: 36 }] };
  const target = authorityTarget({ rankTracking, grid });
  assert.equal(target.organicMedian, 40);
  assert.equal(target.mapMedian, 36);
  assert.equal(target.target, 38);
  assert.equal(target.gap, 18);
  assert.match(authorityTargetFindings(target)[0].title, /18 points below/);
  assert.equal(prospectKind("leedsrugbyclub.co.uk", ["Leeds"]), "local sponsorship");
  assert.equal(prospectKind("leedsnews.com", ["Leeds"]), "local press");
  assert.equal(prospectKind("plumbingforum.com", ["Leeds"], true), "niche");
  assert.equal(prospectKind("bigsite.com", ["Leeds"]), "");
});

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
