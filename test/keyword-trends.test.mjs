import assert from "node:assert/strict";
import { test } from "node:test";
import fc from "fast-check";
import { buildKeywordTrends, monthPoints, monthRange } from "../shared/keyword-trends.js";
import { googleAdsMonthRange, keywordVolumesForAudit } from "../worker/lib/keyword-volumes.js";
import { keywordTrendsFor } from "../worker/routes/keyword-trends.js";
import { createTestD1 } from "./support/d1.mjs";

const NOW = Date.parse("2026-12-05T10:00:00Z");
const MONTHS = "JANUARY FEBRUARY MARCH APRIL MAY JUNE JULY AUGUST SEPTEMBER OCTOBER NOVEMBER DECEMBER".split(" ");

test("monthly series become sorted month points and junk rows drop out", () => {
  assert.deepEqual(
    monthPoints([
      { year: 2026, month: 2, count: 40.4 },
      { year: 2025, month: 12, count: 10 },
      { year: 2026, month: 13, count: 5 },
      { year: 1999, month: 1, count: 5 },
      { year: 2026, month: 3, count: -1 },
      null
    ]),
    [
      { month: "2025-12", volume: 10 },
      { month: "2026-02", volume: 40 }
    ]
  );
  assert.deepEqual(monthPoints("nope"), []);
  assert.deepEqual(monthRange("2025-11", "2026-02"), ["2025-11", "2025-12", "2026-01", "2026-02"]);
});

test("interest is scaled to the busiest month of the chosen keywords, with gaps left open", () => {
  const trends = buildKeywordTrends({
    keywords: ["Best CRM", "free crm"],
    volumes: {
      "best crm": [
        { month: "2025-10", volume: 100 },
        { month: "2025-11", volume: 200 },
        { month: "2026-11", volume: 400 }
      ],
      "free crm": [{ month: "2025-11", volume: 50 }]
    },
    positions: [{ keyword: "best crm", month: "2026-11", position: 4.5 }],
    now: NOW
  });
  assert.equal(trends.status, "ready");
  assert.equal(trends.months.length, 14);
  assert.equal(trends.months[0], "2025-10");
  assert.equal(trends.months.at(-1), "2026-11");
  const [best, free] = trends.series;
  assert.equal(best.keyword, "best crm");
  assert.equal(best.interest[0], 25);
  assert.equal(best.interest.at(-1), 100);
  assert.equal(best.interest[2], null, "a month never stored stays a gap, not a zero");
  assert.equal(best.position.at(-1), 4.5);
  assert.equal(free.interest[1], 13);
});

test("year-over-year compares the last 3 stored months with the same months a year before", () => {
  const volumes = [];
  for (const year of [2024, 2025, 2026])
    for (let month = 1; month <= 12; month += 1) {
      if (year === 2026 && month > 11) continue;
      volumes.push({
        month: `${year}-${String(month).padStart(2, "0")}`,
        volume: year === 2026 ? 150 : month === 7 ? 300 : 100
      });
    }
  const [row] = buildKeywordTrends({ keywords: ["crm"], volumes: { crm: volumes }, now: NOW }).series;
  assert.equal(row.yearOverYear, 50);
  assert.equal(row.peakMonth, "Jul");
  const recent = buildKeywordTrends({ keywords: ["crm"], volumes: { crm: volumes }, years: 2, now: NOW });
  assert.equal(recent.months[0], "2024-12");
  assert.equal(buildKeywordTrends({ keywords: ["crm"], volumes: {}, now: NOW }).status, "empty");
});

test("property: interest stays 0-100, peaks at 100, and months run without holes", () => {
  const point = fc.record({
    year: fc.integer({ min: 2018, max: 2026 }),
    month: fc.integer({ min: 1, max: 11 }),
    count: fc.integer({ min: 0, max: 1e6 })
  });
  fc.assert(
    fc.property(fc.array(fc.array(point, { maxLength: 30 }), { minLength: 1, maxLength: 5 }), (series) => {
      const keywords = series.map((_, index) => `k${index}`);
      const volumes = Object.fromEntries(series.map((rows, index) => [`k${index}`, monthPoints(rows)]));
      const trends = buildKeywordTrends({ keywords, volumes, now: NOW });
      const values = trends.series.flatMap((row) => row.interest).filter((value) => value !== null);
      if (!values.length) return trends.status === "empty" || values.length === 0;
      assert.ok(values.every((value) => value >= 0 && value <= 100));
      if (trends.scale > 0) assert.equal(Math.max(...values), 100);
      assert.deepEqual(trends.months, monthRange(trends.months[0], trends.months.at(-1)));
      for (const row of trends.series) assert.equal(row.interest.length, trends.months.length);
    }),
    { numRuns: 200 }
  );
});

