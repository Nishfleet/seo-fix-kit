import assert from "node:assert/strict";
import { test } from "node:test";
import fc from "fast-check";
import { rankTrend, trendWithin } from "../shared/rank-trend.js";
import { rankingsSection } from "../shared/white-label-report.js";

const keywords = [
  {
    keyword: "crm",
    history: [
      ["2026-11-01", 4],
      ["2026-11-08", 1],
      ["2026-11-15", 2]
    ]
  },
  {
    keyword: "crm pricing",
    history: [
      ["2026-11-08", 0],
      ["2026-11-15", 15]
    ]
  }
];

test("the ranking trend carries each keyword forward and counts unranked as past the deepest position seen", () => {
  const points = rankTrend(keywords);
  assert.deepEqual(
    points.map((point) => [
      point.day,
      point.checked,
      point.visibility,
      point.average,
      point.top3,
      point.top10,
      point.top20
    ]),
    [
      ["2026-11-01", 1, 25, 4, 0, 1, 1],
      ["2026-11-08", 2, 50, 8.5, 1, 1, 1],
      ["2026-11-15", 2, 26.8, 8.5, 1, 1, 2]
    ]
  );
  const within = trendWithin(points, 10, Date.parse("2026-11-15T12:00:00Z"));
  assert.deepEqual(
    within.map((point) => [point.day, point.visibility]),
    [
      ["2026-11-05", 25],
      ["2026-11-08", 50],
      ["2026-11-15", 26.8]
    ],
    "the range starts at its left edge with the value then"
  );
});

test("property: every trend point stays in range", () => {
  const day = fc.integer({ min: 1, max: 28 }).map((n) => `2026-11-${String(n).padStart(2, "0")}`);
  const history = fc
    .uniqueArray(fc.tuple(day, fc.integer({ min: 0, max: 100 })), { selector: ([d]) => d, maxLength: 8 })
    .map((rows) => rows.sort(([a], [b]) => a.localeCompare(b)));
  fc.assert(
    fc.property(fc.array(history, { maxLength: 6 }), (histories) => {
      const points = rankTrend(histories.map((rows, index) => ({ keyword: `k${index}`, history: rows })));
      for (const point of points) {
        assert.ok(point.visibility >= 0 && point.visibility <= 100);
        assert.ok(point.average >= 1 && point.average <= 101);
        assert.ok(point.top3 <= point.top10 && point.top10 <= point.top20 && point.top20 <= point.checked);
      }
    })
  );
});

test("the client report draws the visibility trend above the rankings table", () => {
  const html = rankingsSection({ status: "ready", summary: { top10: 1, tracked: 2 }, keywords });
  assert.match(html, /<svg class="ai-trend"[^>]*aria-label="Visibility 25% on 2026-11-01, 26.8% on 2026-11-15"/);
  assert.ok(html.indexOf("<svg") < html.indexOf("<table>"));
  assert.doesNotMatch(rankingsSection({ status: "ready", keywords: [{ keyword: "x", position: 3 }] }), /<svg/);
});
