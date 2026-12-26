import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import fs from "node:fs";
import test from "node:test";
import { app } from "../worker/index.js";
import { hasAgencyExtras } from "../worker/lib/paid-features.js";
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

const LISTED_PLANS = {
  DODO_SEOFIXKIT_PRODUCT_FIX_PACK_ID: "pdt_fix",
  DODO_SEOFIXKIT_PRODUCT_MONITORING_ID: "pdt_pro",
  DODO_SEOFIXKIT_PRODUCT_AGENCY_ID: "pdt_agency"
};

test("the pricing page lists a keyed feature only once its keys are set, in both looks", async () => {
  const db = createTestD1();
  for (const cookie of ["sfk_look=old", "sfk_look=new"]) {
    const page = async (env) => {
      const response = await call(
        db,
        "/pricing",
        null,
        { ...TEASER, ...LISTED_PLANS, ...env },
        { headers: { cookie } }
      );
      const html = await response.text();
      return html.slice(html.indexOf("<main"), html.indexOf("</main>"));
    };
    const bare = await page({});
    for (const label of ["AI answer tracking", "Google rank tracking", "GitHub pull request", "Monthly search volume"])
      assert.ok(!bare.includes(label), `${cookie}: ${label} is listed with no keys set`);

    const keyed = await page({ SERPER_API_KEY: "k", AI_VISIBILITY_OPENAI_API_KEY: "k" });
    assert.ok(keyed.includes("Google rank tracking and keyword difficulty"), cookie);
    assert.ok(keyed.includes("AI answer tracking"), cookie);
    assert.ok(!keyed.includes("GitHub pull request"), `${cookie}: GitHub PRs stay off without the GitHub App secrets`);
  }
});

test("branded reports and the widget come with Agency Workspace, and only older Fix Packs keep them", async () => {
  const db = createTestD1();
  const fixPack = (id, owner, paidAt, extra = {}) =>
    db.seed("fix_requests", {
      id,
      report_id: `r-${id}`,
      owner_email: owner,
      target_url: "https://acme-widgets.example/",
      target_host: "acme-widgets.example",
      status: "paid",
      paid_at: paidAt,
      created_at: paidAt,
      updated_at: paidAt,
      ...extra
    });
  fixPack("old", "old@example.com", "2026-12-04T23:59:59Z");
  fixPack("new", "new@example.com", "2026-12-05T00:00:00Z");
  fixPack("refunded", "refunded@example.com", "2026-11-20T10:00:00Z", { refunded_at: "2026-11-21T10:00:00Z" });
  db.seed("offer_entitlements", {
    id: "ent-agency",
    owner_email: "agency@example.com",
    offer_key: "agency_workspace",
    status: "active",
    source: "dodo_subscription",
    created_at: "2026-12-10T00:00:00Z",
    updated_at: "2026-12-10T00:00:00Z"
  });
  db.seed("offer_entitlements", {
    id: "ent-pro",
    owner_email: "pro@example.com",
    offer_key: "proof_monitoring",
    status: "active",
    source: "dodo_subscription",
    created_at: "2026-12-10T00:00:00Z",
    updated_at: "2026-12-10T00:00:00Z"
  });
  const env = { WAITLIST_DB: db };
  const expected = {
    "old@example.com": true,
    "new@example.com": false,
    "refunded@example.com": false,
    "agency@example.com": true,
    "pro@example.com": false,
    "nobody@example.com": false
  };
  for (const [owner, has] of Object.entries(expected)) assert.equal(await hasAgencyExtras(env, owner), has, owner);
  assert.equal(await hasAgencyExtras(env, "nobody@example.com", { accessMode: "founder-override" }), true);
});
