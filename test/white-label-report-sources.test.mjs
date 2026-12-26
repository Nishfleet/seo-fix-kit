import assert from "node:assert/strict";
import test from "node:test";
import { portalHomeHtml } from "../shared/agency-kit.js";
import { buildWhiteLabelReportHtml } from "../shared/white-label-report.js";

const finding = (title, severity = "warning") => ({
  severity,
  title,
  fix: "Fix it.",
  pageUrl: "https://client.example/"
});
const REPORT = {
  url: "https://client.example/",
  score: 62,
  scannedAt: "2026-11-20T10:00:00.000Z",
  summary: { critical: 1, warnings: 2, notices: 0, pagesScanned: 4, totalFindings: 3 },
  findings: [finding("Missing title", "critical"), finding("Missing structured data"), finding("Slow page")],
  repairPlan: [{ severity: "critical", title: "Missing title", fix: "Add a title.", scoreGain: 8 }]
};

test("white-label report labels every metric block with its source and date", () => {
  const report = {
    ...REPORT,
    performance: {
      status: "success",
      analysisTimestamp: "2026-11-20T09:00:00.000Z",
      performanceScore: 71,
      labMetrics: {}
    },
    searchPerformance: {
      status: "ready",
      range: { startDate: "2026-11-01", endDate: "2026-11-28" },
      sources: { searchConsole: "sc-domain:client.example", analytics: null },
      totals: { clicks: 120, impressions: 4000, previousClicks: 90 }
    },
    cruxHistory: {
      status: "ready",
      updatedThrough: "2026-11-23",
      sites: [{ own: true, trend: { lcp: { latest: 2100 }, inp: { latest: 180 }, cls: { latest: 0.05 } } }]
    },
    backlinkAudit: { status: "ready", source: "bing-webmaster", rows: [{}], summary: {} }
  };
  const html = buildWhiteLabelReportHtml({
    report,
    implementation: { rate: 64, audits: 5, from: "2026-08-01", to: "2026-11-20", shipped: 9, recommended: 14 },
    peerBenchmark: {
      label: "online stores",
      sites: 143,
      scorePercentile: 58,
      issuesPercentile: 61,
      medianScore: 60,
      windowDays: 90,
      day: "2026-12-05"
    }
  });
  assert.ok(html.includes("Source: Site crawl · 20 Nov 2026"));
  assert.ok(html.includes("Source: Google Search Console · 1–28 Nov 2026"));
  assert.ok(html.includes("Source: Google PageSpeed Insights (mobile lab test) · 20 Nov 2026"));
  assert.ok(html.includes("Source: Chrome UX Report · weekly, data through 23 Nov 2026"));
  assert.ok(html.includes("Source: Bing Webmaster Tools"));
  assert.ok(html.includes("<strong>64%</strong> of recommended fixes shipped"));
  assert.ok(html.includes("Better than 58% of similar online stores"));
  assert.ok(html.includes("Source: Anonymised SEO Fix Kit audits"));
  const plain = buildWhiteLabelReportHtml({ report: REPORT });
  assert.ok(!plain.includes("recommended fixes shipped"));
  assert.ok(!plain.includes("Better than"));

  const portal = portalHomeHtml({
    base: "/portal/abc",
    email: "boss@client.example",
    clients: [
      {
        host: "client.example",
        name: "Client",
        implementation: { rate: 50, audits: 2, from: "2026-11-01", to: "2026-11-20" },
        reports: [{ id: "r1", score: 70, date: "2026-11-20" }],
        proposals: []
      }
    ]
  });
  assert.ok(portal.includes("<strong>50%</strong> of recommended fixes shipped"));
  assert.ok(portal.includes("Source: Site crawl · latest 2026-11-20"));
});

test("white-label report shows PageSpeed lab timings as PageSpeed formats them, and n/a for a missing one", () => {
  const timing = (value, display) => ({ title: "", value, display, score: null });
  const html = buildWhiteLabelReportHtml({
    report: {
      ...REPORT,
      performance: {
        status: "success",
        analysisTimestamp: "2026-11-20T09:00:00.000Z",
        performanceScore: 71,
        labMetrics: {
          largestContentfulPaint: timing(2345.678, "2.3 s"),
          totalBlockingTime: timing(412.5, "410 ms"),
          cumulativeLayoutShift: timing(0.0412, "0.041"),
          speedIndex: timing(0, "")
        }
      }
    }
  });
  const shown = (label) => html.match(new RegExp(`<strong>([^<]*)</strong><span>${label}</span>`))?.[1];
  assert.equal(shown("LCP"), "2.3 s");
  assert.equal(shown("TBT"), "410 ms");
  assert.equal(shown("CLS"), "0.041");
  assert.equal(shown("Speed Index"), "n/a");
  assert.ok(!html.includes("2345.678"), "the raw millisecond value never reaches the client");
});

test("white-label report says n/a for clicks before when the earlier window could not be read", () => {
  const searchReport = (previousClicks) => ({
    ...REPORT,
    searchPerformance: {
      status: "ready",
      range: { startDate: "2026-11-01", endDate: "2026-11-28" },
      sources: { searchConsole: "sc-domain:client.example", analytics: null },
      totals: { clicks: 120, impressions: 4000, previousClicks }
    }
  });
  const before = (html) => html.match(/<strong>([^<]*)<\/strong><span>Clicks before<\/span>/)?.[1];
  assert.equal(before(buildWhiteLabelReportHtml({ report: searchReport(null) })), "n/a");
  assert.equal(before(buildWhiteLabelReportHtml({ report: searchReport(90) })), "90");
  assert.equal(before(buildWhiteLabelReportHtml({ report: searchReport(0) })), "0");
});