test("a volume check keeps every month for good, and the trend reads it with the site's positions", async () => {
  const db = createTestD1();
  const env = {
    WAITLIST_DB: db,
    KEYWORD_PLANNER_ENABLED: "true",
    GOOGLE_ADS_CUSTOMER_ID: "123-456-7890",
    GOOGLE_ADS_CLIENT_ID: "id",
    GOOGLE_ADS_CLIENT_SECRET: "secret",
    GOOGLE_ADS_REFRESH_TOKEN: "refresh"
  };
  const monthly = (startYear, count, base) =>
    Array.from({ length: count }, (_, index) => ({
      year: startYear + Math.floor(index / 12),
      month: MONTHS[index % 12],
      monthlySearches: String(base + index * 10)
    }));
  let window = monthly(2023, 12, 100);
  const bodies = [];
  const fetcher = async (url, init) => {
    if (url.includes("oauth2")) return Response.json({ access_token: "token" });
    bodies.push(JSON.parse(String(init.body)));
    return Response.json({ results: [{ text: "best crm", keywordMetrics: { monthlySearchVolumes: window } }] });
  };
  const job = { access_mode: "founder-override", owner_email: "owner@example.com", target_url: "https://example.com/" };
  const input = { keywordRows: [{ keyword: "best crm", impressions: 10 }], searchConsoleRows: [], fetcher };
  await keywordVolumesForAudit(env, job, { ...input, now: Date.parse("2024-01-05T00:00:00Z") });
  window = monthly(2025, 11, 500);
  await keywordVolumesForAudit(env, job, { ...input, now: NOW });
  assert.deepEqual(bodies.at(-1).historicalMetricsOptions, googleAdsMonthRange(NOW).historicalMetricsOptions);
  assert.deepEqual(googleAdsMonthRange(NOW).historicalMetricsOptions.yearMonthRange, {
    start: { year: 2023, month: "JANUARY" },
    end: { year: 2026, month: "NOVEMBER" }
  });
  const stored = await db.prepare(`SELECT COUNT(*) AS n FROM keyword_volume_months WHERE keyword = 'best crm'`).first();
  assert.equal(stored.n, 23, "months the provider no longer serves are still kept");

  for (const [day, position] of [
    ["2025-11-03", 8],
    ["2025-11-17", 6],
    ["2025-12-01", 0]
  ])
    await db
      .prepare(
        `INSERT INTO serp_snapshots (owner_email, site_domain, keyword, market, checked_at, position) VALUES (?, ?, ?, ?, ?, ?)`
      )
      .bind("owner@example.com", "example.com", "best crm", "US", `${day}T09:00:00.000Z`, position)
      .run();
  const trends = await keywordTrendsFor(env, "owner@example.com", { url: "https://example.com/" }, {}, NOW);
  assert.equal(trends.status, "ready");
  assert.deepEqual(trends.choices, ["best crm"]);
  assert.equal(trends.months[0], "2023-01");
  assert.equal(trends.months.at(-1), "2025-11", "a check outside the top results adds no month");
  const [row] = trends.series;
  assert.equal(row.monthsOfData, 23);
  assert.equal(row.position[trends.months.indexOf("2025-11")], 7);
  const recent = await keywordTrendsFor(env, "owner@example.com", { url: "https://example.com/" }, { years: 2 }, NOW);
  assert.equal(recent.months[0], "2025-01");
  const other = await keywordTrendsFor(env, "someone@example.com", { url: "https://example.com/" }, {}, NOW);
  assert.deepEqual(other.choices, [], "another account sees none of these keywords");
});

test("each keyword's line comes from one provider, so Bing's raw counts never mix into a scaled series", async () => {
  const db = createTestD1();
  const env = { WAITLIST_DB: db };
  const put = (provider, keyword, month, volume) =>
    db
      .prepare(
        `INSERT INTO keyword_volume_months (provider, market, keyword, month, volume, updated_at) VALUES (?, 'US', ?, ?, ?, ?)`
      )
      .bind(provider, keyword, month, volume, "2026-12-01T00:00:00.000Z")
      .run();
  const month = (index) => `${2024 + Math.floor(index / 12)}-${String((index % 12) + 1).padStart(2, "0")}`;
  for (let index = 0; index < 24; index += 1) await put("bing", "best crm", month(index), 9000 + index);
  for (let index = 12; index < 24; index += 1) await put("dataforseo", "best crm", month(index), 1000);
  for (let index = 0; index < 6; index += 1) await put("google_ads", "free crm", month(index + 18), 500);
  for (let index = 0; index < 14; index += 1) await put("bing", "free crm", month(index + 10), 700);
  for (const keyword of ["best crm", "free crm"])
    await db
      .prepare(
        `INSERT INTO serp_snapshots (owner_email, site_domain, keyword, market, checked_at, position) VALUES (?, ?, ?, 'US', ?, ?)`
      )
      .bind("owner@example.com", "example.com", keyword, "2025-11-03T09:00:00.000Z", 4)
      .run();
  const trends = await keywordTrendsFor(env, "owner@example.com", { url: "https://example.com/" }, {}, NOW);
  const best = trends.series.find((row) => row.keyword === "best crm");
  assert.equal(best.source, "dataforseo");
  assert.equal(best.monthsOfData, 12, "Bing's 12 older months are not spliced in");
  assert.ok(best.volume.every((value) => value === null || value === 1000));
  const free = trends.series.find((row) => row.keyword === "free crm");
  assert.equal(free.source, "bing", "a full year from a lower source beats 6 months from a higher one");
  assert.equal(free.monthsOfData, 14);
});
