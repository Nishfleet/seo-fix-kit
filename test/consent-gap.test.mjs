import assert from "node:assert/strict";
import test from "node:test";
import { buildConsentGap, consentCrawlSignals, modellingReadiness, untrackedPages } from "../shared/consent-gap.js";
import { organicGoogleSessions } from "../worker/lib/google.js";

const GTAG = { src: "https://www.googletagmanager.com/gtag/js?id=G-ABC123" };
const COOKIEBOT = { src: "https://consent.cookiebot.com/uc.js" };
const page = (path, scripts, ads = {}) => ({
  url: `https://shop.example.com${path}`,
  status: 200,
  isHtml: true,
  static: { scripts, ads, links: [] }
});
const days = (count, users) =>
  Array.from({ length: count }, (_, index) => ({
    date: `202611${String(index + 1).padStart(2, "0")}`,
    activeUsers: typeof users === "function" ? users(index) : users,
    eventCount: 5000
  }));
const gscRow = (path, clicks) => ({ keys: [`https://shop.example.com${path}`], clicks, impressions: clicks * 20 });
const RANGE = { startDate: "2026-11-01", endDate: "2026-11-28" };

test("crawl signals count pages with and without the Google tag and spot consent tools", () => {
  const signals = consentCrawlSignals([
    page("/", [GTAG, COOKIEBOT], { consentDefault: true, consentV2: true }),
    page("/blog", [GTAG]),
    page("/landing", []),
    { ...page("/gone", []), status: 404 }
  ]);
  assert.equal(signals.checked, 3);
  assert.equal(signals.withTag, 2);
  assert.deepEqual(signals.withoutTag, ["https://shop.example.com/landing"]);
  assert.equal(signals.consentMode, true);
  assert.equal(signals.consentV2, true);
  assert.equal(signals.consentTool, "Cookiebot");
});

test("pages with clicks but no GA4 organic sessions are listed, other hosts ignored", () => {
  const result = untrackedPages({
    host: "shop.example.com",
    gscPages: [
      gscRow("/", 300),
      gscRow("/no-tag", 120),
      gscRow("/tiny", 5),
      { keys: ["https://other.example.org/x"], clicks: 900 }
    ],
    ga4Pages: [{ path: "/", sessions: 200 }]
  });
  assert.equal(result.totalClicks, 425);
  assert.deepEqual(
    result.pages.map((row) => row.url),
    ["https://shop.example.com/no-tag"]
  );
});

test("modelling readiness needs 1,000 users on at least 7 of 28 days", () => {
  assert.equal(modellingReadiness(days(28, (index) => (index < 6 ? 1500 : 300))).eligibleByUsers, false);
  const ready = modellingReadiness(days(28, (index) => (index < 7 ? 1500 : 300)));
  assert.equal(ready.daysOver, 7);
  assert.equal(ready.eligibleByUsers, true);
  assert.equal(ready.peakUsers, 1500);
});

test("a big gap with a consent banner is blamed on consent, with repair steps and modelling advice", () => {
  const gap = buildConsentGap({
    host: "shop.example.com",
    data: {
      range: RANGE,
      gscClicks: 1000,
      organicGoogleSessions: 420,
      gscPages: [gscRow("/", 600), gscRow("/blog", 400)],
      ga4Pages: [
        { path: "/", sessions: 250 },
        { path: "/blog", sessions: 170 }
      ],
      daily: days(28, 400)
    },
    crawl: consentCrawlSignals([
      page("/", [GTAG, COOKIEBOT], { consentDefault: true, consentV2: true }),
      page("/blog", [GTAG, COOKIEBOT], { consentDefault: true })
    ])
  });
  assert.equal(gap.status, "ready");
  assert.equal(gap.ratio, 0.42);
  assert.deepEqual(
    gap.findings.map((finding) => finding.cause),
    ["consent", "modelling-threshold"]
  );
  assert.match(gap.findings[0].evidence[0], /1,000 Google clicks .* 420 GA4 organic sessions .*42%/);
  assert.match(gap.findings[0].steps.join(" "), /advanced consent mode/);
  assert.match(gap.findings[1].evidence[0], /0 of the last 28 days reached 1,000 users/);
  assert.ok(gap.notMeasurable.some((line) => /no consent dimension/.test(line)));
});

