import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import test from "node:test";
import { homeTitle, toFixTotal } from "../src/lib/home-summary.js";
import { app } from "../worker/index.js";
import { runScheduledTasks, scheduledTasks } from "../worker/lib/scheduled.js";
import { createTestD1 } from "./support/d1.mjs";

const OWNER = "owner@example.com";
const sha256 = (value) => createHash("sha256").update(value).digest("hex");
const at = (minutes) => new Date(Date.UTC(2026, 0, 1) + minutes * 60_000).toISOString();

const finding = (title, path) => ({
  id: `${title}-${path}`,
  severity: "warning",
  title: `${title} on ${path}`,
  pageUrl: `https://shop.example${path}`
});

/** @param {number} sites each with one report saved before its problem count was stored: 2 problems on 5 pages */
function account(sites) {
  const db = createTestD1();
  const statements = [];
  db.beforeStatement = (sql) => {
    if (!sql.includes("INSERT INTO api_latency")) statements.push(sql);
  };
  const token = randomBytes(32).toString("hex");
  const now = new Date().toISOString();
  db.insert("beta_sessions", {
    token_hash: sha256(token),
    owner_email: OWNER,
    created_at: now,
    expires_at: new Date(Date.now() + 86_400_000).toISOString(),
    last_seen_at: now,
    access_mode: "self-serve"
  });
  for (let index = 0; index < sites; index += 1) {
    const host = `site-${index}.example`;
    const findings = [
      ...["/a", "/b", "/c"].map((path) => finding("Product schema has no price", path)),
      ...["/a", "/b"].map((path) => finding("Images have no width and height", path))
    ];
    db.seed("audit_reports", {
      id: `report-${index}`,
      url: `https://${host}/`,
      owner_email: OWNER,
      target_host: host,
      score: 70,
      summary_json: JSON.stringify({ pagesScanned: 40, totalFindings: findings.length }),
      report_json: JSON.stringify({ url: `https://${host}/`, score: 70, findings }),
      created_at: at(index),
      expires_at: "2099-01-01T00:00:00.000Z"
    });
    db.seed("score_history", {
      owner_email: OWNER,
      report_id: `report-${index}`,
      url: `https://${host}/`,
      target_host: host,
      score: 70,
      total_findings: findings.length,
      created_at: at(index)
    });
  }
  db.sqlite.exec(
    readFileSync(new URL("../migrations/0289_report_counts_due.sql", import.meta.url), "utf8")
      .split(";")
      .find((statement) => statement.includes("UPDATE audit_reports"))
  );
  const get = async (path) => {
    statements.length = 0;
    const response = await app.fetch(
      new Request(`https://seofixkit.com${path}`, { headers: { cookie: `sfk_beta_session=${token}` } }),
      { WAITLIST_DB: db },
      { waitUntil() {}, passThroughOnException() {} }
    );
    assert.equal(response.status, 200);
    return { body: await response.json(), queries: statements.length };
  };
  const summary = () => get("/api/account/summary");
  const counts = async () => (await summary()).body.progress.map((site) => site.toFix);
  const job = () => {
    const env = { WAITLIST_DB: db };
    return runScheduledTasks(
      env,
      scheduledTasks(env).filter(([name]) => name === "backfillReportCounts")
    );
  };
  return { db, get, summary, counts, job };
}

test("Home's problem counts are the same on every reload of an account with older reports", async () => {
  const { summary, counts } = account(10);
  const first = await counts();
  assert.deepEqual(await counts(), first);
  assert.deepEqual(await counts(), first);
  const { progress } = (await summary()).body;
  assert.ok(progress.every((site) => site.toFixPending));
});

test("the scheduled job counts older reports once, and the counts then stay", async () => {
  const { db, get, summary, counts, job } = account(10);
  await job();
  assert.deepEqual(await counts(), Array(10).fill(2));
  assert.deepEqual(await counts(), Array(10).fill(2));
  assert.ok((await summary()).body.progress.every((site) => !site.toFixPending));
  assert.deepEqual(
    (await get("/api/reports")).body.reports.map((report) => report.toFix),
    Array(10).fill(2)
  );
  assert.equal(db.rows("SELECT COUNT(*) AS due FROM audit_reports WHERE counts_due = 1")[0].due, 0);
});

test("the account summary runs as many queries for thirty older reports as for three", async () => {
  const few = await account(3).summary();
  const lots = await account(30).summary();
  assert.equal(lots.queries, few.queries);
});

test("the job keeps a count a report already had and fills in only what was missing", async () => {
  const { db, summary, job } = account(1);
  db.sqlite.exec(`UPDATE audit_reports SET summary_json = json_set(summary_json, '$.home', json_object('toFix', 7))`);
  await job();
  const [site] = (await summary()).body.progress;
  assert.equal(site.toFix, 7);
});

test("no problem total is shown while a site's report is still waiting to be counted", () => {
  const sites = [{ toFix: 4 }, { toFix: null, issuesNow: 90, toFixPending: true }];
  assert.equal(toFixTotal(sites), null);
  assert.equal(toFixTotal(sites.slice(0, 1)), 4);
  const title = homeTitle({ now: 70, before: null, checks: 1, sites: 2, period: "", problems: null, falling: [] });
  assert.deepEqual(title, { lead: "Your first check is done.", rest: "Score 70." });
});
