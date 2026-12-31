import assert from "node:assert/strict";
import { test } from "node:test";
import { newLookOn, resolveLook } from "../src/lib/new-look.js";
import { reportsKeptFor } from "../src/lib/reports-kept.js";
import {
  bandFromCounts,
  bandFromPages,
  bandSummary,
  pagesPerSquare,
  sitePagesPerSquare
} from "../src/lib/crawl-band.js";
import { chartDomain } from "../src/lib/chart-domain.js";
import { NEW_LOOK_ON } from "../shared/new-look-switch.js";

test("the new look is off unless asked for", () => {
  assert.equal(resolveLook("", ""), "old");
  assert.equal(resolveLook("?x=1", "something"), "old");
  assert.equal(resolveLook("", "new"), "new");
});

test("the address wins over the stored choice", () => {
  assert.equal(resolveLook("?look=new", ""), "new");
  assert.equal(resolveLook("?look=old", "new"), "old");
  assert.equal(resolveLook("?look=bogus", "new"), "new");
});

test("one scale of pages per square across sites", () => {
  assert.equal(pagesPerSquare(74, 156), 1);
  assert.equal(pagesPerSquare(1248, 156), 8);
  assert.equal(pagesPerSquare(0), 1);
});

test("one site is drawn at one scale on Home, Sites and the report", () => {
  assert.equal(sitePagesPerSquare(160), 1);
  assert.equal(sitePagesPerSquare(540), 4);
  assert.equal(sitePagesPerSquare(1248), 8);
  assert.equal(sitePagesPerSquare(0), 1);
});

test("a square shows the worst page it holds", () => {
  const cells = bandFromPages(["fine", "fixed", "critical", "warning", "fine", "fine", "fixed"], 3);
  assert.deepEqual(
    cells.map((cell) => cell.state),
    ["critical", "warning", "fixed"]
  );
  assert.equal(cells[2].pages, 1);
});

test("counts fill a band without losing pages", () => {
  const cells = bandFromCounts({ pages: 100, critical: 5, warning: 10, fixed: 20 }, 4);
  assert.equal(cells.length, 25);
  const sum = bandSummary(cells);
  assert.equal(sum.critical + sum.warning + sum.fixed + sum.fine, 100);
  assert.equal(cells[0].state, "critical");
  const clamped = bandFromCounts({ pages: 3, critical: 9 }, 1);
  assert.deepEqual(
    clamped.map((cell) => cell.state),
    ["critical", "critical", "critical"]
  );
});

test("the chart pads its range unless given one", () => {
  assert.deepEqual(chartDomain([70, 70], undefined), [68, 72]);
  assert.deepEqual(chartDomain([], undefined), [0, 100]);
  assert.deepEqual(chartDomain([1, 2], [0, 100]), [0, 100]);
});

test("one date format: day and short month, the year only when it differs", async () => {
  const { shortDate } = await import("../src/lib/look-date.js");
  const now = new Date("2026-12-22T12:00:00Z");
  assert.equal(shortDate("2026-12-22T08:00:00Z", now), "22 Dec");
  assert.equal(shortDate("2026-09-03T08:00:00Z", now), "3 Sep");
  assert.equal(shortDate("2025-12-22T08:00:00Z", now), "22 Dec 2025");
  assert.equal(shortDate("nonsense", now), "");
});

test("a date with a time reads 22 Dec, 10:06 in the chosen time zone", async () => {
  const { shortDateTime } = await import("../src/lib/look-date.js");
  const now = new Date("2026-12-22T12:00:00Z");
  assert.equal(shortDateTime("2026-12-22T10:06:00Z", { timeZone: "UTC", now }), "22 Dec, 10:06");
  assert.equal(shortDateTime("2026-12-22T23:30:00Z", { timeZone: "Asia/Tokyo", now }), "23 Dec, 08:30");
  assert.equal(shortDateTime("2025-03-04T09:05:00Z", { timeZone: "UTC", now }), "4 Mar 2025, 09:05");
  assert.equal(shortDateTime("nonsense", { now }), "");
});

test("a phone tab row knows which ends still hide tabs and how far to centre the selected one", async () => {
  const { centreOffset, stripEdges } = await import("../src/lib/use-tab-strips.js");
  assert.equal(stripEdges({ scrollLeft: 0, scrollWidth: 300, clientWidth: 300 }), "");
  assert.equal(stripEdges({ scrollLeft: 0, scrollWidth: 600, clientWidth: 300 }), "end");
  assert.equal(stripEdges({ scrollLeft: 120, scrollWidth: 600, clientWidth: 300 }), "start end");
  assert.equal(stripEdges({ scrollLeft: 300, scrollWidth: 600, clientWidth: 300 }), "start");
  assert.equal(stripEdges({ scrollLeft: -300, scrollWidth: 600, clientWidth: 300, rtl: true }), "start");
  assert.equal(centreOffset({ left: 0, width: 300 }, { left: 400, width: 100 }), 300);
  assert.equal(centreOffset({ left: 0, width: 300 }, { left: 100, width: 100 }), 0);
});

test("the Reports footer names how long reports are kept only when no listed report is older than that", () => {
  const now = Date.parse("2026-12-23T12:00:00Z");
  const report = (created, days) => ({
    createdAt: new Date(Date.parse(created)).toISOString(),
    expiresAt: new Date(Date.parse(created) + days * 86_400_000).toISOString()
  });
  assert.equal(
    reportsKeptFor([report("2026-12-22", 30), report("2026-12-01", 30)], now),
    "New reports are kept for 30 days."
  );
  assert.equal(reportsKeptFor([report("2026-12-22", 30), report("2026-10-06", 30)], now), "");
  assert.equal(
    reportsKeptFor([report("2026-12-22", 365), report("2026-10-06", 365)], now),
    "New reports are kept for 12 months."
  );
  assert.equal(reportsKeptFor([], now), "");
});

test(
  "checking the look on every row of a long table never writes to storage once the choice is saved @old-look",
  { skip: NEW_LOOK_ON },
  () => {
    const writes = [];
    const store = new Map([["seofixkit-look", "new"]]);
    const previous = globalThis.window;
    globalThis.window = {
      location: { search: "" },
      localStorage: {
        getItem: (key) => (store.has(key) ? store.get(key) : null),
        setItem: (key, value) => {
          writes.push(["set", key]);
          store.set(key, value);
        },
        removeItem: (key) => {
          writes.push(["remove", key]);
          store.delete(key);
        }
      }
    };
    try {
      for (let index = 0; index < 2_000; index += 1) assert.equal(newLookOn(), true);
      assert.deepEqual(writes, []);
      globalThis.window.location.search = "?look=old";
      for (let index = 0; index < 2_000; index += 1) assert.equal(newLookOn(), false);
      assert.deepEqual(writes, [["remove", "seofixkit-look"]]);
      globalThis.window.location.search = "?look=new";
      newLookOn();
      newLookOn();
      assert.deepEqual(writes.at(-1), ["set", "seofixkit-look"]);
      assert.equal(writes.length, 2);
    } finally {
      globalThis.window = previous;
    }
  }
);
