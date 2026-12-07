import assert from "node:assert/strict";
import { test } from "node:test";
import {
  BACKLINK_LIST_COST_USD,
  parseAnchors,
  parseBacklinkList,
  parseDomainIntersection,
  parseReferringDomains
} from "../shared/research-data.js";
import { backlinkReport } from "../worker/lib/paid-research.js";
import { createTestD1 } from "./support/d1.mjs";

const wrap = (items) => ({ tasks: [{ status_code: 20000, result: [{ items }] }] });

function memoryBucket() {
  const objects = new Map();
  return {
    async get(key) {
      return objects.has(key) ? { json: async () => JSON.parse(objects.get(key)) } : null;
    },
    async put(key, value) {
      objects.set(key, String(value));
    }
  };
}

test("backlink report rows parse every report type", () => {
  const links = parseBacklinkList(
    wrap([
      {
        url_from: "https://blog.a.com/post",
        domain_from: "blog.a.com",
        url_to: "https://site.com/",
        anchor: "site",
        dofollow: true,
        domain_from_rank: 61,
        first_seen: "2026-11-20 10:00:00 +00:00",
        lost_date: null
      },
      { url_from: "https://b.com/x", url_to: "https://site.com/p", is_lost: true, lost_date: "2026-11-30 00:00:00" }
    ])
  );
  assert.deepEqual(
    links.map((row) => [row.fromDomain, row.dofollow, row.rank, row.firstSeen, row.lost, row.lostOn]),
    [
      ["blog.a.com", true, 61, "2026-11-20", false, null],
      ["", false, null, null, true, "2026-11-30"]
    ]
  );
  assert.equal(parseReferringDomains(wrap([{ domain: "a.com", rank: 40, backlinks: 12 }]))[0].backlinks, 12);
  assert.equal(parseAnchors(wrap([{ anchor: "best crm", referring_domains: 7, backlinks: 9 }]))[0].referringDomains, 7);
  const both = parseDomainIntersection(
    wrap([
      {
        domain_intersection: {
          1: { target: "rival.com", domain: "news.com", rank: 70, backlinks: 3 },
          2: { target: "other.com", domain: "news.com", rank: 70, backlinks: 1 }
        }
      }
    ]),
    ["rival.com", "other.com"]
  );
  assert.deepEqual(both, [{ domain: "news.com", rank: 70, linksTo: { "rival.com": 3, "other.com": 1 } }]);
});

test("a backlink report is one paid call, cached for a week, and excludes the audited site from link intersect", async () => {
  const db = createTestD1();
  const now = Date.parse("2026-12-06T10:00:00Z");
  db.insert("offer_entitlements", {
    id: "e1",
    owner_email: "pro@x.co",
    offer_key: "proof_monitoring",
    status: "active",
    created_at: "2026-12-01T00:00:00Z",
    updated_at: "2026-12-01T00:00:00Z"
  });
  const env = { DATAFORSEO_LOGIN: "l", DATAFORSEO_PASSWORD: "p", WAITLIST_DB: db, REPORTS: memoryBucket() };
  const posted = [];
  const fetcher = async (url, init) => {
    posted.push({ url: String(url), task: JSON.parse(String(init.body))[0] });
    return Response.json(
      wrap([{ domain_intersection: { 1: { target: "rival.com", domain: "news.com", backlinks: 2 } } }])
    );
  };
  const who = { ownerEmail: "pro@x.co", accessMode: "" };
  const first = await backlinkReport(
    env,
    who,
    { report: "intersect", rivals: ["rival.com"], own: "site.com" },
    { fetcher, now }
  );
  const again = await backlinkReport(
    env,
    who,
    { report: "intersect", rivals: ["rival.com"], own: "site.com" },
    { fetcher, now: now + 86_400_000 }
  );
  assert.equal(posted.length, 1);
  assert.match(posted[0].url, /domain_intersection\/live$/);
  assert.deepEqual(posted[0].task.exclude_targets, ["site.com"]);
  assert.equal(first.rows[0].domain, "news.com");
  assert.equal(again.cached, true);
  const spend = await db.prepare("SELECT usd, calls FROM vendor_spend WHERE owner_email = ?").bind("pro@x.co").first();
  assert.equal(spend.calls, 1);
  assert.ok(Math.abs(spend.usd - BACKLINK_LIST_COST_USD) < 1e-9);
});

