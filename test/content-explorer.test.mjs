import assert from "node:assert/strict";
import { test } from "node:test";
import { CONTENT_SEARCH_COST_USD, markContentPages, parseContentPages } from "../shared/research-data.js";
import { contentExplorer } from "../worker/lib/paid-research.js";
import { createTestD1 } from "./support/d1.mjs";

const wrap = (items) => ({ tasks: [{ status_code: 20000, result: [{ items }] }] });
const found = [
  {
    url: "https://blog.news.com/desks",
    main_domain: "news.com",
    domain_rank: 80,
    url_rank: 30,
    content_info: { main_title: "Best standing desks", date_published: "2026-11-02 10:00:00 +00:00" }
  },
  { url: "https://www.site.com/desk", main_domain: "site.com", domain_rank: 40, content_info: { title: "Ours" } },
  { url: "https://other.io/a", main_domain: "other.io", domain_rank: 20, content_info: { title: "Desk tips" } },
  { url: "https://other.io/a", main_domain: "other.io" },
  { url: "javascript:alert(1)", main_domain: "bad.com" }
];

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

test("content pages drop your own site and repeats, and flag sites that already link to you", () => {
  const rows = markContentPages(parseContentPages(wrap(found)), {
    own: "site.com",
    linkingDomains: ["https://www.other.io/links/page"]
  });
  assert.deepEqual(
    rows.map((row) => [row.url, row.published, row.linksToYou]),
    [
      ["https://blog.news.com/desks", "2026-11-02", false],
      ["https://other.io/a", null, true]
    ]
  );
  assert.equal(rows[0].title, "Best standing desks");
});

test("a content search is one paid call, cached a week for everyone, and marked for each site on read", async () => {
  const now = Date.parse("2026-12-06T10:00:00Z");
  const db = createTestD1();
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
    return Response.json(wrap(found));
  };
  const who = { ownerEmail: "pro@x.co", accessMode: "" };
  const first = await contentExplorer(env, who, { seed: "Standing desks", own: "site.com" }, { fetcher, now });
  const again = await contentExplorer(env, who, { seed: "standing desks", own: "news.com" }, { fetcher, now });
  assert.equal(posted.length, 1);
  assert.match(posted[0].url, /content_analysis\/search\/live$/);
  assert.equal(posted[0].task.keyword, "Standing desks");
  assert.equal(first.pages.length, 2);
  assert.equal(again.cached, true);
  assert.deepEqual(
    again.pages.map((row) => row.domain),
    ["site.com", "other.io"]
  );
  const spend = await db.prepare("SELECT usd FROM vendor_spend WHERE owner_email = ?").bind("pro@x.co").first();
  assert.ok(Math.abs(spend.usd - CONTENT_SEARCH_COST_USD) < 1e-9);
});
