import assert from "node:assert/strict";
import test from "node:test";
import fc from "fast-check";
import {
  blendVolumeSources,
  buildKeywordVolumes,
  keywordVolumeBriefLines,
  volumeLabel
} from "../shared/keyword-volume.js";
import { DATAFORSEO_VOLUME_COST_USD, keywordVolumesForAudit } from "../worker/lib/keyword-volumes.js";
import { createTestD1 } from "./support/d1.mjs";

const NOW = Date.parse("2026-12-05T10:00:00Z");
const year = (base) => Array.from({ length: 12 }, (_, index) => ({ year: 2026, month: index + 1, count: base }));
const summary = (monthly) => ({ monthly, latest: monthly, months: 12, seasonality: null });

test("sources that agree keep a tight range; a 3x gap widens it to cover both and lowers confidence", () => {
  const volumes = buildKeywordVolumes({
    market: "US",
    keywords: ["crm pricing", "crm demo", "crm free"],
    googleAds: new Map([
      ["crm pricing", summary(1000)],
      ["crm demo", summary(1000)]
    ]),
    dataForSeo: new Map([
      ["crm pricing", summary(1100)],
      ["crm demo", summary(5000)],
      ["crm free", summary(300)]
    ])
  });
  const row = Object.fromEntries(volumes.keywords.map((item) => [item.keyword, item]));
  assert.equal(row["crm pricing"].agreement, "agree");
  assert.equal(row["crm pricing"].confidence, "high");
  assert.deepEqual([row["crm pricing"].low, row["crm pricing"].high], [850, 1200]);
  assert.equal(row["crm demo"].agreement, "conflict");
  assert.equal(row["crm demo"].confidence, "medium");
  assert.equal(row["crm demo"].monthly, 1000, "Keyword Planner stays the headline number");
  assert.deepEqual([row["crm demo"].low, row["crm demo"].high], [850, 5000]);
  assert.equal(row["crm free"].basis, "dataforseo");
  assert.equal(row["crm free"].agreement, "single");
  assert.match(
    volumeLabel(row["crm demo"]),
    /medium confidence; sources disagree: Google Keyword Planner 1,000, DataForSEO 5,000$/
  );
});

test("Search Console impressions check each provider and show up in the brief", () => {
  const keywords = ["a", "b", "c"].map((letter) => `crm ${letter}`);
  const volumes = buildKeywordVolumes({
    market: "US",
    keywords,
    dataForSeo: new Map(keywords.map((keyword) => [keyword, summary(100)])),
    searchConsoleRows: keywords.map((query) => ({
      source: "search-console-api",
      query,
      position: 1.5,
      impressions: 184
    }))
  });
  assert.deepEqual(volumes.sourceChecks, { dataforseo: { samples: 3, ratio: 2 } });
  assert.ok(
    keywordVolumeBriefLines(volumes).includes(
      "DataForSEO vs your Search Console: your measured searches are 2x its number (median of 3 top-3 queries)."
    )
  );
});

test("property: the blended range always covers every source and the headline number", () => {
  fc.assert(
    fc.property(
      fc.integer({ min: 1, max: 1e6 }),
      fc.array(fc.integer({ min: 1, max: 1e6 }), { minLength: 1, maxLength: 3 }),
      (headline, others) => {
        const estimate = { monthly: headline, low: headline, high: headline, confidence: "high", basis: "google_ads" };
        const points = [headline, ...others].map((monthly, index) => ({ source: `s${index}`, monthly }));
        const blended = blendVolumeSources(estimate, points);
        for (const point of points) assert.ok(blended.low <= point.monthly && blended.high >= point.monthly);
        assert.ok(["high", "medium"].includes(blended.confidence));
      }
    ),
    { numRuns: 300 }
  );
});

