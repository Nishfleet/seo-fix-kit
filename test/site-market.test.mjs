import assert from "node:assert/strict";
import { test } from "node:test";
import fc from "fast-check";
import { KEYWORD_MARKETS, marketFromLang } from "../shared/keyword-volume.js";
import { resetLinkGraphCache } from "../worker/lib/link-graph.js";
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
