import assert from "node:assert/strict";
import { test } from "node:test";
import fc from "fast-check";
import {
  isSameOriginInfraFailure,
  isThrottledResource,
  isTransientCanonicalProbeFailure
} from "../shared/audit-engine.js";
import { DODO_SUBSCRIPTION_EVENTS, dodoSubscriptionEventKind } from "../shared/dodo.js";
import { BETA_AGENCY_LIMITS, PAID_AGENCY_LIMITS, monitoringAccessFromEntitlements } from "../shared/offers.js";
import { teaseReport } from "../shared/report-teaser.js";
import { REPORT_STORAGE_MAX_BYTES, fitReportForStorage } from "../worker/lib/report-data.js";
import { csvCell } from "../worker/lib/security.js";
import { buildPublicCheckResponse } from "../worker/routes/public-check.js";

const RUNS = { numRuns: 300 };
const secret = fc.stringMatching(/^[A-Za-z]{6,12}$/).map((word) => `SECRET${word}`);
const severity = fc.constantFrom("critical", "warning", "notice", "good");
const reportArb = fc
  .array(
    fc.record({
      severity,
      title: secret,
      why: secret,
      evidence: secret,
      fix: secret,
      snippet: secret,
      pageUrl: secret
    }),
    {
      maxLength: 30
    }
  )
  .map((findings) => ({
    id: "r1",
    url: "https://example.com/",
    score: 50,
    summary: { critical: 1, warnings: 1, notices: 1, totalFindings: findings.length },
    findings: findings.map((finding, index) => ({ ...finding, id: `issue-${index + 1}` })),
    repairPlan: findings.map((finding, index) => ({ title: finding.title, scoreGain: index % 5, fix: finding.fix }))
  }));

function secretsOf(report) {
  return report.findings
    .filter((finding) => finding.severity !== "good")
    .flatMap((finding) => [
      finding.title,
      finding.why,
      finding.evidence,
      finding.fix,
      finding.snippet,
      finding.pageUrl
    ]);
}

test("#453: a teaser report never contains a problem's title, reason, evidence, fix, markup or page", () => {
  fc.assert(
    fc.property(reportArb, (report) => {
      const json = JSON.stringify(teaseReport(report));
      for (const value of secretsOf(report)) assert.ok(!json.includes(value), value);
    }),
    RUNS
  );
});

test("#453: the teaser counts every problem exactly once and by its real severity", () => {
  fc.assert(
    fc.property(reportArb, (report) => {
      const { locked } = teaseReport(report);
      const problems = report.findings.filter((finding) => finding.severity !== "good");
      assert.equal(locked.total, problems.length);
      assert.equal(locked.locked.length, problems.length);
      assert.equal(locked.critical + locked.warning + locked.notice, problems.length);
      for (const name of ["critical", "warning", "notice"]) {
        assert.equal(locked[name], problems.filter((finding) => finding.severity === name).length);
      }
    }),
    RUNS
  );
});

test("#453: the free one-page check in teaser mode leaks no problem details and no fix prompt", () => {
  fc.assert(
    fc.property(reportArb, (report) => {
      const response = buildPublicCheckResponse(report, { teaser: true });
      assert.equal(response.fixPrompt, "");
      const shown = JSON.stringify({ ...response, guards: [] });
      for (const value of secretsOf(report)) assert.ok(!shown.includes(value), value);
      assert.ok(response.findings.every((finding) => finding.locked === true));
    }),
    RUNS
  );
});

test("#55, #91, #109, #143: our rate limits and same-origin Cloudflare errors are never the customer's broken links", () => {
  fc.assert(
    fc.property(fc.integer({ min: 100, max: 599 }), fc.constantFrom("internal", "external"), (status, kind) => {
      const check = { status, kind, ok: false };
      if ([408, 425, 429, 503].includes(status)) assert.equal(isThrottledResource(check), true);
      assert.equal(isSameOriginInfraFailure(check), kind === "internal" && status >= 520 && status <= 526);
      if (kind === "internal" && status >= 520 && status <= 526)
        assert.equal(isTransientCanonicalProbeFailure(check), true);
    }),
    { numRuns: 2000 }
  );
});

