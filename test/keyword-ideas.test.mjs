import assert from "node:assert/strict";
import { test } from "node:test";
import fc from "fast-check";
import { parseKeywordIdeas } from "../shared/keyword-volume.js";
import { keywordIdeasForAudit } from "../worker/lib/keyword-volumes.js";

const GOOGLE_ADS = {
  KEYWORD_PLANNER_ENABLED: "true",
  GOOGLE_ADS_DEVELOPER_TOKEN: "dev",
  GOOGLE_ADS_CUSTOMER_ID: "123-456-7890",
  GOOGLE_ADS_CLIENT_ID: "id",
  GOOGLE_ADS_CLIENT_SECRET: "secret",
  GOOGLE_ADS_REFRESH_TOKEN: "refresh"
};

test("asks Keyword Planner for ideas seeded with the site and keeps only new keywords", async () => {
  const requests = [];
  const fetcher = async (url, init) => {
    requests.push({ url, init });
    if (url.includes("oauth2")) return Response.json({ access_token: "token" });
    return Response.json({
      results: [
        { text: "Best CRM", keywordIdeaMetrics: { avgMonthlySearches: "9000", competition: "HIGH" } },
        { text: "crm for startups", keywordIdeaMetrics: { avgMonthlySearches: "1200", competition: "LOW" } },
        {
          text: "free crm",
          keywordIdeaMetrics: { avgMonthlySearches: "5400", competition: "MEDIUM", highTopOfPageBidMicros: "4250000" }
        },
        { text: "crm zero", keywordIdeaMetrics: { avgMonthlySearches: "0" } }
      ]
    });
  };
  const ideas = await keywordIdeasForAudit(
    GOOGLE_ADS,
    { access_mode: "founder-override", target_url: "https://site.de/" },
    { keywordRows: [{ keyword: "best crm", impressions: 10 }], searchConsoleRows: [], fetcher }
  );
  assert.equal(ideas.status, "ready");
  assert.equal(ideas.market, "DE");
  assert.deepEqual(
    ideas.ideas.map((idea) => [idea.keyword, idea.monthly, idea.competition, idea.topOfPageBid]),
    [
      ["free crm", 5400, "medium", 4.25],
      ["crm for startups", 1200, "low", null]
    ]
  );
  const call = requests.find((request) => request.url.endsWith(":generateKeywordIdeas"));
  assert.ok(call.url.includes("/customers/1234567890:"));
  const body = JSON.parse(String(call.init.body));
  assert.deepEqual(body.keywordAndUrlSeed, { url: "https://site.de/", keywords: ["best crm"] });
  assert.equal(body.geoTargetConstants[0], "geoTargetConstants/2276");
});

test("keyword ideas make no calls unless the provider is on and the owner pays", async () => {
  const fetcher = async () => assert.fail("no call expected");
  const input = { keywordRows: [], searchConsoleRows: [], fetcher };
  assert.equal(await keywordIdeasForAudit({}, { target_url: "https://site.com/" }, input), null);
  const env = {
    ...GOOGLE_ADS,
    WAITLIST_DB: { prepare: () => ({ bind: () => ({ all: async () => ({ results: [] }), first: async () => null }) }) }
  };
  assert.equal(
    await keywordIdeasForAudit(env, { owner_email: "free@x.co", target_url: "https://site.com/" }, input),
    null
  );
});

test("ideas are unique, new, busiest first and never above the cap", () => {
  const word = fc.constantFrom("crm", "best crm", "Best CRM", "free crm", "crm app", "sales tool");
  fc.assert(
    fc.property(
      fc.array(fc.record({ text: word, keywordIdeaMetrics: fc.record({ avgMonthlySearches: fc.nat(1e6) }) })),
      fc.subarray(["crm", "best crm"]),
      fc.nat(5),
      (results, known, cap) => {
        const ideas = parseKeywordIdeas({ results }, known, cap);
        const keywords = ideas.map((idea) => idea.keyword);
        assert.ok(ideas.length <= cap);
        assert.equal(new Set(keywords).size, keywords.length);
        assert.ok(keywords.every((keyword) => !known.includes(keyword)));
        for (let i = 1; i < ideas.length; i += 1) assert.ok(ideas[i - 1].monthly >= ideas[i].monthly);
      }
    )
  );
});
