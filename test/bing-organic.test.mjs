import assert from "node:assert/strict";
import test from "node:test";
import { bingIssueLabels, buildBingOrganic, parseBingDate } from "../shared/bing-organic.js";
import { buildWhiteLabelReportHtml } from "../shared/white-label-report.js";
import { bingOrganicForAudit, deleteBingConnection, saveBingConnection } from "../worker/lib/bing-webmaster.js";
import { createTestD1 } from "./support/d1.mjs";

const OWNER = "owner@acme.dev";
const NOW = Date.parse("2026-12-05T12:00:00Z");
const msDate = (day) => `/Date(${Date.parse(`${day}T00:00:00Z`)})/`;
const dayBefore = (days) => new Date(Date.parse("2026-12-03T00:00:00Z") - days * 86_400_000).toISOString().slice(0, 10);

const traffic = Array.from({ length: 60 }, (_, index) => ({
  Date: msDate(dayBefore(index)),
  Clicks: index < 28 ? 10 : 5,
  Impressions: index < 28 ? 200 : 100
}));
const queries = [
  { Query: "acme pricing", Date: msDate(dayBefore(3)), Clicks: 40, Impressions: 400, AvgImpressionPosition: 2 },
  { Query: "acme pricing", Date: msDate(dayBefore(10)), Clicks: 20, Impressions: 100, AvgImpressionPosition: 4 },
  { Query: "acme review", Date: msDate(dayBefore(5)), Clicks: 5, Impressions: 500, AvgImpressionPosition: 11 },
  { Query: "old query", Date: msDate(dayBefore(50)), Clicks: 99, Impressions: 999, AvgImpressionPosition: 1 }
];
const pages = [{ Query: "https://acme.dev/pricing", Date: msDate(dayBefore(2)), Clicks: 30, Impressions: 300 }];
const crawlStats = [
  { Date: msDate(dayBefore(1)), CrawledPages: 50, CrawlErrors: 2, InIndex: 120, BlockedByRobotsTxt: 1 },
  { Date: msDate(dayBefore(0)), CrawledPages: 40, CrawlErrors: 1, InIndex: 125, BlockedByRobotsTxt: 0 }
];
const crawlIssues = [
  { Url: "https://acme.dev/old", HttpCode: 404, Issues: 4, InLinks: 3 },
  { Url: "https://acme.dev/down", HttpCode: 500, Issues: 8, InLinks: 1 },
  { Url: "https://acme.dev/moved", HttpCode: 301, Issues: "Code301 BlockedByRobotsTxt", InLinks: 0 },
  { Url: "https://acme.dev/fine", HttpCode: 200, Issues: 0 }
];

test("Bing organic data turns into totals, top searches and pages, crawl health and crawl problems", () => {
  assert.equal(parseBingDate("/Date(1764892800000-0800)/"), "2025-12-05");
  assert.deepEqual(bingIssueLabels(4 | 16), ["Page not found or blocked (4xx)", "Blocked by robots.txt"]);

  const bing = buildBingOrganic({ siteUrl: "https://acme.dev/", traffic, queries, pages, crawlStats, crawlIssues });
  assert.equal(bing.status, "ready");
  assert.deepEqual(bing.range, { startDate: dayBefore(27), endDate: "2026-12-03" });
  assert.equal(bing.totals.clicks, 280);
  assert.equal(bing.totals.impressions, 5600);
  assert.equal(bing.totals.ctr, 0.05);
  assert.equal(bing.totals.previousClicks, 140);
  assert.deepEqual(
    bing.queries.map((row) => [row.query, row.clicks, row.impressions, row.position]),
    [
      ["acme pricing", 60, 500, 2.4],
      ["acme review", 5, 500, 11]
    ],
    "rows outside the window are left out and positions are weighted by impressions"
  );
  assert.equal(bing.totals.position, 6.7);
  assert.equal(bing.pages[0].url, "https://acme.dev/pricing");
  assert.deepEqual(bing.crawl, {
    day: "2026-12-03",
    inIndex: 125,
    inLinks: 0,
    lastWeek: { crawledPages: 90, crawlErrors: 3, blockedByRobotsTxt: 1, code4xx: 0, code5xx: 0 }
  });
  assert.equal(bing.issues.total, 3);
  assert.equal(bing.issues.urls[0].url, "https://acme.dev/down", "server errors come first");
  assert.deepEqual(bing.issues.urls.at(-1).issues, ["Permanent redirect (301)", "Blocked by robots.txt"]);
  assert.equal(buildBingOrganic({ siteUrl: "x" }).status, "empty");

  const html = buildWhiteLabelReportHtml({ report: { url: "https://acme.dev/", bingOrganic: bing } });
  assert.match(html, /280 clicks from Bing in the last 28 days/);
  assert.match(html, /acme pricing/);
  assert.match(html, /crawl problems on 3 pages/);
});

