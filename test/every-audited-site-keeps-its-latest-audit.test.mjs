import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import test from "node:test";
import { app } from "../worker/index.js";
import { createTestD1 } from "./support/d1.mjs";

const OWNER = "owner@example.com";
const D1_MAX_BOUND_PARAMS = 100;
const sha256 = (value) => createHash("sha256").update(value).digest("hex");
const at = (minutes) => new Date(Date.UTC(2026, 0, 1) + minutes * 60_000).toISOString();

/** @param {{ host: string, checks: number }[]} sites listed oldest first: every audit of one site is older than every audit of the next */
function account(sites) {
  const db = createTestD1();
  const statements = [];
  db.beforeStatement = (sql, values) => {
    if (!sql.includes("INSERT INTO api_latency")) statements.push(sql);
    if (values.length > D1_MAX_BOUND_PARAMS) throw new Error("D1_ERROR: too many SQL variables");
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
  let minute = 0;
  for (const { host, checks } of sites) {
    for (let check = 0; check < checks; check += 1) {
      const id = `${host}-${check}`;
      minute += 1;
      db.seed("audit_reports", {
        id,
        url: `https://${host}/`,
        owner_email: OWNER,
        target_host: host,
        score: 70,
        summary_json: JSON.stringify({ pagesScanned: 40, home: { toFix: 3, toFixBefore: 4, fixNextComplete: true } }),
        report_json: JSON.stringify({ score: 70, findings: [] }),
        created_at: at(minute),
        expires_at: "2099-01-01T00:00:00.000Z"
      });
      db.seed("score_history", {
        owner_email: OWNER,
        report_id: id,
        url: `https://${host}/`,
        target_host: host,
        score: 70,
        created_at: at(minute)
      });
    }
  }
  const summary = async () => {
    statements.length = 0;
    const response = await app.fetch(
      new Request("https://seofixkit.com/api/account/summary", { headers: { cookie: `sfk_beta_session=${token}` } }),
      { WAITLIST_DB: db },
      { waitUntil() {}, passThroughOnException() {} }
    );
    assert.equal(response.status, 200);
    const body = await response.json();
    const queries = statements.filter((sql) => !sql.includes("api_latency")).length;
    return { progress: body.progress, queries };
  };
  return { db, summary };
}

const many = (count, checks) =>
  Array.from({ length: count }, (_, index) => ({ host: `site-${index}.example`, checks }));

test("an account with more than 25 audited sites shows the latest audit of every one", async () => {
  const sites = many(110, 2);
  const { db, summary } = account(sites);
  db.seed("site_notes", {
    id: "note-1",
    owner_email: OWNER,
    site_host: "site-0.example",
    day: "2026-01-01",
    text: "Launched the new homepage",
    created_at: at(1)
  });
  const { progress } = await summary();
  assert.equal(progress.length, sites.length);
  for (const site of progress) {
    assert.equal(site.checks, 2, site.host);
    assert.equal(site.toFix, 3, site.host);
    assert.equal(site.reportPath, `/beta/reports/${site.host}-1`);
  }
  const oldest = progress.find((site) => site.host === "site-0.example");
  assert.deepEqual(
    oldest.notes.filter((note) => note.kind === "note").map((note) => note.text),
    ["Launched the new homepage"]
  );
});

test("a site with one old audit keeps it when busier sites fill the score history", async () => {
  const { summary } = account([{ host: "quiet.example", checks: 1 }, ...many(26, 120)]);
  const { progress } = await summary();
  const quiet = progress.find((site) => site.host === "quiet.example");
  assert.equal(quiet?.reportPath, "/beta/reports/quiet.example-0");
});

test("the account summary runs as many queries for sixty sites as for three", async () => {
  const few = await account(many(3, 2)).summary();
  const lots = await account(many(60, 2)).summary();
  assert.equal(lots.queries, few.queries);
});