test("0ae5870: a same-site canonical probe that failed without a status counts as transient, unless the guard blocked it", () => {
  fc.assert(
    fc.property(fc.string({ minLength: 1 }), fc.boolean(), (error, guarded) => {
      assert.equal(isTransientCanonicalProbeFailure({ kind: "internal", error, guarded }), !guarded);
      assert.equal(isTransientCanonicalProbeFailure({ kind: "external", error }), false);
    }),
    RUNS
  );
});

function parseCsvLine(line) {
  const cells = [];
  let cell = "";
  let quoted = false;
  for (let index = 0; index < line.length; index += 1) {
    const char = line[index];
    if (quoted) {
      if (char === '"' && line[index + 1] === '"') {
        cell += '"';
        index += 1;
      } else if (char === '"') quoted = false;
      else cell += char;
    } else if (char === '"') quoted = true;
    else if (char === ",") {
      cells.push(cell);
      cell = "";
    } else cell += char;
  }
  cells.push(cell);
  return cells;
}

test("#456: CSV cells round-trip and can never run as a spreadsheet formula", () => {
  fc.assert(
    fc.property(fc.array(fc.string(), { minLength: 1, maxLength: 6 }), (row) => {
      const line = row.map(csvCell).join(",");
      const parsed = parseCsvLine(line);
      assert.equal(parsed.length, row.length);
      parsed.forEach((cell, index) => {
        assert.ok(!/^[=+\-@\t\r]/.test(cell), JSON.stringify(cell));
        const original = row[index];
        assert.equal(cell, /^[=+\-@\t\r]/.test(original) ? `'${original}` : original);
      });
    }),
    { numRuns: 1000 }
  );
});

test("#471: every Dodo subscription event has a known kind, and nothing else is a subscription event", () => {
  for (const type of DODO_SUBSCRIPTION_EVENTS) assert.notEqual(dodoSubscriptionEventKind(type), "unknown", type);
  fc.assert(
    fc.property(fc.string(), (suffix) => {
      assert.notEqual(dodoSubscriptionEventKind(`subscription.${suffix}`), "");
      assert.equal(dodoSubscriptionEventKind(`payment.${suffix}`), "");
    }),
    RUNS
  );
});

test("e8ec4c1: a saved report always fits storage unless it is already down to one page and one summary", () => {
  fc.assert(
    fc.property(fc.integer({ min: 1, max: 400 }), fc.integer({ min: 0, max: 40_000 }), (pages, pageBytes) => {
      const filler = "x".repeat(pageBytes);
      const report = {
        id: "r",
        pages: Array.from({ length: pages }, (_item, index) => ({ url: `/p${index}`, filler })),
        pageSummaries: Array.from({ length: pages }, (_item, index) => ({ url: `/p${index}` }))
      };
      const { json, report: fitted } = fitReportForStorage(report);
      assert.equal(json, JSON.stringify(fitted));
      const size = new TextEncoder().encode(json).length;
      assert.ok(size <= REPORT_STORAGE_MAX_BYTES || (fitted.pages.length === 1 && fitted.pageSummaries.length <= 1));
      assert.ok(fitted.pages.length >= 1);
      assert.deepEqual(fitted.pages, report.pages.slice(0, fitted.pages.length));
    }),
    { numRuns: 60 }
  );
});

test("6949643: a paid plan never allows fewer sites, seats or domains than the free allowance", () => {
  for (const [key, beta] of Object.entries(BETA_AGENCY_LIMITS)) {
    assert.ok(PAID_AGENCY_LIMITS[key] >= beta, key);
  }
  fc.assert(
    fc.property(fc.option(fc.integer({ min: -5, max: 100 })), fc.integer({ min: 0, max: 50 }), (sites, active) => {
      const limits = sites === null ? "{}" : JSON.stringify({ monitoredSites: sites });
      const paid = monitoringAccessFromEntitlements(
        [{ offer_key: "proof_monitoring", status: "active", limits_json: limits }],
        active
      );
      const free = monitoringAccessFromEntitlements([], active);
      assert.ok(paid.limit >= free.limit);
      assert.equal(paid.remaining, Math.max(0, paid.limit - active));
    }),
    RUNS
  );
});
