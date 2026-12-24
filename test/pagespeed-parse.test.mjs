import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { agenticBrowsingOf, parsePageSpeedResult, shouldRunPageSpeed } from "../shared/audit/pagespeed.js";

const audit = (fields) => ({ title: "Audit", numericValue: 1200, score: 0.5, ...fields });

describe("PageSpeed Insights results", () => {
  test("the performance score becomes a whole number out of 100 with its band, and a missing score stays empty", () => {
    const scored = parsePageSpeedResult({ lighthouseResult: { categories: { performance: { score: 0.804 } } } });
    assert.equal(scored.performanceScore, 80);
    assert.equal(scored.category, "good");
    const unscored = parsePageSpeedResult({ lighthouseResult: { categories: { performance: { score: null } } } });
    assert.equal(unscored.performanceScore, null);
    assert.equal(unscored.category, "");
  });

  test("opportunities are ordered by time saved, then bytes saved, and passing audits with no savings are left out", () => {
    const { opportunities } = parsePageSpeedResult({
      lighthouseResult: {
        audits: {
          "render-blocking-resources": audit({ details: { overallSavingsMs: 300 } }),
          "unused-css-rules": audit({ details: { overallSavingsBytes: 9000 } }),
          "unused-javascript": audit({ score: 0.95 }),
          "modern-image-formats": audit({ metricSavings: { LCP: 500, FCP: 100 } })
        }
      }
    });
    assert.deepEqual(
      opportunities.map((item) => [item.id, item.savingsMs, item.savingsBytes]),
      [
        ["modern-image-formats", 500, 0],
        ["render-blocking-resources", 300, 0],
        ["unused-css-rules", 0, 9000]
      ]
    );
  });

  test("a new-style insight that doesn't apply falls back to the older audit it replaced", () => {
    const { opportunities } = parsePageSpeedResult({
      lighthouseResult: {
        audits: {
          "image-delivery-insight": audit({ scoreDisplayMode: "notApplicable", details: { overallSavingsMs: 900 } }),
          "uses-optimized-images": audit({ details: { overallSavingsMs: 200 } })
        }
      }
    });
    assert.deepEqual(
      opportunities.map((item) => item.id),
      ["uses-optimized-images"]
    );
  });

  test("agentic browsing counts only scored audits and skips references to audits that aren't there", () => {
    const result = agenticBrowsingOf({
      categories: { "agentic-browsing": { auditRefs: [{ id: "a" }, { id: "gone" }, { id: "b" }, { id: "c" }] } },
      audits: { a: { score: 1 }, b: { score: 0 }, c: { score: null, scoreDisplayMode: "manual" } }
    });
    assert.deepEqual(
      { passed: result?.passed, total: result?.total, results: result?.audits.map((item) => item.result) },
      { passed: 1, total: 2, results: ["pass", "fail", "n/a"] }
    );
    assert.equal(agenticBrowsingOf({}), null);
  });

  test("PageSpeed runs for public http sites and not for local ones, unless the options say otherwise", () => {
    assert.equal(shouldRunPageSpeed("https://example.com/"), true);
    assert.equal(shouldRunPageSpeed("http://localhost:8787/"), false);
    assert.equal(shouldRunPageSpeed("http://localhost:8787/", { pageSpeed: true }), true);
    assert.equal(shouldRunPageSpeed("https://example.com/", { disabled: true }), false);
  });
});
