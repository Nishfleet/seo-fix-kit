import assert from "node:assert/strict";
import test from "node:test";
import fc from "fast-check";
import {
  KEYWORD_MARKETS,
  buildKeywordVolumes,
  calibrate,
  calibrationLogRatios,
  estimateFromBing,
  estimateFromGoogleAds,
  estimateFromMeasured,
  marketFor,
  measuredGoogleVolumes,
  normalizeKeyword,
  pickVolumeKeywords,
  roundVolume,
  summarizeSeries
} from "./keyword-volume.js";
import { buildKeywordRankAudit } from "./keyword-rank-audit.js";

const runs = { numRuns: 400 };
const volume = fc.double({ min: 0, max: 1e9, noNaN: true });
const logRatio = fc.double({ min: -1, max: 6, noNaN: true });
const calibrationArb = fc
  .record({ site: fc.array(logRatio, { maxLength: 40 }), pooled: fc.array(logRatio, { maxLength: 40 }) })
  .chain(({ site, pooled }) =>
    fc
      .constantFrom(...Object.values(KEYWORD_MARKETS).map((market) => market.prior))
      .map((prior) => calibrate({ siteLogRatios: site, pooledLogRatios: pooled, prior }))
  );

test("rounding is monotonic in every mode and down <= nearest <= up", () => {
  fc.assert(
    fc.property(volume, volume, (a, b) => {
      const [low, high] = a <= b ? [a, b] : [b, a];
      for (const mode of ["down", "nearest", "up"]) assert.ok(roundVolume(low, mode) <= roundVolume(high, mode));
      assert.ok(roundVolume(a, "down") <= roundVolume(a) && roundVolume(a) <= roundVolume(a, "up"));
      assert.ok(roundVolume(a, "down") <= Math.max(a, 0) + 1e-6 && roundVolume(a, "up") >= a - 1e-6);
    }),
    runs
  );
});

test("rounding just under a power of ten never drops below a smaller value (fast-check counterexample)", () => {
  assert.ok(roundVolume(999999999.9999979, "down") >= roundVolume(910000000, "down"));
  assert.equal(roundVolume(999999999.9999979, "down"), 990000000);
});

test("rounding keeps two significant figures and stays within 10% of the value", () => {
  fc.assert(
    fc.property(fc.double({ min: 100, max: 1e9, noNaN: true }), (value) => {
      const rounded = roundVolume(value);
      assert.ok(Math.abs(rounded - value) / value <= 0.05 + 1e-9);
      assert.ok(String(rounded).replace(/0+$/, "").length <= 2);
    }),
    runs
  );
});

test("the calibration range always contains its multiplier", () => {
  fc.assert(
    fc.property(calibrationArb, (calibration) => {
      assert.ok(calibration.low <= calibration.multiplier && calibration.multiplier <= calibration.high);
      assert.ok(calibration.low > 0);
    }),
    runs
  );
});

test("calibration ignores the order of its samples and lands between the site and the fallback", () => {
  fc.assert(
    fc.property(fc.array(logRatio, { minLength: 1, maxLength: 30 }), fc.integer({ min: 2, max: 30 }), (site, prior) => {
      const forward = calibrate({ siteLogRatios: site, prior });
      const backward = calibrate({ siteLogRatios: [...site].reverse(), prior });
      assert.deepEqual(forward, backward);
      const sorted = [...site].sort((a, b) => a - b);
      const mid = (sorted.length - 1) / 2;
      const median = (sorted[Math.floor(mid)] + sorted[Math.ceil(mid)]) / 2;
      const bounds = [Math.exp(median), prior].sort((a, b) => a - b);
      assert.ok(forward.multiplier >= bounds[0] - 0.01 && forward.multiplier <= bounds[1] + 0.01);
    }),
    runs
  );
});

test("more site samples move the multiplier toward the site's own ratio", () => {
  fc.assert(
    fc.property(logRatio, fc.integer({ min: 1, max: 20 }), (ratio, count) => {
      const prior = 7;
      const few = calibrate({ siteLogRatios: Array(count).fill(ratio), prior });
      const many = calibrate({ siteLogRatios: Array(count + 5).fill(ratio), prior });
      const target = Math.exp(ratio);
      assert.ok(Math.abs(many.multiplier - target) <= Math.abs(few.multiplier - target) + 0.01);
    }),
    runs
  );
});

test("a Bing-based estimate is monotonic in Bing volume and its range contains it", () => {
  fc.assert(
    fc.property(calibrationArb, volume, volume, (calibration, a, b) => {
      const [low, high] = a <= b ? [a, b] : [b, a];
      const small = estimateFromBing(low, calibration);
      const large = estimateFromBing(high, calibration);
      assert.ok(small.monthly <= large.monthly && small.low <= large.low && small.high <= large.high);
      for (const estimate of [small, large])
        assert.ok(estimate.low <= estimate.monthly && estimate.monthly <= estimate.high);
    }),
    runs
  );
});

