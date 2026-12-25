import assert from "node:assert/strict";
import test from "node:test";
import { buildPageChanges } from "../shared/page-changes.js";
import { buildReportDelta } from "../shared/report-delta.js";
import { teaseReport } from "../shared/report-teaser.js";
import { slackMessage } from "../worker/lib/slack.js";

const page = (
  path,
  { status = 200, title = "Shoes", reasons = [], canonical = "", schemaTypes = ["Product"], h1 = "Shoes" } = {}
) => ({
  url: `https://shop.example${path}`,
  finalUrl: `https://shop.example${path}`,
  status,
  isHtml: true,
  static: { title, description: "Buy shoes", h1s: [h1], canonical, schemaTypes },
  rendered: null,
  indexability: { indexable: !reasons.length, reasons }
});

test("a page that becomes noindex, errors, loses its title or gets blocked is critical; edits are plain changes", () => {
  const before = {
    id: "r1",
    pages: [
      page("/a"),
      page("/b"),
      page("/c"),
      page("/d"),
      page("/e"),
      page("/gone", { reasons: [{ code: "noindex" }] })
    ]
  };
  const after = {
    pages: [
      page("/a", { reasons: [{ code: "noindex", label: "Robots meta tag says noindex" }] }),
      page("/b/", { status: 500, reasons: [{ code: "status", label: "Returns HTTP 500" }] }),
      page("/c", { title: "" }),
      page("/d", { title: "Shoes on sale", schemaTypes: [], h1: "Sale" }),
      page("/e", { reasons: [{ code: "robots", label: "Blocked for Googlebot by robots.txt" }] }),
      page("/gone"),
      page("/new", { reasons: [{ code: "noindex" }] })
    ]
  };
  const result = buildPageChanges(after, before);
  assert.equal(result.compared, 6);
  assert.deepEqual(result.critical.map((change) => change.kind).sort(), [
    "noindex",
    "robots",
    "status",
    "title_removed"
  ]);
  assert.equal(result.critical.find((change) => change.kind === "status").after, "HTTP 500");
  assert.deepEqual(result.changes.map((change) => change.kind).sort(), [
    "h1_changed",
    "schema_removed",
    "title_changed"
  ]);
  assert.deepEqual(
    result.recovered.map((change) => change.pageLabel),
    ["/gone"]
  );
  assert.equal(buildPageChanges(before, before).critical.length + buildPageChanges(before, before).changes.length, 0);
  assert.equal(buildPageChanges(after, null).status, "first_run");

  const delta = buildReportDelta({ ...after, id: "r2", score: 80 }, { ...before, score: 90 });
  assert.equal(delta.pageChanges.criticalCount, 4);
  assert.deepEqual(teaseReport({ id: "r2", reportDelta: delta }).pageChanges, {
    status: "locked",
    critical: 4,
    changes: 3
  });
  const slack = slackMessage("audit.completed", {
    report: { id: "r2", url: "https://shop.example/", score: 80, report_delta: delta }
  });
  assert.match(slack.text, /^Critical SEO change on shop\.example/);
  assert.match(slack.blocks[1].text.text, /4 critical changes/);
});

test("the audit email leads with critical changes, and a locked account sees only the count", async () => {
  const { buildAuditEmail } = await import("../worker/lib/audit-emails.js");
  const before = { id: "r1", pages: [page("/a")] };
  const after = { pages: [page("/a", { reasons: [{ code: "noindex", label: "Robots meta tag says noindex" }] })] };
  const report = { id: "r2", url: "https://shop.example/", score: 70, findings: [], ...after };
  report.reportDelta = buildReportDelta(report, before);
  const args = { report, job: { schedule_id: "s1" }, appOrigin: "https://seofixkit.com", unsubscribeUrl: "u" };
  const open = buildAuditEmail({ ...args, locked: false });
  assert.equal(open.subject, "shop.example: 1 critical change since the last check");
  assert.match(open.text, /Critical changes since last check:\n- \/a now says noindex/);
  const locked = buildAuditEmail({ ...args, locked: true });
  assert.doesNotMatch(locked.text, /\/a now says noindex/);
  assert.match(locked.html, /1 page on (?:<span style="white-space:nowrap">)?shop\.example(?:<\/span>)? changed/);
});
