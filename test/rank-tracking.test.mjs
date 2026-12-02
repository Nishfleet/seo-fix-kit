import assert from "node:assert/strict";
import { test } from "node:test";
import fc from "fast-check";
import { keywordDifficulty, parseOrganic, rankSummary, rankTrackingTeaser } from "../shared/rank-tracking.js";
import { resetLinkGraphCache } from "../worker/lib/link-graph.js";
import { rankTrackingForAudit } from "../worker/lib/rank-tracking.js";

function memoryBucket() {
  const objects = new Map();
  return {
    objects,
    async get(key) {
      if (!objects.has(key)) return null;
      const text = objects.get(key);
      return { json: async () => JSON.parse(text) };
    },
    async put(key, value) {
      objects.set(key, String(value));
    }
  };
}

const SERP = {
  "best crm": ["https://www.rival.com/crm", "https://site.com/crm", "https://big.com/x"],
  "crm pricing": ["https://big.com/p", "https://rival.com/p"]
};

test("tracks Google positions for the site and its competitors, and caches each answer", async () => {
  resetLinkGraphCache();
  const calls = [];
  const fetcher = async (url, init) => {
    const body = JSON.parse(String(init.body));
    calls.push(body);
    assert.equal(init.headers["x-api-key"], "key");
    return Response.json({ organic: (SERP[body.q] || []).map((link, index) => ({ link, position: index + 1 })) });
  };
  const env = { SERPER_API_KEY: "key", REPORTS: memoryBucket() };
  const job = { owner_email: "a@b.co", access_mode: "founder-override", target_url: "https://site.co.uk/" };
  const input = {
    keywordRows: [
      { keyword: "crm pricing", impressions: 5 },
      { keyword: "best crm", impressions: 50 }
    ],
    searchConsoleRows: [],
    competitorUrls: ["https://rival.com", "https://www.site.com/blog"],
    fetcher
  };
  const site = { ...job, target_url: "https://site.com/" };
  const first = await rankTrackingForAudit(env, site, input);
  assert.equal(first.status, "ready");
  assert.equal(first.market, "US");
  assert.deepEqual(first.competitors, ["rival.com"]);
  assert.deepEqual(
    first.keywords.map((row) => [row.keyword, row.position, row.competitors["rival.com"]]),
    [
      ["best crm", 2, 1],
      ["crm pricing", 0, 2]
    ]
  );
  assert.equal(first.keywords[0].difficulty, null, "no link graph published yet");
  assert.deepEqual(first.summary, { tracked: 2, top3: 1, top10: 1, notInTop10: 1, averageDifficulty: null });
  assert.equal(first.cost.calls, 2);
  assert.equal(calls[0].gl, "us");

  const again = await rankTrackingForAudit(env, site, input);
  assert.equal(calls.length, 2, "the second audit reads the cache");
  assert.equal(again.cost.calls, 0);

  const uk = await rankTrackingForAudit(env, job, input);
  assert.equal(uk.market, "GB");
  assert.equal(calls.length, 4, "another market is another search");
  assert.deepEqual(rankTrackingTeaser(first), { status: "locked", tracked: 2, top3: 1, top10: 1 });
});

test("rank tracking makes no calls without a key or for unpaid owners", async () => {
  const fetcher = async () => assert.fail("no call expected");
  const input = { keywordRows: [{ keyword: "x" }], searchConsoleRows: [], competitorUrls: [], fetcher };
  assert.equal(await rankTrackingForAudit({}, { target_url: "https://site.com/" }, input), null);
  const env = {
    SERPER_API_KEY: "key",
    REPORTS: memoryBucket(),
    WAITLIST_DB: { prepare: () => ({ bind: () => ({ all: async () => ({ results: [] }), first: async () => null }) }) }
  };
  assert.equal(
    await rankTrackingForAudit(env, { owner_email: "free@x.co", target_url: "https://site.com/" }, input),
    null
  );
});

test("parseOrganic keeps at most 10 results in position order", () => {
  const rows = parseOrganic({
    organic: Array.from({ length: 14 }, (_, i) => ({ link: `https://d${13 - i}.com/`, position: 14 - i }))
  });
  assert.equal(rows.length, 10);
  assert.deepEqual(
    rows.map((row) => row.position),
    [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]
  );
});

test("difficulty stays within the range of the authorities it is given", () => {
  const authority = fc.option(fc.integer({ min: 0, max: 100 }), { nil: null });
  fc.assert(
    fc.property(fc.array(authority, { maxLength: 12 }), (values) => {
      const known = values.slice(0, 10).filter((value) => value !== null);
      const difficulty = keywordDifficulty(values);
      if (!known.length) return assert.equal(difficulty, null);
      assert.ok(difficulty >= Math.min(...known) && difficulty <= Math.max(...known));
    })
  );
  assert.deepEqual(rankSummary([]), { tracked: 0, top3: 0, top10: 0, notInTop10: 0, averageDifficulty: null });
});