test("DataForSEO volumes are paid per call from the plan allowance, cached, and off when switched off", async () => {
  const db = createTestD1();
  const env = { WAITLIST_DB: db, DATAFORSEO_LOGIN: "login", DATAFORSEO_PASSWORD: "pass" };
  const calls = [];
  const fetcher = async (url, init) => {
    calls.push({ url, body: JSON.parse(init.body) });
    return Response.json({
      tasks: [
        {
          status_code: 20000,
          result: [
            {
              keyword: "best crm",
              search_volume: 900,
              monthly_searches: year(900).map(({ count, ...rest }) => ({ ...rest, search_volume: count }))
            }
          ]
        }
      ]
    });
  };
  const job = { access_mode: "founder-override", owner_email: "owner@example.com", target_url: "https://example.com/" };
  const input = { keywordRows: [{ keyword: "best crm", impressions: 10 }], searchConsoleRows: [], fetcher, now: NOW };
  const volumes = await keywordVolumesForAudit(env, job, input);
  assert.equal(volumes.status, "ready");
  assert.deepEqual(volumes.providers, ["dataforseo"]);
  assert.equal(volumes.keywords[0].monthly, 900);
  assert.equal(volumes.keywords[0].basis, "dataforseo");
  assert.equal(calls[0].url, "https://api.dataforseo.com/v3/keywords_data/google_ads/search_volume/live");
  assert.deepEqual(calls[0].body[0].keywords, ["best crm"]);
  assert.equal(calls[0].body[0].location_code, 2840);
  const spend = await db.prepare(`SELECT usd FROM vendor_spend WHERE vendor = 'dataforseo-volume'`).first();
  assert.equal(spend.usd, DATAFORSEO_VOLUME_COST_USD);

  await keywordVolumesForAudit(env, job, input);
  assert.equal(calls.length, 1, "a cached keyword isn't bought again");

  assert.equal(
    await keywordVolumesForAudit({ ...env, KEYWORD_VOLUME_DATAFORSEO: "false" }, job, input),
    null,
    "switched off, no provider runs"
  );
  const unpaid = await keywordVolumesForAudit(
    env,
    { ...job, access_mode: "", owner_email: "free@example.com" },
    {
      ...input,
      keywordRows: [{ keyword: "new crm", impressions: 10 }]
    }
  );
  assert.equal(calls.length, 1, "no plan, no paid call");
  assert.ok(unpaid === null || unpaid.status === "skipped");
});

test("a DataForSEO task error is refunded, a timeout is not, and over-long queries are never sent", async () => {
  const { dataForSeoKeywordOk } = await import("../worker/lib/keyword-volumes.js");
  assert.equal(dataForSeoKeywordOk("best crm for small business"), true);
  assert.equal(dataForSeoKeywordOk("how do i choose the best crm for a small team of ten"), false, "11 words");
  assert.equal(dataForSeoKeywordOk("x".repeat(81)), false, "over 80 characters");
  assert.equal(dataForSeoKeywordOk("crm (free)"), false, "a symbol Google Ads rejects");

  const job = { access_mode: "founder-override", owner_email: "owner@example.com", target_url: "https://example.com/" };
  const spent = async (db) =>
    Number(
      (await db.prepare(`SELECT SUM(usd) AS usd FROM vendor_spend WHERE vendor = 'dataforseo-volume'`).first())?.usd ||
        0
    );

  const db = createTestD1();
  const env = { WAITLIST_DB: db, DATAFORSEO_LOGIN: "login", DATAFORSEO_PASSWORD: "pass" };
  const sent = [];
  const invalid = async (url, init) => {
    sent.push(...JSON.parse(init.body)[0].keywords);
    return Response.json({ tasks: [{ status_code: 40501, status_message: "Invalid Field: 'keywords'." }] });
  };
  const long = "how do i choose the best crm for a small team of ten";
  await keywordVolumesForAudit(env, job, {
    keywordRows: [
      { keyword: "best crm", impressions: 10 },
      { keyword: long, impressions: 9 }
    ],
    searchConsoleRows: [],
    fetcher: invalid,
    now: NOW
  });
  assert.deepEqual(sent, ["best crm"], "the 11-word query is never sent");
  assert.equal(await spent(db), 0, "a task error is refunded");

  const slowDb = createTestD1();
  const slow = async () => {
    throw Object.assign(new Error("timed out"), { name: "TimeoutError" });
  };
  await keywordVolumesForAudit({ ...env, WAITLIST_DB: slowDb }, job, {
    keywordRows: [{ keyword: "best crm", impressions: 10 }],
    searchConsoleRows: [],
    fetcher: slow,
    now: NOW
  });
  assert.equal(await spent(slowDb), DATAFORSEO_VOLUME_COST_USD, "a timeout may already be billed, so it is kept");
});
