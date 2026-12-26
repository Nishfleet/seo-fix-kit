import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import test from "node:test";
import { app } from "../worker/index.js";
import { buildHomeDigest } from "../shared/home-digest.js";
import { homeSiteFields } from "../shared/site-progress.js";
import { backfillReportCounts } from "../worker/lib/report-counts.js";
import { toFixChange, toFixChangeTotal } from "../src/lib/home-summary.js";
import { createTestD1 } from "./support/d1.mjs";

const SITE = "https://units.example/";
const finding = (path, title, severity = "warning") => ({ title, severity, pageUrl: `https://units.example${path}` });
const twoChecks = [
  { score: 60, issues: 314, createdAt: "2026-12-15T09:00:00.000Z" },
  { score: 55, issues: 412, createdAt: "2026-12-22T09:00:00.000Z" }
];

test("the To fix change is the change in problems, never in page instances", () => {
  const site = { host: "units.example", points: twoChecks, toFix: 7, toFixBefore: 6 };
  assert.equal(toFixChange(site), 1);
  assert.equal(toFixChange({ ...site, toFixBefore: 9 }), -2);
  assert.equal(toFixChange({ ...site, toFixBefore: null, changes: { brokeCount: 2, fixedCount: 3 } }), -1);
  assert.equal(toFixChange({ ...site, toFixBefore: null, changes: null }), null);
  assert.equal(toFixChange({ ...site, points: twoChecks.slice(1) }), null);
});

test("Home's To fix change is shown only when every site checked twice has a count from before", () => {
  const known = [
    { host: "a.example", points: twoChecks, toFix: 7, toFixBefore: 6 },
    { host: "b.example", points: twoChecks, toFix: 5, toFixBefore: 8 },
    { host: "c.example", points: twoChecks.slice(1), toFix: 2 }
  ];
  assert.equal(toFixChangeTotal(known), -2);
  assert.equal(toFixChangeTotal([...known, { host: "d.example", points: twoChecks, toFix: 3 }]), null);
  assert.equal(toFixChangeTotal([known[2]]), null);
});

test("the digest stores the problem count at the check before, and a first check stores none", () => {
  const previous = {
    id: "before",
    url: SITE,
    findings: [finding("/a", "Slow page on /a"), finding("/b", "Slow page on /b"), finding("/", "Missing title")]
  };
  const report = { url: SITE, findings: [finding("/a", "Slow page on /a"), finding("/c", "Slow page on /c")] };
  assert.equal(buildHomeDigest(report, previous, { status: "ready" }).toFixBefore, 2);
  assert.equal(buildHomeDigest(report).toFixBefore, null);
});

test("a site's count from before comes from its latest digest, and only once it has two checks", () => {
  const site = { host: "units.example", points: twoChecks };
  assert.equal(homeSiteFields(site, { home: { toFix: 7, toFixBefore: 6 } }).toFixBefore, 6);
  assert.equal(homeSiteFields(site, { home: { toFix: 7 } }).toFixBefore, null);
  assert.equal(homeSiteFields({ ...site, points: twoChecks.slice(1) }, { home: { toFixBefore: 4 } }).toFixBefore, null);
});

test("an older report is counted with the previous report's problem count, not its finding count, and saved", async () => {
  const db = createTestD1();
  const owner = "units@example.com";
  const token = randomBytes(32).toString("hex");
  db.insert("beta_sessions", {
    token_hash: createHash("sha256").update(token).digest("hex"),
    owner_email: owner,
    created_at: new Date().toISOString(),
    expires_at: new Date(Date.now() + 86_400_000).toISOString(),
    last_seen_at: new Date().toISOString(),
    access_mode: "self-serve"
  });
  const seed = (id, createdAt, score, findings) => {
    db.seed("audit_reports", {
      id,
      url: SITE,
      origin: "https://units.example",
      owner_email: owner,
      target_host: "units.example",
      score,
      summary_json: JSON.stringify({ totalFindings: findings.length }),
      report_json: JSON.stringify({ url: SITE, score, findings }),
      created_at: createdAt,
      updated_at: createdAt,
      expires_at: "2099-01-01T00:00:00.000Z"
    });
    db.seed("score_history", {
      owner_email: owner,
      report_id: id,
      url: SITE,
      target_host: "units.example",
      score,
      total_findings: findings.length,
      created_at: createdAt
    });
  };
  const pages = (title, count) =>
    Array.from({ length: count }, (_, index) => finding(`/p/${index}`, `${title} on /p/${index}`));
  seed("units-older-0001", "2026-12-15T09:00:00.000Z", 60, [...pages("Product schema has no price", 40)]);
  seed("units-newer-0002", "2026-12-22T09:00:00.000Z", 55, [
    ...pages("Product schema has no price", 30),
    ...pages("Images have no width and height", 50)
  ]);
  db.sqlite.exec("UPDATE audit_reports SET counts_due = 1");
  await backfillReportCounts({ WAITLIST_DB: db });
  const response = await app.fetch(
    new Request("https://seofixkit.com/api/account/summary", { headers: { cookie: `sfk_beta_session=${token}` } }),
    { WAITLIST_DB: db },
    { waitUntil() {}, passThroughOnException() {} }
  );
  assert.equal(response.status, 200);
  const [site] = (await response.json()).progress;
  assert.equal(site.toFix, 2);
  assert.equal(site.toFixBefore, 1);
  assert.equal(toFixChange(site), 1);
  const saved = await db
    .prepare("SELECT summary_json FROM audit_reports WHERE id = ?")
    .bind("units-newer-0002")
    .first();
  assert.equal(JSON.parse(String(saved?.summary_json)).home.toFixBefore, 1);
});
