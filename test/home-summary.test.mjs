import assert from "node:assert/strict";
import { test } from "node:test";
import {
  checkCount,
  fallingSites,
  fixNextFrom,
  homeTitle,
  lastCheckFigure,
  nextCheckLine,
  periodPhrase,
  scoreSeries,
  sinceLastCheck,
  weeklyAverage
} from "../src/lib/home-summary.js";

const NOW = Date.parse("2026-12-22T12:00:00Z");
const day = (n) => new Date(NOW - n * 86400000).toISOString();
const SITES = [
  {
    host: "a.example",
    points: [
      { score: 58, issues: 20, createdAt: day(21) },
      { score: 64, issues: 15, createdAt: day(14) },
      { score: 72, issues: 9, createdAt: day(0) }
    ]
  },
  {
    host: "b.example",
    points: [
      { score: 80, issues: 4, createdAt: day(10) },
      { score: 76, issues: 7, createdAt: day(1) }
    ]
  }
];

test("weekly average carries each site's latest score forward", () => {
  const series = weeklyAverage(SITES, { weeks: 4, now: NOW });
  assert.equal(series.at(-1).value, 74);
  assert.equal(series[0].value, 58);
  assert.ok(series.every((point, index) => index === 0 || point.at > series[index - 1].at));
});

test("the previous period is empty when there was no data", () => {
  assert.deepEqual(weeklyAverage(SITES, { weeks: 4, now: NOW, offsetWeeks: 4 }), []);
});

test("since the last check lists falls first", () => {
  const changes = sinceLastCheck(SITES);
  assert.deepEqual(
    changes.map((change) => [change.host, change.score, change.problems]),
    [
      ["b.example", -4, 3],
      ["a.example", 8, -6]
    ]
  );
});

test("the title names a site that fell and why, leaving the figures to the score, the rows and the side card", () => {
  const base = { now: 74, before: 70, checks: 3, sites: 4, period: "over 12 weeks", recent: true, problems: 34 };
  assert.deepEqual(homeTitle({ ...base, falling: [{ host: "orbit.example", drop: 5 }] }), {
    lead: "orbit.example fell at the last check.",
    rest: ""
  });
  assert.equal(
    homeTitle({
      ...base,
      falling: [{ host: "orbit.example", drop: 5 }],
      reasonFor: (host) => (host === "orbit.example" ? "Product schema has no price on 178 pages." : "")
    }).rest,
    "Product schema has no price on 178 pages."
  );
  assert.deepEqual(
    homeTitle({
      ...base,
      falling: [
        { host: "orbit.example", drop: 1 },
        { host: "b.example", drop: 1 }
      ]
    }).rest,
    "1 other site fell too."
  );
  assert.equal(
    homeTitle({
      ...base,
      falling: [
        { host: "orbit.example", drop: 5 },
        { host: "b.example", drop: 1 }
      ]
    }).lead,
    "orbit.example fell most at the last check."
  );
  assert.deepEqual(homeTitle({ ...base, falling: [] }), {
    lead: "Scores are up 4 points over 12 weeks.",
    rest: "4 sites, 34 to fix."
  });
  assert.equal(homeTitle({ ...base, now: 70, sites: 1, falling: [] }).lead, "Your score held at 70 over 12 weeks.");
  assert.deepEqual(homeTitle({ ...base, before: null, checks: 1, sites: 1, falling: [] }), {
    lead: "Your first check is done.",
    rest: "Score 74, 34 to fix."
  });
});

test("falling sites compare the last two checks", () => {
  assert.deepEqual(fallingSites(SITES), [{ host: "b.example", drop: 4 }]);
  assert.deepEqual(fallingSites([{ host: "c.example", scoreNow: 60, scorePrev: 62 }]), [
    { host: "c.example", drop: 2 }
  ]);
});

test("the next check is said once when every site shares the day", () => {
  const day = (value) => value.slice(0, 10);
  const sites = [
    { host: "a.example", nextCheckAt: "2026-12-29T09:00:00Z" },
    { host: "b.example", nextCheckAt: "2026-12-29T10:00:00Z" }
  ];
  assert.equal(nextCheckLine(sites, day), "Next check 2026-12-29 for all sites");
  assert.equal(
    nextCheckLine([{ host: "c.example", nextCheckAt: "2026-12-24T09:00:00Z" }, ...sites], day),
    "Next check 2026-12-24 for c.example, then 2026-12-29"
  );
  assert.equal(nextCheckLine([{ host: "a.example" }], day), "");
});

const TWO_CHECKS_ONE_WEEK = [
  {
    host: "seofixkit.example",
    scorePrev: 75,
    scoreNow: 73,
    points: [
      { score: 75, issues: 6, createdAt: day(1) },
      { score: 73, issues: 9, createdAt: day(0) }
    ]
  }
];

