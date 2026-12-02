import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import fs from "node:fs";
import test from "node:test";
import { extractDodoSubscription } from "../shared/dodo.js";
import { processDodoSubscriptionWebhook } from "../worker/routes/billing.js";
import { app } from "../worker/index.js";
import { processAuditJob } from "../worker/routes/audits.js";
import { createTestD1 } from "./support/d1.mjs";

const ORIGIN = "https://seofixkit.com";
const OWNER = "owner@example.com";
const DAY = 86_400_000;
const iso = (daysAgo) => new Date(Date.now() - daysAgo * DAY).toISOString();
const ctx = { waitUntil() {}, passThroughOnException() {} };
const DODO = {
  DODO_SEOFIXKIT_API_KEY: "test-key",
  DODO_SEOFIXKIT_WEBHOOK_SECRET: "whsec_dGVzdA==",
  DODO_SEOFIXKIT_BRAND_ID: "brand-1",
  DODO_SEOFIXKIT_ENVIRONMENT: "test",
  DODO_SEOFIXKIT_PRODUCT_MONITORING_ID: "pdt_monitoring",
  DODO_SEOFIXKIT_PRODUCT_AGENCY_ID: "pdt_agency"
};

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

const postJson = (db, path, session, env) =>
  call(db, path, session, env, { method: "POST", body: "{}", headers: { "content-type": "application/json" } });

function agencySubscription(status = "active", overrides = {}) {
  return extractDodoSubscription({
    subscription_id: "sub-agency-1",
    status,
    brand_id: "brand-1",
    customer: { email: OWNER },
    product_cart: [{ product_id: "pdt_agency", quantity: 1 }],
    current_period_start: iso(0),
    current_period_end: iso(-30),
    metadata: { product_key: "seofixkit_agency_workspace", offer_key: "agency_workspace", owner_email: OWNER },
    ...overrides
  });
}

const paidOwners = (db) => db.rows("SELECT owner_email FROM paid_owners").map((row) => row.owner_email);

test("Agency checkout stays closed until its Dodo product is configured", async () => {
  const db = createTestD1();
  const session = signIn(db);
  const withoutAgency = { ...DODO, DODO_SEOFIXKIT_PRODUCT_AGENCY_ID: "" };
  const response = await postJson(db, "/api/beta/agency-checkout", session, withoutAgency);
  assert.equal(response.status, 503);
  assert.equal((await response.json()).code, "AGENCY_CHECKOUT_NOT_CONFIGURED");
  assert.equal((await postJson(db, "/api/beta/agency-checkout", null, DODO)).status, 401);
});