test("a Bing-based estimate is monotonic in the multiplier", () => {
  fc.assert(
    fc.property(
      volume,
      fc.double({ min: 0.5, max: 200, noNaN: true }),
      fc.double({ min: 0.5, max: 200, noNaN: true }),
      (bing, a, b) => {
        const [lowM, highM] = a <= b ? [a, b] : [b, a];
        const at = (multiplier) =>
          estimateFromBing(bing, { multiplier, low: multiplier / 2, high: multiplier * 2, source: "prior" }).monthly;
        assert.ok(at(lowM) <= at(highM));
      }
    ),
    runs
  );
});

test("measured and Google Ads estimates contain their value in the range", () => {
  fc.assert(
    fc.property(volume, (value) => {
      for (const estimate of [estimateFromMeasured(value), estimateFromGoogleAds(value)]) {
        assert.ok(estimate.low <= estimate.monthly && estimate.monthly <= estimate.high);
        assert.equal(estimate.confidence, "high");
      }
    }),
    runs
  );
});

test("keyword normalising is idempotent, bounded and keyword picking is unique and capped", () => {
  fc.assert(
    fc.property(
      fc.array(fc.record({ query: fc.string({ maxLength: 140 }), impressions: fc.integer({ min: -5, max: 1e6 }) }), {
        maxLength: 60
      }),
      fc.integer({ min: 0, max: 80 }),
      (rows, cap) => {
        for (const row of rows) {
          const once = normalizeKeyword(row.query);
          assert.equal(normalizeKeyword(once), once);
          assert.ok(once.length <= 100);
        }
        const picked = pickVolumeKeywords(rows, cap);
        assert.ok(picked.length <= cap);
        assert.equal(new Set(picked).size, picked.length);
        for (const keyword of picked) assert.ok(keyword && normalizeKeyword(keyword) === keyword);
      }
    ),
    runs
  );
});

test("seasonality averages to 1 over the year and volume is the mean of the last 12 months", () => {
  fc.assert(
    fc.property(fc.array(fc.integer({ min: 0, max: 1e7 }), { minLength: 12, maxLength: 24 }), (counts) => {
      const series = counts.map((count, index) => ({
        year: 2024 + Math.floor(index / 12),
        month: (index % 12) + 1,
        count
      }));
      const summary = summarizeSeries([...series].reverse());
      const last12 = counts.slice(-12);
      const mean = last12.reduce((sum, value) => sum + value, 0) / 12;
      assert.ok(Math.abs(summary.monthly - mean) < 1e-6);
      if (mean > 0) {
        const total = summary.seasonality.index.reduce((sum, value) => sum + value, 0);
        assert.ok(Math.abs(total - 12) < 0.07);
      }
    }),
    runs
  );
});

test("every built volume row is a requested keyword, ranged, and sorted by volume", () => {
  const seriesArb = fc.array(fc.integer({ min: 0, max: 1e6 }), { minLength: 1, maxLength: 24 });
  fc.assert(
    fc.property(
      fc.uniqueArray(fc.stringMatching(/^[a-z]{1,6}( [a-z]{1,6})?$/), { maxLength: 20 }),
      fc.func(seriesArb),
      fc.array(
        fc.record({
          i: fc.nat(),
          impressions: fc.integer({ min: 0, max: 50000 }),
          position: fc.double({ min: 1, max: 30, noNaN: true })
        }),
        { maxLength: 20 }
      ),
      (keywords, seriesFor, gsc) => {
        const bing = new Map(
          keywords.map((keyword) => [
            keyword,
            summarizeSeries(seriesFor(keyword).map((count, index) => ({ year: 2025, month: (index % 12) + 1, count })))
          ])
        );
        const rows = keywords.length
          ? gsc.map((row) => ({ ...row, query: keywords[row.i % keywords.length], source: "search-console-api" }))
          : [];
        const built = buildKeywordVolumes({ market: "US", keywords, bing, searchConsoleRows: rows });
        const requested = new Set(keywords);
        let previous = Infinity;
        for (const row of built.keywords) {
          assert.ok(requested.has(row.keyword));
          assert.ok(row.low <= row.monthly && row.monthly <= row.high);
          assert.ok(row.monthly <= previous);
          previous = row.monthly;
        }
        assert.ok(
          built.calibration.low <= built.calibration.multiplier &&
            built.calibration.multiplier <= built.calibration.high
        );
      }
    ),
    { numRuns: 200 }
  );
});