test("a site checked twice in one week is never called a first check", () => {
  assert.equal(checkCount(TWO_CHECKS_ONE_WEEK), 2);
  assert.equal(checkCount([]), 0);
  assert.equal(weeklyAverage(TWO_CHECKS_ONE_WEEK, { weeks: 12, now: NOW }).length, 1);
  const series = scoreSeries(TWO_CHECKS_ONE_WEEK, { weeks: 12, now: NOW });
  assert.deepEqual(
    series.map((point) => point.value),
    [75, 73]
  );
  const title = homeTitle({
    now: series.at(-1).value,
    before: series[0].value,
    checks: checkCount(TWO_CHECKS_ONE_WEEK),
    sites: 1,
    period: "over 12 weeks",
    recent: true,
    problems: 9,
    falling: fallingSites(TWO_CHECKS_ONE_WEEK)
  });
  assert.notEqual(title.lead, "Your first check is done.");
  assert.equal(title.lead, "seofixkit.example fell at the last check.");
  assert.equal(
    homeTitle({
      now: 73,
      before: null,
      checks: 2,
      sites: 1,
      period: "over 12 weeks",
      recent: true,
      problems: 9,
      falling: []
    }).lead,
    "Score 73."
  );
});

test("the score series keeps the weekly average once checks span weeks", () => {
  assert.deepEqual(scoreSeries(SITES, { weeks: 4, now: NOW }), weeklyAverage(SITES, { weeks: 4, now: NOW }));
  const one = [{ host: "a.example", points: [{ score: 60, createdAt: day(0) }] }];
  assert.equal(scoreSeries(one, { weeks: 12, now: NOW }).length, 1);
});

test("Fix next follows each site's newest report and ignores repair items for that site", () => {
  const sites = [
    {
      host: "seofixkit.example",
      reportPath: "/beta/reports/new",
      fixNext: [
        { title: "Slow rendered load", severity: "warning", issueId: "a", points: 10 },
        { title: "Accessibility barriers", severity: "warning", issueId: "b", points: 6 }
      ]
    },
    { host: "other.example", reportPath: "/beta/reports/other", fixNext: null }
  ];
  const fallback = [
    {
      item: { id: "old", title: "Faceted URLs crawlable", targetHost: "www.seofixkit.example" },
      count: 1,
      hosts: ["www.seofixkit.example"]
    },
    { item: { id: "kept", title: "Missing title", targetHost: "other.example" }, count: 1, hosts: ["other.example"] }
  ];
  const fixes = fixNextFrom(sites, fallback);
  assert.deepEqual(
    fixes.map((fix) => [fix.item.title, fix.rank ?? null]),
    [
      ["Slow rendered load", 0],
      ["Accessibility barriers", 1],
      ["Missing title", null]
    ]
  );
  assert.equal(fixes[0].item.reportPath, "/beta/reports/new");
  assert.deepEqual(fixNextFrom([{ host: "seofixkit.example", fixNext: [] }], fallback.slice(0, 1)), []);
});

test("the weekly chart ends on the newest check, not today", () => {
  const sites = [
    { host: "a.example", points: [0, 7, 14, 21].map((n, i) => ({ score: 60 + i, createdAt: day(n + 1) })).reverse() }
  ];
  const series = weeklyAverage(sites, { weeks: 4, now: NOW });
  assert.equal(series.at(-1).at, Date.parse(day(1)));
  assert.equal(series.at(-1).value, 60);
  assert.equal(series.length, 4);
});

test("the period never claims more weeks than the checks behind it", () => {
  const dayOf = (value) => new Date(value).toISOString().slice(0, 10);
  const oneWeek = [{ at: NOW - 7 * 86400000 }, { at: NOW }];
  assert.equal(periodPhrase(oneWeek, 12, dayOf), "since 2026-12-15");
  const twelveWeeks = [{ at: NOW - 84 * 86400000 }, { at: NOW }];
  assert.equal(periodPhrase(twelveWeeks, 12, dayOf), "over 12 weeks");
  assert.equal(periodPhrase(twelveWeeks, 4, dayOf), "over 4 weeks");
  assert.equal(periodPhrase([{ at: NOW - 364 * 86400000 }, { at: NOW }], 52, dayOf), "over the year");
  assert.equal(periodPhrase([{ at: NOW }], 12, dayOf), "");
});

test("a figure that did not move since the last check reads Same as the last check with no change beside it", () => {
  assert.deepEqual(lastCheckFigure(0, { first: "problems", since: "problems, since the last check" }), {
    change: "",
    note: "Same as the last check"
  });
  assert.deepEqual(lastCheckFigure(3, { first: "problems", since: "problems, since the last check" }), {
    change: "+3",
    note: "problems, since the last check"
  });
  assert.deepEqual(lastCheckFigure(-4, { first: "first check" }), { change: "−4", note: "since the last check" });
  assert.deepEqual(lastCheckFigure(null, { first: "first check" }), { change: "", note: "first check" });
});
