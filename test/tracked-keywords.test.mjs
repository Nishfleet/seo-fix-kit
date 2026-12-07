import assert from "node:assert/strict";
import { test } from "node:test";
import fc from "fast-check";
import { resetLinkGraphCache } from "../worker/lib/link-graph.js";
import {
  addRankKeywords,
  cleanKeywordList,
  removeRankKeywords,
  savedRankKeywords,
  trackedKeywordOrder
} from "../worker/lib/rank-keywords.js";
import { rankTrackingForAudit } from "../worker/lib/rank-tracking.js";
import { planKeywordChange } from "../worker/routes/rank-keywords.js";
import { createTestD1 } from "./support/d1.mjs";

test("property: saved keywords come first, nothing repeats and the cap holds", () => {
  const word = fc.constantFrom("crm", "CRM", "best crm", "crm pricing", "crm  login", "", "erp");
  fc.assert(
    fc.property(fc.array(word), fc.array(word), fc.integer({ min: 0, max: 6 }), (saved, picked, cap) => {
      const order = trackedKeywordOrder(saved, picked, cap);
      assert.ok(order.length <= cap);
      assert.equal(new Set(order).size, order.length);
      const savedClean = cleanKeywordList(saved);
      const firstSaved = savedClean.slice(0, cap);
      assert.deepEqual(order.slice(0, firstSaved.length), firstSaved);
    })
  );
  assert.deepEqual(cleanKeywordList("Best CRM, best crm\ncrm pricing"), ["best crm", "crm pricing"]);
});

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

test("pasted keywords are saved and checked on later scheduled audits, ahead of Search Console picks", async () => {
  resetLinkGraphCache();
  const db = createTestD1();
  const asked = [];
  const env = { SERPER_API_KEY: "key", REPORTS: memoryBucket(), WAITLIST_DB: db };
  const fetcher = async (url, init) => {
    asked.push(JSON.parse(String(init.body)).q);
    return Response.json({ organic: [{ link: "https://site.com/", position: 1 }] });
  };
  const job = { owner_email: "owner@site.com", access_mode: "founder-override", target_url: "https://site.com/" };
  const first = await rankTrackingForAudit(env, job, {
    keywordRows: [{ keyword: "CRM for dentists" }],
    searchConsoleRows: [],
    competitorUrls: [],
    fetcher
  });
  assert.equal(first.savedKeywords, 1);
  assert.deepEqual(
    (await savedRankKeywords(env, "owner@site.com", "site.com")).map((row) => [row.keyword, row.source]),
    [["crm for dentists", "audit"]]
  );

  asked.length = 0;
  env.REPORTS = memoryBucket();
  const scheduled = await rankTrackingForAudit(env, job, {
    keywordRows: [],
    searchConsoleRows: [{ query: "site login", impressions: 900 }],
    competitorUrls: [],
    fetcher
  });
  assert.deepEqual(
    scheduled.keywords.map((row) => row.keyword),
    ["crm for dentists", "site login"],
    "the saved keyword survives a scheduled run with no pasted list"
  );
  assert.deepEqual(
    [...new Set(asked)].sort(),
    ["crm for dentists", "site login"],
    "both keywords are checked live; the lookups run in parallel, so their order is not fixed"
  );

  await addRankKeywords(env, "owner@site.com", "site.com", ["dental crm"], "manual");
  await removeRankKeywords(env, "owner@site.com", "site.com", ["CRM for dentists"]);
  env.REPORTS = memoryBucket();
  const noConsole = await rankTrackingForAudit(env, job, {
    keywordRows: [],
    searchConsoleRows: [],
    competitorUrls: [],
    fetcher
  });
  assert.deepEqual(
    noConsole.keywords.map((row) => row.keyword),
    ["dental crm"],
    "a site without Search Console still tracks its saved keywords"
  );
});

test("a pasted batch keeps its order, and a refused change removes nothing", async () => {
  const db = createTestD1();
  const env = { WAITLIST_DB: db };
  const now = Date.parse("2026-12-06T10:00:00Z");
  await addRankKeywords(env, "owner@site.com", "site.com", ["zebra crm", "apple crm", "mango crm"], "manual", now);
  assert.deepEqual(
    (await savedRankKeywords(env, "owner@site.com", "site.com")).map((row) => row.keyword),
    ["zebra crm", "apple crm", "mango crm"]
  );
  const saved = await savedRankKeywords(env, "owner@site.com", "site.com");
  const refused = planKeywordChange(saved, ["a", "b"], ["apple crm"], 3);
  assert.match(refused.error, /track 1 more/);
  assert.equal(refused.fresh, undefined, "a refused change carries nothing to write");
  assert.deepEqual(planKeywordChange(saved, ["b"], ["apple crm"], 3), { fresh: ["b"] });
  assert.deepEqual(planKeywordChange(saved, [], ["apple crm"], 0), { fresh: [] }, "removing never hits the cap");
});
