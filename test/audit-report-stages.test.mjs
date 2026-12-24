import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { addSuppliedDataSections, reportAdopter } from "../shared/audit/report-stages.js";

describe("audit report stages", () => {
  test("only a ready section is stored on the report, and its repairs join the score inputs", () => {
    const report = {};
    const scoring = { extraRepairs: [] };
    const { adopt } = reportAdopter(report, scoring);
    const repairs = [{ title: "Fix the sitemap" }];
    assert.equal(adopt("skipped", { status: "empty", repairOpportunities: [{ title: "Never added" }] }), false);
    assert.equal(adopt("kept", { status: "ready", repairOpportunities: repairs }), true);
    assert.deepEqual(
      Object.keys(report).filter((key) => key !== "repairPlan"),
      ["kept"]
    );
    assert.deepEqual(scoring.extraRepairs, [repairs]);
  });

  test("supplied search data is copied onto the report only when the caller marked it ready", () => {
    const report = { warnings: [], issues: [], score: 100 };
    const scoring = { pages: [], startUrl: "https://example.com/", maxPages: 1, extraRepairs: [] };
    const { addRepairs, adopt } = reportAdopter(report, scoring);
    const findings = addSuppliedDataSections(report, {
      addRepairs,
      adopt,
      allowLocalAudits: false,
      clock: { now: () => Date.UTC(2026, 11, 24) },
      findings: [],
      imageProbes: [],
      inventoryUrls: [],
      options: {
        keywordVolumes: { status: "ready", rows: [] },
        linkProfile: { status: "pending" },
        searchPerformance: { status: "ready", totals: {}, updateClicks: [1] }
      },
      pages: [],
      robots: null,
      scoring,
      siteProbes: {},
      startUrl: "https://example.com/"
    });
    assert.ok(Array.isArray(findings));
    assert.equal(report.keywordVolumes.status, "ready");
    assert.equal(report.linkProfile, undefined);
    assert.equal(report.searchPerformance.updateClicks, undefined);
  });
});
