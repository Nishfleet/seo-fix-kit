import assert from "node:assert/strict";
import { test } from "node:test";
import { homeTitle, sinceLastCheck, weeklyAverage } from "../src/lib/home-summary.js";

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

test("the title says whether scores rose, fell or held", () => {
  assert.equal(
    homeTitle({ now: 74, before: 70, sites: 2, since: "1 Dec" }),
    "Your average score is up 4 points since 1 Dec"
  );
  assert.equal(homeTitle({ now: 69, before: 70, sites: 1, since: "1 Dec" }), "Your score fell 1 point since 1 Dec");
  assert.equal(homeTitle({ now: 70, before: 70, sites: 1, since: "1 Dec" }), "Your score held at 70 since 1 Dec");
  assert.equal(homeTitle({ now: 72, before: null, sites: 1, since: "" }), "Your score is 72 after the first check");
});
