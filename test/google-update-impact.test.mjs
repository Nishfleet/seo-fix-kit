import assert from "node:assert/strict";
import test from "node:test";
import { updateClickWindows, updateImpact, updateWindows } from "../shared/google-updates.js";

test("update cards say still rolling, then judge-after, then compare before and after", () => {
  assert.equal(updateWindows({ start: "2026-12-08", end: "" }, "2026-12-21").state, "rolling");
  const settling = updateWindows({ start: "2026-12-02", end: "2026-12-18" }, "2026-12-21");
  assert.equal(settling.state, "settling");
  assert.equal(settling.judgeAfter, "2026-12-25");
  const updates = [
    { id: "nov", name: "November 2026 core update", kind: "core", start: "2026-11-01", end: "2026-11-10", url: "" }
  ];
  const history = [];
  for (let day = Date.parse("2026-10-01"); day <= Date.parse("2026-12-18"); day += 86_400_000) {
    const key = new Date(day).toISOString().slice(0, 10);
    history.push({ day: key, clicks: key < "2026-11-01" ? 100 : 80 });
  }
  const clicks = updateClickWindows(updates, history, "2026-12-18");
  assert.deepEqual(clicks.nov, { before: 100, after: 80, afterDays: 28 });
  const snapshots = [
    {
      checkedAt: "2026-10-30T00:00:00Z",
      performance: { through: "2026-10-28", days: 28, calls: 56 },
      grid: { keywords: [{ top3: 10, points: 20 }] }
    },
    {
      checkedAt: "2026-12-10T00:00:00Z",
      performance: { through: "2026-12-08", days: 20, calls: 20 },
      grid: { keywords: [{ top3: 5, points: 20 }] }
    }
  ];
  const [card] = updateImpact({ updates, today: "2026-12-18", clicks, snapshots });
  assert.equal(card.state, "ready");
  assert.deepEqual(
    card.metrics.map((metric) => [metric.key, metric.before, metric.after, metric.change]),
    [
      ["clicks", 100, 80, -20],
      ["calls", 2, 1, -50],
      ["grid", 50, 25, -25]
    ]
  );
  assert.deepEqual(updateImpact({ updates, today: "2026-12-18", clicks: null, snapshots: [] }), []);
});