test("broken backlinks: a rival's dead pages are re-checked, titled from the Wayback Machine and become prospects", async () => {
  const { buildLinkOpportunities } = await import("../shared/link-opportunities.js");
  const { brokenProspects, saveBrokenProspects } = await import("../worker/lib/broken-backlinks.js");
  const db = createTestD1();
  const now = Date.parse("2026-12-06T10:00:00Z");
  db.insert("offer_entitlements", {
    id: "e1",
    owner_email: "pro@x.co",
    offer_key: "proof_monitoring",
    status: "active",
    created_at: "2026-12-01T00:00:00Z",
    updated_at: "2026-12-01T00:00:00Z"
  });
  const env = { DATAFORSEO_LOGIN: "l", DATAFORSEO_PASSWORD: "p", WAITLIST_DB: db, REPORTS: memoryBucket() };
  const posted = [];
  const fetcher = async (url, init) => {
    const text = String(url);
    if (text.startsWith("https://api.dataforseo.com/")) {
      posted.push(JSON.parse(String(init.body))[0]);
      return Response.json(
        wrap([
          {
            url_from: "https://news.net/tools",
            domain_from: "news.net",
            url_to: "https://rival.com/crm-pricing-guide",
            domain_from_rank: 60,
            url_to_status_code: 404
          },
          {
            url_from: "https://blog.org/list",
            domain_from: "blog.org",
            url_to: "https://rival.com/back-again",
            domain_from_rank: 40,
            url_to_status_code: 404
          }
        ])
      );
    }
    if (text.endsWith("/robots.txt")) return new Response("", { status: 404 });
    if (text === "https://rival.com/back-again")
      return new Response("<p>ok</p>", { status: 200, headers: { "content-type": "text/html" } });
    if (text === "https://rival.com/crm-pricing-guide") return new Response("", { status: 404 });
    if (text.startsWith("https://archive.org/wayback/available"))
      return Response.json({
        archived_snapshots: {
          closest: {
            available: true,
            url: "http://web.archive.org/web/20240101000000/https://rival.com/crm-pricing-guide"
          }
        }
      });
    if (text === "https://web.archive.org/web/20240101000000id_/https://rival.com/crm-pricing-guide")
      return new Response("<title>CRM pricing guide &amp; calculator</title>", { status: 200 });
    return new Response("", { status: 404 });
  };
  const links = await backlinkReport(
    env,
    { ownerEmail: "pro@x.co", accessMode: "" },
    { report: "broken", target: "rival.com" },
    { fetcher, now, privateAddressResolver: async () => false }
  );
  assert.deepEqual(posted[0].filters, [["is_broken", "=", true]]);
  assert.deepEqual(
    links.rows.map((row) => [row.fromDomain, row.to, row.deadTitle]),
    [["news.net", "https://rival.com/crm-pricing-guide", "CRM pricing guide & calculator"]],
    "a page that loads again is dropped"
  );

  await saveBrokenProspects(env, "pro@x.co", "site.com", "rival.com", links);
  const broken = await brokenProspects(env, "pro@x.co", "site.com");
  const result = buildLinkOpportunities({
    site: "site.com",
    broken,
    ownPages: [
      { url: "https://site.com/", title: "Home" },
      { url: "https://site.com/crm-pricing", title: "CRM pricing explained" }
    ]
  });
  const row = result.opportunities.find((item) => item.domain === "news.net");
  assert.ok(row, "the linking site becomes a prospect");
  assert.match(row.reasons[0], /dead page on rival\.com \(“CRM pricing guide & calculator”\)/);
  assert.equal(row.pitchUrl, "https://site.com/crm-pricing");
  assert.equal(row.brokenLink.deadUrl, "https://rival.com/crm-pricing-guide");
});
