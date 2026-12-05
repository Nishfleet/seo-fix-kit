import assert from "node:assert/strict";
import test from "node:test";
import {
  HISTORY_POINTS,
  keywordHistories,
  positionChange,
  previousPosition,
  rangeComparison
} from "../shared/rank-history.js";

const DAY = 86_400_000;
const now = Date.UTC(2026, 11, 5);
const iso = (daysAgo) => new Date(now - daysAgo * DAY).toISOString();

test("keyword histories keep one point per day, oldest first, capped", () => {
  const rows = [];
  for (let day = 400; day >= 0; day -= 1)
    rows.push({ keyword: "Blue Widgets", checked_at: iso(day), position: (day % 15) + 1 });
  rows.push({ keyword: "blue widgets", checked_at: iso(0).replace("T00", "T09"), position: 4 });
  rows.push({ keyword: "other", checked_at: iso(1), position: 2 });
  const histories = keywordHistories(rows, ["blue widgets"]);
  assert.deepEqual([...histories.keys()], ["blue widgets"]);
  const history = histories.get("blue widgets");
  assert.equal(history.length, HISTORY_POINTS);
  for (let index = 1; index < history.length; index += 1) assert.ok(history[index - 1][0] < history[index][0]);
  assert.equal(history.at(-1)[1], 4);
  assert.equal(previousPosition(history), history.at(-2)[1]);
  const today = iso(0).slice(0, 10);
  assert.equal(previousPosition(history, today), history.at(-2)[1], "with today's check stored");
  assert.equal(previousPosition(history.slice(0, -1), today), history.at(-2)[1], "before today's check is stored");
  const shuffled = keywordHistories([...rows].reverse(), ["blue widgets"]).get("blue widgets");
  assert.deepEqual(shuffled, history, "row order does not change the history");
});

test("position change reads up as good and handles entering or leaving the results", () => {
  assert.equal(positionChange(3, 8), 5);
  assert.equal(positionChange(8, 3), -5);
  assert.equal(positionChange(4, 0), "new");
  assert.equal(positionChange(0, 4), "lost");
  assert.equal(positionChange(0, 0), 0);
  assert.equal(positionChange(5, null), null);
});

test("range comparison compares the latest position now with the latest before the period", () => {
  const keywords = [
    {
      history: [
        [iso(100).slice(0, 10), 12],
        [iso(40).slice(0, 10), 9],
        [iso(5).slice(0, 10), 3]
      ]
    },
    {
      history: [
        [iso(40).slice(0, 10), 0],
        [iso(2).slice(0, 10), 7]
      ]
    }
  ];
  const month = rangeComparison(keywords, 30, now);
  assert.deepEqual(month.current, { checked: 2, ranked: 2, top3: 1, top10: 2, average: 5 });
  assert.deepEqual(month.previous, { checked: 2, ranked: 1, top3: 0, top10: 1, average: 9 });
  const year = rangeComparison(keywords, 365, now);
  assert.equal(year.previous, null);
  for (let days = 1; days < 400; days += 7) {
    const { current, previous } = rangeComparison(keywords, days, now);
    for (const stats of [current, previous].filter(Boolean)) {
      assert.ok(stats.top3 <= stats.top10 && stats.top10 <= stats.ranked && stats.ranked <= stats.checked);
    }
  }
});