test("a big gap on untagged pages is blamed on the missing tag, not consent", () => {
  const gap = buildConsentGap({
    host: "shop.example.com",
    data: {
      range: RANGE,
      gscClicks: 1000,
      organicGoogleSessions: 450,
      gscPages: [gscRow("/", 500), gscRow("/landing", 500)],
      ga4Pages: [{ path: "/", sessions: 450 }],
      daily: days(28, 2000)
    },
    crawl: consentCrawlSignals([page("/", [GTAG, COOKIEBOT], { consentDefault: true }), page("/landing", [])])
  });
  assert.deepEqual(
    gap.findings.map((finding) => finding.cause),
    ["tag-missing"]
  );
  assert.match(gap.findings[0].evidence.join(" "), /\/landing \(500 clicks\)/);
});

test("a tag held back by the banner on every page reads as basic consent mode", () => {
  const gap = buildConsentGap({
    host: "shop.example.com",
    data: {
      range: RANGE,
      gscClicks: 800,
      organicGoogleSessions: 200,
      gscPages: [],
      ga4Pages: [],
      daily: days(28, 3000)
    },
    crawl: consentCrawlSignals([page("/", [COOKIEBOT]), page("/about", [COOKIEBOT])])
  });
  assert.equal(gap.findings[0].cause, "consent");
  assert.match(gap.findings[0].evidence.join(" "), /basic consent mode/);
});

test("near-total tracking with a banner but no consent mode flags a banner that doesn't block GA4", () => {
  const gap = buildConsentGap({
    host: "shop.example.com",
    data: {
      range: RANGE,
      gscClicks: 500,
      organicGoogleSessions: 510,
      gscPages: [],
      ga4Pages: [],
      daily: days(28, 3000)
    },
    crawl: consentCrawlSignals([page("/", [GTAG, COOKIEBOT])])
  });
  assert.deepEqual(
    gap.findings.map((finding) => [finding.cause, finding.severity]),
    [["consent-not-enforced", "warning"]]
  );
});

test("healthy numbers, tiny samples and missing Google degrade cleanly", () => {
  const healthy = buildConsentGap({
    host: "shop.example.com",
    data: {
      range: RANGE,
      gscClicks: 1000,
      organicGoogleSessions: 820,
      gscPages: [],
      ga4Pages: [],
      daily: days(28, 3000)
    },
    crawl: consentCrawlSignals([page("/", [GTAG])])
  });
  assert.deepEqual(healthy.findings, []);
  const tiny = buildConsentGap({
    host: "shop.example.com",
    data: { range: RANGE, gscClicks: 40, organicGoogleSessions: 4, gscPages: [], ga4Pages: [], daily: [] }
  });
  assert.deepEqual(tiny.findings, []);
  assert.equal(buildConsentGap({ crawl: consentCrawlSignals([page("/", [GTAG])]) }).status, "needs-google");
  assert.equal(buildConsentGap({ crawl: consentCrawlSignals([page("/", [])]) }), null);
  assert.equal(buildConsentGap(), null);
});

test("GA4 organic google sessions are summed for the audited host only", () => {
  const rows = [
    { dimensionValues: [{ value: "www.shop.example.com" }], metricValues: [{ value: "120" }] },
    { dimensionValues: [{ value: "shop.example.com" }], metricValues: [{ value: "30" }] },
    { dimensionValues: [{ value: "blog.other.org" }], metricValues: [{ value: "999" }] }
  ];
  assert.equal(organicGoogleSessions(rows, "shop.example.com"), 150);
});