test("Agency checkout opens one Dodo session per owner and reuses it", async () => {
  const db = createTestD1();
  const session = signIn(db);
  const requests = [];
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url, options = {}) => {
    requests.push({ url: String(url), body: JSON.parse(options.body || "{}") });
    return Response.json({ checkout_url: "https://test.checkout.dodopayments.com/session-a", session_id: "cs_a" });
  };
  try {
    const first = await (await postJson(db, "/api/beta/agency-checkout", session, DODO)).json();
    const second = await (await postJson(db, "/api/beta/agency-checkout", session, DODO)).json();
    assert.equal(first.mode, "checkout");
    assert.equal(second.checkoutUrl, first.checkoutUrl);
    assert.equal(requests.length, 1, "the second click reuses the open checkout");
    assert.deepEqual(requests[0].body.product_cart, [{ product_id: "pdt_agency", quantity: 1 }]);
    assert.equal(requests[0].body.metadata.product_key, "seofixkit_agency_workspace");
    assert.equal(requests[0].body.metadata.offer_key, "agency_workspace");
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("an Agency subscription unlocks the paid perks and loses them when cancelled", async () => {
  const db = createTestD1();
  const env = { WAITLIST_DB: db, ...DODO };
  assert.deepEqual(paidOwners(db), []);

  const active = await processDodoSubscriptionWebhook(env, "subscription.active", agencySubscription(), "wh_a1");
  assert.equal(active.ok, true);
  assert.equal(active.offerKey, "agency_workspace");
  assert.deepEqual(paidOwners(db), [OWNER], "branding, report domains and the widget read paid_owners");
  const [row] = db.rows("SELECT * FROM offer_entitlements WHERE owner_email = ?", OWNER);
  assert.equal(row.product_id, "pdt_agency");
  assert.equal(JSON.parse(row.limits_json).clientSites, 25);
  assert.equal(
    db.rows("SELECT offer_key FROM offer_entitlement_events WHERE owner_email = ?", OWNER).at(-1).offer_key,
    "agency_workspace"
  );

  const session = signIn(db);
  const branding = await (await call(db, "/api/branding", session, DODO)).json();
  assert.equal(branding.unlocked, true);

  await processDodoSubscriptionWebhook(env, "subscription.cancelled", agencySubscription("cancelled"), "wh_a2");
  assert.deepEqual(paidOwners(db), []);
});

test("a subscription event for the wrong product or plan grants nothing", async () => {
  const db = createTestD1();
  const env = { WAITLIST_DB: db, ...DODO };
  const wrongProduct = agencySubscription("active", { product_cart: [{ product_id: "pdt_monitoring", quantity: 1 }] });
  assert.equal((await processDodoSubscriptionWebhook(env, "subscription.active", wrongProduct, "w1")).ok, true);
  const wrongOffer = agencySubscription("active", {
    metadata: { product_key: "seofixkit_agency_workspace", offer_key: "proof_monitoring", owner_email: OWNER }
  });
  assert.equal(
    (await processDodoSubscriptionWebhook(env, "subscription.active", wrongOffer, "w2")).reason,
    "offer_key_mismatch"
  );
  const unknownKey = agencySubscription("active", {
    metadata: { product_key: "constructor", offer_key: "agency_workspace", owner_email: OWNER }
  });
  assert.equal(
    (await processDodoSubscriptionWebhook(env, "subscription.active", unknownKey, "w3")).reason,
    "product_key_mismatch"
  );
  assert.deepEqual(db.rows("SELECT status FROM offer_entitlements WHERE status = 'active'"), []);
  assert.deepEqual(paidOwners(db), []);
});

test("an active plan unlocks the fix files on every report", async () => {
  const db = createTestD1();
  const report = JSON.parse(fs.readFileSync(new URL("../e2e/fixtures/report.json", import.meta.url), "utf8"));
  db.insert("audit_reports", {
    id: "acme-report-0001",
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
  const session = signIn(db);
  assert.equal((await call(db, "/api/reports/acme-report-0001/fix-kit.zip", session)).status, 402);
  db.insert("offer_entitlements", {
    id: "ent-1",
    owner_email: OWNER,
    offer_key: "proof_monitoring",
    status: "active",
    source: "dodo_subscription",
    created_at: iso(0),
    updated_at: iso(0)
  });
  assert.equal((await call(db, "/api/reports/acme-report-0001/fix-kit.zip", session)).status, 200);
  await db
    .prepare("UPDATE offer_entitlements SET status = 'cancelled', revoked_at = ? WHERE id = 'ent-1'")
    .bind(iso(0))
    .run();
  assert.equal((await call(db, "/api/reports/acme-report-0001/fix-kit.zip", session)).status, 402);
});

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

test("with teaser reports off, every account still sees the full report", async () => {
  const db = createTestD1();
  seedReport(db);
  const session = signIn(db);
  const full = await (await call(db, "/api/reports/acme-report-0002", session)).json();
  assert.ok(full.findings.length);
  assert.equal((await call(db, "/api/reports/acme-report-0002/brief.md", session)).status, 200);
});

test("the free page check and the audit email tease without naming the problems", async () => {
  const { buildPublicCheckResponse } = await import("../worker/routes/public-check.js");
  const { buildAuditEmail } = await import("../worker/lib/audit-emails.js");
  const report = JSON.parse(fs.readFileSync(new URL("../e2e/fixtures/report.json", import.meta.url), "utf8"));
  const check = buildPublicCheckResponse(report, { teaser: true });
  assert.equal(check.teaser, true);
  assert.equal(check.fixPrompt, "");
  assert.ok(check.findings.length);
  for (const finding of check.findings)
    assert.deepEqual(Object.keys(finding).sort(), ["area", "locked", "scoreGain", "severity"]);
  const email = buildAuditEmail({ report: { ...report, id: "r1" }, job: {}, locked: true });
  for (const finding of report.findings) {
    assert.equal(email.text.includes(finding.title), false, "the email names no problem");
    assert.equal(email.html.includes(finding.fix), false, "the email gives no fix");
  }
  assert.match(email.text, /Where the problems are:/);
});

test("the early-bird saving runs 30 days from launch against the real later price", async () => {
  const { earlyBirdOffer } = await import("../shared/early-bird.js");
  const { pricingHtml } = await import("../worker/routes/pages.js");
  assert.equal(earlyBirdOffer("", new Date("2026-12-05")), null, "no offer before a launch date is set");
  assert.equal(earlyBirdOffer("2026-12-10", new Date("2026-12-05")), null, "no offer before launch");
  const during = earlyBirdOffer("2026-12-10", new Date("2026-12-20"));
  assert.equal(during.savePercent, 67);
  assert.equal(during.endsLabel, "8 Jan 2027", "the last day of a 30-day window starting 10 Dec");
  assert.equal(earlyBirdOffer("2026-12-10", new Date("2027-01-09T00:00:00Z")), null, "gone on day 31");
  assert.equal(earlyBirdOffer("2026-12-10", new Date("2026-12-20"), { price: 99, regularPrice: 99, days: 30 }), null);
  const { publicPlans } = await import("../worker/lib/plan-pricing.js");
  const env = { SEOFIXKIT_LAUNCH_DATE: "2026-12-10", DODO_SEOFIXKIT_PRODUCT_FIX_PACK_ID: "pdt_fix" };
  const page = (pageEnv, now) => pricingHtml(ORIGIN, publicPlans(pageEnv, { now }));
  assert.match(
    page(env, new Date("2026-12-20")),
    /Early bird: save 67%<\/span> Regular price <s>\$299<\/s>\. Offer ends 8 Jan 2027\./
  );
  assert.doesNotMatch(page(env, new Date("2027-01-10")), /Early bird/);
  assert.match(page(env, new Date("2027-01-10")), /<strong>\$299<\/strong>/, "day 31 shows the regular price");
  assert.doesNotMatch(page({ DODO_SEOFIXKIT_PRODUCT_FIX_PACK_ID: "pdt_fix" }, new Date("2026-12-20")), /Early bird/);
});

test("a teaser-mode audit webhook carries the locked summary, not the findings", async (t) => {
  const db = createTestD1();
  const session = signIn(db);
  const report = JSON.parse(fs.readFileSync(new URL("../e2e/fixtures/report.json", import.meta.url), "utf8"));
  const posts = [];
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url, init = {}) => {
    const href = String(url);
    if (href.startsWith("https://cloudflare-dns.com/"))
      return Response.json({ Answer: [{ type: 1, data: "54.1.2.3" }] });
    posts.push({ url: href, body: String(init.body || "") });
    return new Response("ok");
  };
  t.after(() => {
    globalThis.fetch = realFetch;
  });
  const env = { WAITLIST_DB: db, SEOFIXKIT_API_WEBHOOK_SECRET: "test-webhook-seed", ...TEASER };
  const added = await call(db, "/api/developer/webhooks", session, env, {
    method: "POST",
    headers: { "content-type": "application/json", "cf-connecting-ip": "203.0.113.7" },
    body: JSON.stringify({ url: "https://hooks.acme-widgets.example/seo" })
  });
  assert.equal(added.status, 200);
  db.insert("audit_jobs", {
    id: "11111111-1111-4111-8111-111111111111",
    owner_email: OWNER,
    owner_session_hash: "s",
    access_mode: "self-serve",
    target_url: report.url,
    target_host: new URL(report.url).hostname,
    max_pages: 2,
    status: "queued",
    created_at: iso(0),
    updated_at: iso(0)
  });
  await processAuditJob(env, "11111111-1111-4111-8111-111111111111", {
    appOrigin: ORIGIN,
    runAudit: async () => report
  });
  const delivered = posts.filter((post) => post.url === "https://hooks.acme-widgets.example/seo");
  assert.equal(delivered.length, 1);
  const payload = JSON.parse(delivered[0].body);
  assert.equal(payload.event, "audit.completed");
  assert.equal(payload.data.report.teaser, true);
  for (const finding of report.findings) {
    for (const field of ["title", "evidence", "fix", "snippet", "why"]) {
      if (finding[field]) assert.equal(delivered[0].body.includes(finding[field]), false, `webhook leaks ${field}`);
    }
  }
});

test("with teaser reports on, buying a plan turns on weekly monitoring for the last audited site, and free accounts get none", async () => {
  const db = createTestD1();
  const env = { WAITLIST_DB: db, ...DODO, SEOFIXKIT_TEASER_REPORTS: "true" };
  db.insert("site_claims", {
    id: "claim-1",
    owner_email: OWNER,
    host: "shop.example.com",
    verification_token: "t",
    status: "verified",
    created_at: iso(2),
    updated_at: iso(2),
    verified_at: iso(2)
  });
  db.insert("audit_jobs", {
    id: "job-1",
    owner_email: OWNER,
    access_mode: "self-serve",
    target_url: "https://shop.example.com/",
    target_host: "shop.example.com",
    max_pages: 10,
    status: "completed",
    created_at: iso(1),
    updated_at: iso(1),
    completed_at: iso(1)
  });
  const session = signIn(db);
  const refused = await call(db, "/api/audit/schedules", session, env, {
    method: "POST",
    body: JSON.stringify({ url: "https://shop.example.com/" }),
    headers: { "content-type": "application/json" }
  });
  assert.ok(refused.status >= 400 && refused.status < 500, `free accounts cannot add monitors (${refused.status})`);
  assert.equal(db.rows("SELECT id FROM audit_schedules").length, 0);

  const active = await processDodoSubscriptionWebhook(env, "subscription.active", agencySubscription(), "wh_m1");
  assert.equal(active.ok, true);
  const schedules = db.rows(
    "SELECT target_host, interval_days, status FROM audit_schedules WHERE owner_email = ?",
    OWNER
  );
  assert.deepEqual(schedules, [{ target_host: "shop.example.com", interval_days: 7, status: "active" }]);

  await processDodoSubscriptionWebhook(env, "subscription.renewed", agencySubscription(), "wh_m2");
  assert.equal(db.rows("SELECT id FROM audit_schedules").length, 1, "a renewal does not add a second monitor");
});
