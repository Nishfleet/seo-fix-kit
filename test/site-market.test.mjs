import assert from "node:assert/strict";
import { test } from "node:test";
import fc from "fast-check";
import { KEYWORD_MARKETS, marketFromLang } from "../shared/keyword-volume.js";
import { resetLinkGraphCache } from "../worker/lib/link-graph.js";
import { queueDailyRankChecks, saveDailyRankSettings } from "../worker/lib/rank-queue.js";
import { rankTrackingForAudit, saveRankPlace } from "../worker/lib/rank-tracking.js";
import { saveSiteMarket, siteMarket } from "../worker/lib/site-market.js";
import { createTestD1 } from "./support/d1.mjs";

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

test("a chosen search country beats the domain ending, and clearing it goes back", async () => {
  const env = { WAITLIST_DB: createTestD1() };
  assert.equal(await siteMarket(env, "owner@site.com", "shop.site.com"), "US");
  assert.equal(await siteMarket(env, "owner@site.co.uk", "site.co.uk"), "GB");
  await saveSiteMarket(env, "owner@site.com", "site.com", "gb");
  assert.equal(await siteMarket(env, "owner@site.com", "shop.site.com"), "GB", "subdomains share the site's choice");
  assert.equal(await siteMarket(env, "someone@else.com", "site.com"), "US", "another owner's choice is theirs");
  await saveSiteMarket(env, "owner@site.com", "site.com", "");
  assert.equal(await siteMarket(env, "owner@site.com", "site.com"), "US");
  await saveSiteMarket(env, "owner@site.com", "site.com", "ZZ");
  assert.equal(await siteMarket(env, "owner@site.com", "site.com"), "US", "an unknown country is never stored");
});

test("property: the page language only ever suggests a supported country", () => {
  assert.equal(marketFromLang("en-GB"), "GB");
  assert.equal(marketFromLang("en_uk"), "GB");
  assert.equal(marketFromLang("de-DE"), "DE");
  assert.equal(marketFromLang("en"), "");
  fc.assert(
    fc.property(fc.string({ maxLength: 12 }), (lang) => {
      const market = marketFromLang(lang);
      assert.ok(market === "" || Boolean(KEYWORD_MARKETS[market]));
    })
  );
});

test("rank checks for a .com site run in the chosen country and keep their own history", async () => {
  resetLinkGraphCache();
  const db = createTestD1();
  const env = { SERPER_API_KEY: "key", AI_MODE_TRACKING: "false", REPORTS: memoryBucket(), WAITLIST_DB: db };
  await saveSiteMarket(env, "owner@site.com", "site.com", "GB");
  await saveRankPlace(env, "owner@site.com", "site.com", null);
  const asked = [];
  const fetcher = async (_url, init) => {
    asked.push(JSON.parse(String(init.body)));
    return Response.json({ organic: [{ link: "https://site.com/", position: 2 }] });
  };
  const result = await rankTrackingForAudit(
    env,
    { owner_email: "owner@site.com", access_mode: "founder-override", target_url: "https://site.com/" },
    { keywordRows: [{ keyword: "plumber" }], searchConsoleRows: [], competitorUrls: [], fetcher }
  );
  assert.equal(result.market, "GB");
  assert.equal(asked[0].gl, "gb", "Google is asked for UK results");
  const stored = (await db.prepare("SELECT DISTINCT market FROM serp_snapshots").all()).results.map(
    (row) => row.market
  );
  assert.deepEqual(stored, ["GB"]);
});

test("daily rank checks follow a change of search country, and a stale lane heals itself", async () => {
  const db = createTestD1();
  const now = Date.parse("2026-12-07T10:00:00Z");
  db.insert("offer_entitlements", {
    id: "e1",
    owner_email: "pro@x.co",
    offer_key: "proof_monitoring",
    status: "active",
    created_at: "2026-12-01T00:00:00Z",
    updated_at: "2026-12-01T00:00:00Z"
  });
  const env = { DATAFORSEO_LOGIN: "l", DATAFORSEO_PASSWORD: "p", REPORTS: memoryBucket(), WAITLIST_DB: db };
  const posted = [];
  const fetcher = async (_url, init) => {
    const tasks = JSON.parse(String(init.body));
    posted.push(...tasks);
    return Response.json({
      tasks: tasks.map((_, index) => ({ id: `t-${posted.length + index}`, status_code: 20100 }))
    });
  };
  const lane = () => db.prepare("SELECT market FROM rank_daily_sites WHERE site_domain = 'site.com'").first();
  await saveDailyRankSettings(env, {
    ownerEmail: "pro@x.co",
    accessMode: "",
    domain: "site.com",
    market: "US",
    enabled: true,
    keywords: ["best crm"]
  });
  await saveSiteMarket(env, "pro@x.co", "site.com", "GB");
  assert.equal((await lane()).market, "GB", "choosing a country moves the daily lane at once");
  await queueDailyRankChecks(env, { fetcher, now });
  assert.deepEqual(
    posted.map((task) => task.location_code),
    [KEYWORD_MARKETS.GB.googleGeo]
  );

  await db.prepare("UPDATE rank_daily_sites SET market = 'US'").run();
  await queueDailyRankChecks(env, { fetcher, now: now + 86_400_000 });
  assert.equal(posted.at(-1).location_code, KEYWORD_MARKETS.GB.googleGeo, "a stale stored country is not trusted");
  assert.equal((await lane()).market, "GB");

  await saveSiteMarket(env, "pro@x.co", "site.com", "");
  assert.equal((await lane()).market, "US", "clearing the choice goes back to the domain's country");
});
