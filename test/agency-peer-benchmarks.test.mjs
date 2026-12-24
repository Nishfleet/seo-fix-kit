import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import test from "node:test";
import { app } from "../worker/index.js";
import { buildPeerAggregates, histogramPercentile, peerBenchmark, peerFields } from "../shared/peer-benchmark.js";
import { peerGroups } from "../worker/lib/agency-insights.js";
import { createTestD1 } from "./support/d1.mjs";

const ORIGIN = "https://seofixkit.com";
const OWNER = "agency@example.com";
const now = () => new Date().toISOString();
const daysAgo = (days) => new Date(Date.now() - days * 86_400_000).toISOString();
const later = (days) => new Date(Date.now() + days * 86_400_000).toISOString();
const ctx = { waitUntil() {}, passThroughOnException() {} };

function world() {
  const db = createTestD1();
  const token = randomBytes(32).toString("hex");
  db.insert("beta_sessions", {
    token_hash: createHash("sha256").update(token).digest("hex"),
    owner_email: OWNER,
    created_at: now(),
    expires_at: later(1),
    last_seen_at: now(),
    access_mode: "self-serve"
  });
  db.insert("offer_entitlements", {
    id: "ent-1",
    owner_email: OWNER,
    offer_key: "agency_workspace",
    status: "active",
    created_at: now(),
    updated_at: now()
  });
  const sent = [];
  const env = {
    WAITLIST_DB: db,
    SEOFIXKIT_EMAIL_FROM: "SEO Fix Kit <hello@seofixkit.com>",
    EMAIL: { send: async (message) => sent.push(message) }
  };
  const addReport = (id, report, createdAt, owner = OWNER) => {
    db.insert("audit_reports", {
      id,
      url: report.url,
      origin: new URL(report.url).origin,
      score: report.score,
      summary_json: "{}",
      report_json: JSON.stringify(report),
      created_at: createdAt,
      updated_at: createdAt,
      owner_email: owner,
      owner_session_hash: "s",
      target_host: new URL(report.url).hostname,
      expires_at: later(30)
    });
  };
  const call = (method, path, body, headers = {}) =>
    app.fetch(
      new Request(`${ORIGIN}${path}`, {
        method,
        headers: {
          cookie: `sfk_beta_session=${token}`,
          ...(body ? { "content-type": "application/json" } : {}),
          ...headers
        },
        body: body ? JSON.stringify(body) : undefined
      }),
      env,
      ctx
    );
  const publicCall = (method, path, form, ip = "203.0.113.9") =>
    app.fetch(
      new Request(`${ORIGIN}${path}`, {
        method,
        headers: {
          "cf-connecting-ip": ip,
          ...(form ? { "content-type": "application/x-www-form-urlencoded" } : {})
        },
        body: form ? new URLSearchParams(form).toString() : undefined
      }),
      env,
      ctx
    );
  const cookieRequest = (path) =>
    new Request(`${ORIGIN}${path}`, { method: "POST", headers: { cookie: `sfk_beta_session=${token}` } });
  return { db, env, call, publicCall, sent, addReport, cookieRequest };
}

test("peer benchmarks need 20 sites and fall back from template to platform to all", () => {
  const rows = (template, platform, count, score) => ({ template, platform, score, n: count });
  const issues = (template, platform, count, value) => ({ template, platform, issues: value, n: count });
  const groups = buildPeerAggregates(
    [rows("store", "shopify", 10, 50), rows("", "shopify", 15, 80), rows("", "", 5, 30)],
    [issues("store", "shopify", 10, 20), issues("", "shopify", 15, 5), issues("", "", 5, 40)]
  );
  assert.equal(groups.get("template:store").sites, 10);
  assert.equal(groups.get("platform:shopify").sites, 25);
  assert.equal(groups.get("all").sites, 30);
  const site = { template: "store", platform: "shopify", score: 70, issues: 10 };
  const peer = peerBenchmark(site, groups);
  assert.equal(peer.group, "platform:shopify");
  assert.equal(peer.scorePercentile, 40);
  assert.equal(peer.issuesPercentile, 40);
  assert.equal(peerBenchmark(site, groups, { minSites: 31 }), null);
  assert.equal(histogramPercentile({ 50: 4 }, 50), 50);
  assert.equal(histogramPercentile({}, 50), null);
  assert.deepEqual(
    peerFields({
      auditTemplate: { key: "store" },
      platformSeoAudit: { detectedPlatforms: [{ id: "wordpress" }, { id: "woocommerce", category: "ecommerce" }] }
    }),
    { template: "store", platform: "woocommerce" }
  );
});

test("peer aggregates come from the latest audit of each site across owners, cached daily", async () => {
  const { db, env } = world();
  for (let index = 0; index < 22; index += 1) {
    const host = `peer${index}.example`;
    db.insert("score_history", {
      owner_email: `owner${index}@example.com`,
      report_id: `old-${index}`,
      url: `https://${host}/`,
      target_host: host,
      score: 10,
      total_findings: 90,
      created_at: daysAgo(5),
      audit_template: "local"
    });
    db.insert("score_history", {
      owner_email: `owner${index}@example.com`,
      report_id: `new-${index}`,
      url: `https://${host}/`,
      target_host: host,
      score: 40 + index,
      total_findings: index,
      created_at: daysAgo(1),
      audit_template: "local"
    });
  }
  db.insert("score_history", {
    owner_email: "stale@example.com",
    report_id: "stale-1",
    url: "https://stale.example/",
    target_host: "stale.example",
    score: 99,
    total_findings: 0,
    created_at: daysAgo(200),
    audit_template: "local"
  });
  const groups = await peerGroups(env);
  assert.equal(groups.get("template:local").sites, 22);
  assert.equal(groups.get("all").sites, 22);
  assert.equal(db.rows(`SELECT COUNT(*) AS n FROM peer_benchmarks`)[0].n, 2);
  const stored = JSON.stringify(db.rows(`SELECT * FROM peer_benchmarks`));
  assert.ok(!stored.includes("peer0.example") && !stored.includes("owner0@"));
  db.insert("score_history", {
    owner_email: "late@example.com",
    report_id: "late-1",
    url: "https://late.example/",
    target_host: "late.example",
    score: 50,
    total_findings: 1,
    created_at: now(),
    audit_template: "local"
  });
  assert.equal((await peerGroups(env)).get("all").sites, 22);
});
