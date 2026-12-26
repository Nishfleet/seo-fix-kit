import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import test from "node:test";
import { app } from "../worker/index.js";
import { backfillReportCounts } from "../worker/lib/report-counts.js";
import { createTestD1 } from "./support/d1.mjs";

const ORIGIN = "https://seofixkit.com";
const OWNER = "owner@example.com";
const SITE = "https://fixnext.example/";
const ctx = { waitUntil() {}, passThroughOnException() {} };
const sha256 = (value) => createHash("sha256").update(value).digest("hex");
const finding = (id, title, severity) => ({ id, title, severity, pageUrl: SITE });

function seedReport(db, id, createdAt, score, report) {
  db.seed("audit_reports", {
    id,
    url: SITE,
    origin: "https://fixnext.example",
    owner_email: OWNER,
    target_host: "fixnext.example",
    score,
    summary_json: JSON.stringify({ totalFindings: report.findings.length }),
    report_json: JSON.stringify({ url: SITE, score, ...report }),
    created_at: createdAt,
    updated_at: createdAt,
    expires_at: "2099-01-01T00:00:00.000Z"
  });
  db.seed("score_history", {
    owner_email: OWNER,
    report_id: id,
    url: SITE,
    target_host: "fixnext.example",
    score,
    total_findings: report.findings.length,
    created_at: createdAt
  });
}

test("Home's Fix next comes from the newest report, in its To fix order, not from older repair items", async () => {
  const db = createTestD1();
  const token = randomBytes(32).toString("hex");
  db.insert("beta_sessions", {
    token_hash: sha256(token),
    owner_email: OWNER,
    created_at: new Date().toISOString(),
    expires_at: new Date(Date.now() + 86_400_000).toISOString(),
    last_seen_at: new Date().toISOString(),
    access_mode: "self-serve"
  });
  seedReport(db, "fixnext-older-0001", "2026-12-21T09:00:00.000Z", 75, {
    findings: [
      finding("old-1", "Faceted or variant URLs are crawlable", "warning"),
      finding("old-2", "Sitemap URLs are not linked in the rendered crawl sample", "warning")
    ],
    repairPlan: [{ title: "Faceted or variant URLs are crawlable", scoreGain: 5 }]
  });
  seedReport(db, "fixnext-newer-0002", "2026-12-22T09:00:00.000Z", 73, {
    findings: [
      finding("new-1", "Slow rendered load on /", "warning"),
      finding("new-2", "Accessibility barriers", "warning"),
      finding("new-3", "Thin meta description", "notice")
    ],
    repairPlan: [
      { title: "Search Console reports sitemap problems" },
      { title: "Slow rendered load on /", scoreGain: 5 },
      { title: "Accessibility barriers", scoreGain: 5 }
    ]
  });
  db.sqlite.exec("UPDATE audit_reports SET counts_due = 1");
  await backfillReportCounts({ WAITLIST_DB: db });
  const response = await app.fetch(
    new Request(`${ORIGIN}/api/account/summary`, { headers: { cookie: `sfk_beta_session=${token}` } }),
    { WAITLIST_DB: db },
    ctx
  );
  assert.equal(response.status, 200);
  const summary = await response.json();
  const [site] = summary.progress;
  assert.equal(site.reportPath, "/beta/reports/fixnext-newer-0002");
  assert.equal(site.checks, 2);
  assert.deepEqual(
    site.fixNext.map((fix) => [fix.title, fix.points]),
    [
      ["Slow rendered load", 5],
      ["Accessibility barriers", 5],
      ["Thin meta description", 1]
    ]
  );
  const saved = await db
    .prepare("SELECT summary_json FROM audit_reports WHERE id = ?")
    .bind("fixnext-newer-0002")
    .first();
  assert.equal(JSON.parse(String(saved?.summary_json)).home.fixNext.length, 3);
});