test("audits pull Bing organic data for paying owners, save each day, and reuse a fresh cached copy", async () => {
  const db = createTestD1();
  const stored = new Map();
  const REPORTS = {
    async get(key) {
      return stored.has(key) ? { json: async () => JSON.parse(stored.get(key)) } : null;
    },
    async put(key, value) {
      stored.set(key, value);
    }
  };
  const env = { WAITLIST_DB: db, REPORTS, GOOGLE_TOKEN_KEY: Buffer.alloc(32, 7).toString("base64") };
  const job = { owner_email: OWNER, target_url: "https://acme.dev/", access_mode: "self-serve" };
  const calls = [];
  const fetchMethod = async (method, params, apiKey) => {
    calls.push({ method, params, apiKey });
    if (method === "GetUserSites") return [{ Url: "https://acme.dev/", IsVerified: true }];
    return {
      GetRankAndTrafficStats: traffic,
      GetQueryStats: queries,
      GetPageStats: pages,
      GetCrawlStats: crawlStats,
      GetCrawlIssues: crawlIssues
    }[method];
  };
  assert.equal((await bingOrganicForAudit(env, job, { now: NOW, fetchMethod })).bingOrganic, null, "not connected");
  await saveBingConnection(env, OWNER, "bing-key-1234567890abcdef");
  assert.equal((await bingOrganicForAudit(env, job, { now: NOW, fetchMethod })).bingOrganic, null, "no paid plan");
  assert.equal(calls.length, 0);
  const stamp = new Date(NOW).toISOString();
  db.insert("offer_entitlements", {
    id: "ent-pro",
    owner_email: OWNER,
    offer_key: "proof_monitoring",
    status: "active",
    source: "dodo_subscription",
    created_at: stamp,
    updated_at: stamp
  });
  const first = await bingOrganicForAudit(env, job, { now: NOW, fetchMethod });
  assert.equal(first.bingOrganic.status, "ready");
  assert.equal(first.bingOrganic.totals.clicks, 280);
  assert.deepEqual(first.bingOrganic.history, {
    firstDay: dayBefore(59),
    lastDay: "2026-12-03",
    days: 60,
    clicks: 440,
    impressions: 8800
  });
  assert.equal(calls.filter((call) => call.method === "GetCrawlIssues").length, 1);
  assert.ok(calls.every((call) => call.apiKey === "bing-key-1234567890abcdef"));
  const rows = await db
    .prepare(`SELECT COUNT(*) AS n FROM bing_search_history WHERE owner_email = ?`)
    .bind(OWNER)
    .first();
  assert.equal(rows.n, 60);
  const google = await db.prepare(`SELECT COUNT(*) AS n FROM search_history`).first();
  assert.equal(google.n, 0, "Bing days never mix with Search Console days");

  const again = await bingOrganicForAudit(env, job, { now: NOW + 60_000, fetchMethod });
  assert.equal(again.bingOrganic.totals.clicks, 280);
  assert.equal(calls.filter((call) => call.method === "GetCrawlIssues").length, 1, "served from the cache");
  await bingOrganicForAudit(env, job, { now: NOW + 7 * 3_600_000, fetchMethod });
  assert.equal(calls.filter((call) => call.method === "GetCrawlIssues").length, 2, "cache expires after 6 hours");

  await deleteBingConnection(env, OWNER);
  const left = await db.prepare(`SELECT COUNT(*) AS n FROM bing_search_history`).first();
  assert.equal(left.n, 0, "disconnecting Bing removes its saved days");
});
