import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { addCrawlWarnings } from "../shared/audit/report-sections.js";

const base = {
  crawlSettings: {},
  extractionRules: [],
  failedPages: null,
  findings: [],
  options: {},
  pages: [],
  robots: { ok: true, status: 200, body: "" },
  robotsAgent: "SEOFixKit",
  robotsRedirects: [],
  robotsSkipped: new Set(),
  startUrl: "https://example.com/",
  tabs: {}
};

const warningsFor = (overrides) => {
  const report = { warnings: [] };
  addCrawlWarnings(report, { ...base, ...overrides });
  return report;
};

describe("crawl warnings", () => {
  test("a clean crawl adds no warnings", () => {
    assert.deepEqual(warningsFor({}).warnings, []);
  });

  test("pages skipped for an unreadable robots.txt get a different warning from pages robots.txt disallows", () => {
    const skipped = new Set(["https://example.com/a"]);
    const unreachable = warningsFor({ robotsSkipped: skipped, robots: { ok: false, status: 503 } }).warnings;
    const disallowed = warningsFor({ robotsSkipped: skipped }).warnings;
    assert.equal(unreachable.length, 1);
    assert.equal(disallowed.length, 1);
    assert.notEqual(unreachable[0].title, disallowed[0].title);
  });

  test("a crawl that lost its browser is marked partial with the pages it could not audit", () => {
    const report = warningsFor({ failedPages: { count: 3, reason: "x", browserLost: true } });
    assert.deepEqual(report.partial, { reason: "browser-lost", pagesNotAudited: 3 });
    assert.equal(report.warnings.length, 1);
  });

  test("raw-HTML-only audits and redirects into blocked pages each add one warning", () => {
    const report = warningsFor({
      tabs: { rawOnly: true },
      robotsRedirects: [{ from: "https://example.com/a", to: "https://example.com/private" }]
    });
    assert.equal(report.warnings.length, 2);
  });
});
