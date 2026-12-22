import assert from "node:assert/strict";
import { test } from "node:test";
import { fallingSites, homeTitle, nextCheckLine, sinceLastCheck, weeklyAverage } from "../src/lib/home-summary.js";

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

test("the title leads with a site that fell, with the average in the rest", () => {
  const base = { now: 74, before: 70, sites: 4, period: "over 12 weeks", recent: true, problems: 34 };
  assert.deepEqual(homeTitle({ ...base, falling: [{ host: "orbit.example", drop: 5 }] }), {
    lead: "orbit.example fell 5 points this week.",
    rest: "Average up 4 points over 12 weeks."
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
    "1 other site fell too. Average up 4 points over 12 weeks."
  );
  assert.deepEqual(homeTitle({ ...base, falling: [] }), {
    lead: "Scores are up 4 points over 12 weeks.",
    rest: "4 sites, 34 to fix."
  });
  assert.equal(homeTitle({ ...base, now: 70, sites: 1, falling: [] }).lead, "Your score held at 70 over 12 weeks.");
  assert.deepEqual(homeTitle({ ...base, before: null, sites: 1, falling: [] }), {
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
