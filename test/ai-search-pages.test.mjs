import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import test from "node:test";
import { aiSearchPages, generativeAiRange } from "../shared/ai-search-pages.js";
import { createTestD1 } from "./support/d1.mjs";

const OWNER = "owner@example.com";

test("AI pages: most AI clicks first, with each page's share of its own Search Console traffic", () => {
  const result = aiSearchPages({
    range: { startDate: "2026-11-23", endDate: "2026-12-20" },
    current: [
      { keys: ["https://example.com/guide"], clicks: 40, impressions: 2000 },
      { keys: ["https://example.com/pricing"], clicks: 40, impressions: 3000 },
      { keys: ["https://example.com/faq"], clicks: 0, impressions: 500 },
      { keys: ["https://example.com/gone"], clicks: 0, impressions: 0 },
      { keys: ["not a url"], clicks: 9, impressions: 9 }
    ],
    previous: [{ keys: ["https://example.com/guide"], clicks: 10, impressions: 900 }],
    allPages: [
      { keys: ["https://example.com/guide"], clicks: 100, impressions: 8000 },
      { keys: ["https://example.com/pricing"], clicks: 400, impressions: 6000 },
      { keys: ["https://example.com/blog"], clicks: 500, impressions: 6000 }
    ]
  });
  assert.equal(result.source, "search-console-generative-ai");
  assert.deepEqual(
    result.pages.map((page) => page.url),
    ["https://example.com/pricing", "https://example.com/guide", "https://example.com/faq"]
  );
  assert.deepEqual(result.totals, { clicks: 80, impressions: 5500, clickShare: 0.08, impressionShare: 0.275 });
  const guide = result.pages.find((page) => page.url.endsWith("/guide"));
  assert.deepEqual(guide, {
    url: "https://example.com/guide",
    clicks: 40,
    impressions: 2000,
    previousClicks: 10,
    clickShare: 0.4,
    impressionShare: 0.25
  });
  const faq = result.pages.find((page) => page.url.endsWith("/faq"));
  assert.equal(faq.previousClicks, null, "no row the period before is unknown, not zero");
  assert.equal(faq.clickShare, null, "a page missing from the web rows has no share");
  assert.equal(result.pageCount, 3);
});

test("AI pages: nothing in AI features gives null, and the list is capped", () => {
  assert.equal(aiSearchPages({ current: [], range: {} }), null);
  assert.equal(aiSearchPages({ current: null, range: {} }), null);
  const many = Array.from({ length: 40 }, (_, index) => ({
    keys: [`https://example.com/p${index}`],
    clicks: index,
    impressions: 10
  }));
  const result = aiSearchPages({ current: many, range: {} });
  assert.equal(result.pages.length, 25);
  assert.equal(result.pageCount, 40);
  assert.equal(result.pages[0].url, "https://example.com/p39");
  assert.equal(result.totals.clickShare, null, "no web rows, so no share of the total");
});

test("the generative AI range starts no earlier than 18 May 2026", () => {
  assert.equal(generativeAiRange({ startDate: "2026-04-01", endDate: "2026-05-17" }), null);
  assert.deepEqual(generativeAiRange({ startDate: "2026-05-01", endDate: "2026-06-01" }), {
    startDate: "2026-05-18",
    endDate: "2026-06-01"
  });
  assert.deepEqual(generativeAiRange({ startDate: "2026-11-23", endDate: "2026-12-20" }), {
    startDate: "2026-11-23",
    endDate: "2026-12-20"
  });
});

test("an audit with Search Console connected asks for AI pages and adds them to its search data", async () => {
  const env = {
    WAITLIST_DB: createTestD1(),
    GOOGLE_OAUTH_CLIENT_ID: "client",
    GOOGLE_OAUTH_CLIENT_SECRET: "secret",
    GOOGLE_TOKEN_KEY: randomBytes(32).toString("base64url"),
    FIX_APPLY_ENCRYPTION_KEY: randomBytes(32).toString("base64url")
  };
  const { saveGoogleConnection, searchDataForAudit } = await import("../worker/lib/google.js");
  await saveGoogleConnection(env, OWNER, {
    refreshToken: "refresh",
    scope: "https://www.googleapis.com/auth/webmasters.readonly",
    googleEmail: "owner@gmail.example"
  });
  const now = new Date().toISOString();
  env.WAITLIST_DB.insert("offer_entitlements", {
    id: "ent-pro",
    owner_email: OWNER,
    offer_key: "proof_monitoring",
    status: "active",
    source: "dodo_subscription",
    created_at: now,
    updated_at: now
  });
  const asked = [];
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url, init = {}) => {
    const href = String(url);
    const reply = (value) => new Response(JSON.stringify(value), { headers: { "content-type": "application/json" } });
    if (href.startsWith("https://oauth2.googleapis.com/token")) return reply({ access_token: "ya29" });
    if (href.endsWith("/webmasters/v3/sites"))
      return reply({ siteEntry: [{ siteUrl: "sc-domain:example.com", permissionLevel: "siteOwner" }] });
    if (href.includes("/searchAnalytics/query")) {
      const body = JSON.parse(String(init.body || "{}"));
      asked.push(body);
      if (body.scope === "GENERATIVE_AI")
        return reply({ rows: [{ keys: ["https://example.com/guide"], clicks: 7, impressions: 300 }] });
      if (body.dimensions?.length === 1 && body.dimensions[0] === "page")
        return reply({ rows: [{ keys: ["https://example.com/guide"], clicks: 70, impressions: 1200 }] });
      return reply({ rows: [] });
    }
    return reply({});
  };
  try {
    const data = await searchDataForAudit(env, {
      owner_email: OWNER,
      target_url: "https://example.com/",
      access_mode: "paid"
    });
    const aiAsks = asked.filter((body) => body.scope === "GENERATIVE_AI");
    assert.equal(aiAsks.length, 2, "this period and the one before");
    for (const body of aiAsks) {
      assert.deepEqual(body.dimensions, ["page"]);
      assert.equal(body.type, "web");
      assert.ok(body.startDate >= "2026-05-18");
    }
    const aiPages = data.searchPerformance?.aiPages;
    assert.ok(aiPages, "the audit's search data carries the AI pages");
    assert.equal(aiPages.pages[0].url, "https://example.com/guide");
    assert.equal(aiPages.pages[0].clicks, 7);
    assert.equal(aiPages.pages[0].clickShare, 0.1);
    assert.equal(aiPages.pages[0].previousClicks, 7);
  } finally {
    globalThis.fetch = realFetch;
  }
});
