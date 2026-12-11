import assert from "node:assert/strict";
import { test } from "node:test";
import fc from "fast-check";
import { parseRankDate, parseRankHistoryCsv, parseRankValue } from "../shared/rank-import.js";
import { importRankHistory } from "../worker/routes/rank-import.js";
import { createTestD1 } from "./support/d1.mjs";

const NOW = Date.parse("2026-12-05T10:00:00Z");

test("dates and positions read the way each tool writes them", () => {
  for (const [text, iso] of [
    ["2026-11-01", "2026-11-01"],
    ["example.com_20261101", "2026-11-01"],
    ["01.11.2026", "2026-11-01"],
    ["11/01/2026", "2026-11-01"],
    ["25/11/2026", "2026-11-25"],
    ["Nov 1, 2026", "2026-11-01"],
    ["1 November 2026", "2026-11-01"],
    ["2026-02-30", ""],
    ["Search volume", ""]
  ])
    assert.equal(parseRankDate(text), iso, text);
  for (const [text, rank] of [
    ["3", 3],
    ["#7", 7],
    ["4 (+2)", 4],
    ["12.0", 12],
    ["-", 0],
    [">100", 0],
    ["100+", 0],
    ["n/a", 0],
    ["", null],
    ["soon", null]
  ])
    assert.equal(parseRankValue(text), rank, text);
});

test("a Semrush-style wide export with preamble rows and landing columns imports per date", () => {
  const csv = [
    "Position Tracking export",
    "Project: example.com",
    "Keyword,example.com_20261101,example.com_20261101_landing,example.com_20261108,example.com_20261108_type,Search Volume",
    "Best CRM,4,https://example.com/crm,6,organic,900",
    "crm pricing,-,,>100,,300",
    "free crm,,,12,,100"
  ].join("\n");
  const parsed = parseRankHistoryCsv(csv, { now: NOW });
  assert.equal(parsed.format, "wide");
  assert.deepEqual(
    parsed.rows.map((row) => [row.keyword, row.date, row.position, row.url]),
    [
      ["best crm", "2026-11-01", 4, "https://example.com/crm"],
      ["best crm", "2026-11-08", 6, ""],
      ["crm pricing", "2026-11-01", 0, ""],
      ["crm pricing", "2026-11-08", 0, ""],
      ["free crm", "2026-11-08", 12, ""]
    ]
  );
  assert.equal(parsed.skipped, 1, "a blank cell is not checked, not 'not ranking'");
});

test("long exports keep the best position per keyword and day and drop future or ancient dates", () => {
  const csv = [
    "Keyword;Date;Rank;URL",
    "crm;2026-11-01;9;https://example.com/a",
    "CRM;2026-11-01;5;https://example.com/b",
    "crm;2027-01-01;3;",
    "crm;2015-01-01;3;",
    "crm;2026-11-02;n/a;"
  ].join("\n");
  const parsed = parseRankHistoryCsv(csv, { now: NOW });
  assert.equal(parsed.format, "long");
  assert.deepEqual(
    parsed.rows.map((row) => [row.date, row.position, row.url]),
    [
      ["2026-11-01", 5, "https://example.com/b"],
      ["2026-11-02", 0, ""]
    ]
  );
  assert.equal(parsed.skipped, 2);
  assert.match(parseRankHistoryCsv("Date,Rank\n2026-11-01,3").error, /Keyword column/);
});

test("every imported row is a real date in range, a rank 0 to 100, and one row per keyword and day", () => {
  const cell = fc.oneof(fc.integer({ min: 0, max: 150 }).map(String), fc.constantFrom("-", ">100", "", "n/a", "x"));
  const day = fc.integer({ min: 1, max: 28 }).map((d) => `2026-10-${String(d).padStart(2, "0")}`);
  fc.assert(
    fc.property(
      fc.array(fc.tuple(fc.constantFrom("a", "b", "c d"), day, cell), { minLength: 1, maxLength: 40 }),
      (rows) => {
        const csv = ["keyword,date,position", ...rows.map((row) => row.join(","))].join("\n");
        const parsed = parseRankHistoryCsv(csv, { now: NOW });
        if (!parsed.ok) return;
        const keys = new Set();
        for (const row of parsed.rows) {
          assert.ok(row.position >= 0 && row.position <= 100);
          assert.match(row.date, /^2026-10-\d\d$/);
          const key = `${row.keyword}\n${row.date}`;
          assert.ok(!keys.has(key));
          keys.add(key);
        }
      }
    )
  );
});

test("importing writes marked history once and never overwrites our own check", async () => {
  const db = createTestD1();
  const env = { WAITLIST_DB: db };
  const report = { url: "https://www.example.com/", rankTracking: { market: "US" } };
  await db
    .prepare(
      `INSERT INTO serp_snapshots (owner_email, site_domain, keyword, market, checked_at, position, url, results_json)
        VALUES (?, ?, ?, ?, ?, ?, ?, '[]')`
    )
    .bind("pro@x.co", "example.com", "crm", "US", "2026-11-01T12:00:00.000Z", 2, "")
    .run();
  const csv = "Keyword,Date,Position\ncrm,2026-11-01,9\ncrm,2026-11-08,7\nseo tool,2026-11-08,15";
  const first = await importRankHistory(env, "pro@x.co", report, csv, { now: NOW });
  assert.deepEqual([first.import.saved, first.import.alreadyThere, first.import.keywords], [2, 1, 2]);
  const again = await importRankHistory(env, "pro@x.co", report, csv, { now: NOW });
  assert.equal(again.import.saved, 0);
  const rows = (
    await db
      .prepare("SELECT keyword, checked_at, position, source FROM serp_snapshots ORDER BY keyword, checked_at")
      .all()
  ).results;
  assert.deepEqual(
    rows.map((row) => [row.keyword, row.checked_at.slice(0, 10), row.position, row.source]),
    [
      ["crm", "2026-11-01", 2, null],
      ["crm", "2026-11-08", 7, "imported"],
      ["seo tool", "2026-11-08", 15, "imported"]
    ]
  );
  assert.equal((await importRankHistory(env, "pro@x.co", report, "nothing here", { now: NOW })).status, 422);
});

test("a day-first export reads 05/11 as 5 November when another row shows 25/11", () => {
  const long = parseRankHistoryCsv(
    ["Keyword,Date,Position", "seo audit,05/11/2026,4", "seo audit,25/11/2026,3"].join("\n"),
    { now: NOW }
  );
  assert.deepEqual(
    long.rows.map((row) => row.date),
    ["2026-11-05", "2026-11-25"]
  );
  const wide = parseRankHistoryCsv(["Keyword,05/11/2026,25/11/2026", "seo audit,4,3"].join("\n"), { now: NOW });
  assert.deepEqual(
    wide.rows.map((row) => row.date),
    ["2026-11-05", "2026-11-25"]
  );
  const us = parseRankHistoryCsv(
    ["Keyword,Date,Position", "seo audit,11/05/2026,4", "seo audit,11/25/2026,3"].join("\n"),
    {
      now: NOW
    }
  );
  assert.deepEqual(
    us.rows.map((row) => row.date),
    ["2026-11-05", "2026-11-25"]
  );
});
