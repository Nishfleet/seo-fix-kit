import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import fs from "node:fs";
import test from "node:test";
import { app } from "../worker/index.js";
import { createTestD1 } from "./support/d1.mjs";

const ORIGIN = "https://seofixkit.com";
const OWNER = "owner@example.com";
const DAY = 86_400_000;
const iso = (daysAgo) => new Date(Date.now() - daysAgo * DAY).toISOString();
const ctx = { waitUntil() {}, passThroughOnException() {} };
function signIn(db, email = OWNER) {
  const token = randomBytes(32).toString("hex");
  db.insert("beta_sessions", {
    token_hash: createHash("sha256").update(token).digest("hex"),
    owner_email: email,
    created_at: iso(0),
    expires_at: iso(-1),
    last_seen_at: iso(0),
    access_mode: "self-serve"
  });
  return token;
}

const call = (db, path, session, env = {}, init = {}) =>
  app.fetch(
    new Request(`${ORIGIN}${path}`, {
      ...init,
      headers: { ...(session ? { cookie: `sfk_beta_session=${session}` } : {}), ...(init.headers || {}) }
    }),
    { WAITLIST_DB: db, ...env },
    ctx
  );

function seedReport(db) {
  const report = JSON.parse(fs.readFileSync(new URL("../e2e/fixtures/report.json", import.meta.url), "utf8"));
  db.insert("audit_reports", {
    id: "acme-report-0002",
    url: report.url,
    origin: report.origin,
    score: report.score,
    summary_json: "{}",
    report_json: JSON.stringify(report),
    created_at: iso(1),
    updated_at: iso(1),
    owner_email: OWNER,
    owner_session_hash: "s",
    target_host: new URL(report.url).hostname,
    expires_at: iso(-29)
  });
  return report;
}

const TEASER = { SEOFIXKIT_TEASER_REPORTS: "true" };

test("a teaser report shows real counts and areas but no problem, page, evidence or fix", async () => {
  const db = createTestD1();
  const report = seedReport(db);
  const session = signIn(db);
  const teaser = await (await call(db, "/api/reports/acme-report-0002", session, TEASER)).json();
  assert.equal(teaser.teaser, true);
  assert.equal(teaser.score, report.score);
  const problems = report.findings.filter((finding) => finding.severity !== "good");
  assert.equal(teaser.locked.total, problems.length, "the count is the real count");
  assert.equal(
    teaser.locked.critical + teaser.locked.warning + teaser.locked.notice,
    problems.length,
    "every problem is counted once"
  );
  const body = JSON.stringify(teaser);
  for (const finding of report.findings) {
    for (const field of ["title", "evidence", "fix", "snippet", "why"]) {
      if (finding[field]) assert.equal(body.includes(finding[field]), false, `teaser leaks ${field}`);
    }
  }
  assert.equal(body.includes("acme-widgets.example/about"), false, "teaser leaks no page URL beyond the audited one");
  for (const path of ["brief.md", "remediation-brief.json", "repair-queue", "collaboration", "shares"]) {
    assert.equal((await call(db, `/api/reports/acme-report-0002/${path}`, session, TEASER)).status, 402, path);
  }
});

test("a plan, or a Fix Pack for that report, opens the full report", async () => {
  const db = createTestD1();
  seedReport(db);
  const session = signIn(db);
  db.insert("fix_requests", {
    id: "fr-2",
    report_id: "acme-report-0002",
    owner_email: OWNER,
    target_url: "https://acme-widgets.example/",
    target_host: "acme-widgets.example",
    status: "paid",
    created_at: iso(0),
    updated_at: iso(0)
  });
  const full = await (await call(db, "/api/reports/acme-report-0002", session, TEASER)).json();
  assert.equal(full.teaser, undefined);
  assert.ok(full.findings.length);

  const other = createTestD1();
  seedReport(other);
  const otherSession = signIn(other);
  other.insert("offer_entitlements", {
    id: "ent-2",
    owner_email: OWNER,
    offer_key: "agency_workspace",
    status: "active",
    source: "dodo_subscription",
    created_at: iso(0),
    updated_at: iso(0)
  });
  const viaPlan = await (await call(other, "/api/reports/acme-report-0002", otherSession, TEASER)).json();
  assert.ok(viaPlan.findings.length);
});

test("the pricing page lists a keyed feature only once its keys are set", async () => {
  const db = createTestD1();
  const page = async (env) => (await call(db, "/pricing", null, { ...TEASER, ...env })).text();
  const bare = await page({});
  for (const label of ["AI answer tracking", "Google rank tracking", "GitHub pull request", "Monthly search volume"])
    assert.ok(!bare.includes(label), `${label} is listed with no keys set`);

  const keyed = await page({ SERPER_API_KEY: "k", AI_VISIBILITY_OPENAI_API_KEY: "k" });
  assert.ok(keyed.includes("Google rank tracking and keyword difficulty"));
  assert.ok(keyed.includes("AI answer tracking"));
  assert.ok(!keyed.includes("GitHub pull request"), "GitHub PRs stay off without the GitHub App secrets");
});