test("Search Console only stands in for searches in the top 3 with enough impressions", () => {
  const measured = measuredGoogleVolumes([
    { query: "Top Query", impressions: 280, position: 2, source: "search-console-api" },
    { query: "top query", impressions: 140, position: 1, source: "search-console-api" },
    { query: "page two", impressions: 5000, position: 12, source: "search-console-api" },
    { query: "rare", impressions: 5, position: 1, source: "search-console-api" },
    { query: "pasted", impressions: 9000, position: 1, source: "import" }
  ]);
  assert.deepEqual([...measured.keys()], ["top query"]);
  assert.ok(Math.abs(measured.get("top query") - (280 * 30.44) / 28) < 1e-9);
});

test("a site with five calibrated queries gets medium confidence near its own ratio", () => {
  const keywords = ["a", "b", "c", "d", "e", "f"];
  const month = (count) => Array.from({ length: 12 }, (_, index) => ({ year: 2025, month: index + 1, count }));
  const bing = new Map(keywords.map((keyword) => [keyword, summarizeSeries(month(100))]));
  const gsc = keywords.slice(0, 5).map((query) => ({
    query,
    impressions: (400 * 28) / 30.44,
    position: 1.5,
    source: "search-console-api"
  }));
  const built = buildKeywordVolumes({ market: "US", keywords, bing, searchConsoleRows: gsc });
  assert.equal(built.calibration.source, "search_console");
  assert.equal(built.calibration.samples, 5);
  assert.ok(Math.abs(built.calibration.multiplier - Math.exp((5 / 8) * Math.log(4) + (3 / 8) * Math.log(7))) < 0.01);
  const f = built.keywords.find((row) => row.keyword === "f");
  assert.equal(f.basis, "bing_calibrated");
  assert.equal(f.confidence, "medium");
  const a = built.keywords.find((row) => row.keyword === "a");
  assert.equal(a.basis, "search_console");
  assert.equal(a.monthly, 400);
});

test("Google Ads numbers win over Search Console and Bing", () => {
  const months = Array.from({ length: 12 }, (_, index) => ({ year: 2025, month: index + 1, count: 1000 }));
  const built = buildKeywordVolumes({
    market: "GB",
    keywords: ["shoes"],
    bing: new Map([["shoes", summarizeSeries(months.map((row) => ({ ...row, count: 10 })))]]),
    googleAds: new Map([["shoes", summarizeSeries(months)]]),
    searchConsoleRows: [{ query: "shoes", impressions: 50, position: 1, source: "search-console-api" }]
  });
  assert.equal(built.keywords[0].basis, "google_ads");
  assert.equal(built.keywords[0].monthly, 1000);
  assert.equal(built.language, "English");
});

test("calibration ratios skip thin Bing counts and clamp outliers", () => {
  const ratios = calibrationLogRatios(
    new Map([
      ["a", 1000],
      ["b", 1e9],
      ["c", 50]
    ]),
    new Map([
      ["a", { latest: 100 }],
      ["b", { latest: 10 }],
      ["c", { latest: 5 }]
    ])
  );
  assert.deepEqual(ratios, [Math.log(10), Math.log(200)]);
});

test("markets come from the country domain, then the configured default, then US", () => {
  assert.equal(marketFor("shop.example.co.uk"), "GB");
  assert.equal(marketFor("example.de"), "DE");
  assert.equal(marketFor("example.com", "fr"), "FR");
  assert.equal(marketFor("example.io", "zz"), "US");
});

test("page-two keywords are ordered by search volume when volumes exist", () => {
  const report = { url: "https://example.com/", pages: [] };
  const rows = [
    { query: "small", pageUrl: "https://example.com/a", impressions: 900, position: 12, clicks: 1 },
    { query: "big", pageUrl: "https://example.com/b", impressions: 60, position: 15, clicks: 0 }
  ];
  const without = buildKeywordRankAudit(report, rows);
  assert.equal(without.checks.pageTwoRows[0].query, "small");
  const volumes = {
    status: "ready",
    keywords: [
      { keyword: "big", monthly: 5000, low: 3000, high: 8000, confidence: "medium" },
      { keyword: "small", monthly: 100, low: 60, high: 160, confidence: "medium" }
    ]
  };
  const audit = buildKeywordRankAudit(report, rows, { volumes });
  assert.equal(audit.checks.pageTwoRows[0].query, "big");
  assert.equal(audit.checks.pageTwoRows[0].searchVolume, 5000);
  const pageTwo = audit.repairOpportunities.find((item) => item.title === "Page-two keywords are close to traffic");
  assert.match(pageTwo.proof, /Estimated Google searches: ~5,000\/mo \(3,000-8,000\), medium confidence/);
});
