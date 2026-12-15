import assert from "node:assert/strict";
import { test } from "node:test";
import { routeOrder } from "../shared/data-routes.js";
import { accuracyReport, compareSerp } from "../shared/serp-accuracy.js";
import { createAllowance } from "../shared/spend-budget.js";
import { dataForSeoRouted, googleSerp, litescrapeOn, rankPlanFor, serpProviders } from "../worker/lib/rank-tracking.js";
import { recordSpend } from "../worker/lib/spend-budget.js";
import { createTestD1 } from "./support/d1.mjs";
import { runAccuracy } from "../server/litescrape-accuracy.js";

const lite = { LITESCRAPE_API_KEY: "key", LITESCRAPE_LIVE: "true" };
const page = {
  search_metadata: { id: "x", status: "Success", ai_overview_state: null },
  organic_results: [
    { title: "Best CRM", link: "https://a.example/crm", position: 1, position_absolute: 2 },
    { title: "CRM guide", link: "https://www.b.example/guide", position: 2, position_absolute: 3 }
  ],
  ai_overview: {
    text_blocks: [
      { type: "paragraph", snippet: "A CRM keeps customer records." },
      { type: "list", list: [{ snippet: "Tracks deals." }] }
    ],
    references: [{ index: 0, link: "https://a.example/crm", title: "Best CRM", source: "A" }]
  },
  related_questions: [{ question: "What is a CRM?" }],
  submit_feedback_for_this_response_here: "https://api.litescrape.com/api/feedback/x"
};

function recorder(reply) {
  const calls = [];
  const fetcher = async (url, init) => {
    calls.push({ url: new URL(String(url)), headers: init?.headers || {} });
    return typeof reply === "function" ? reply(new URL(String(url))) : Response.json(reply);
  };
  return { calls, fetcher };
}

test("Litescrape stays off until both its key and the live switch are set, and then comes last", () => {
  assert.deepEqual(routeOrder("serp"), ["dataforseo", "serper", "litescrape"]);
  assert.equal(litescrapeOn({ LITESCRAPE_API_KEY: "key" }), false);
  assert.equal(litescrapeOn(lite), true);
  assert.deepEqual(serpProviders({ DATAFORSEO_LOGIN: "l", DATAFORSEO_PASSWORD: "p", ...lite }), [
    "dataforseo",
    "litescrape"
  ]);
  assert.deepEqual(
    serpProviders({ DATAFORSEO_LOGIN: "l", DATAFORSEO_PASSWORD: "p", ...lite, SERP_ROUTE: "litescrape" }),
    ["litescrape", "dataforseo"]
  );
});

test("with Litescrape first, daily and weekly checks still plan on the DataForSEO queue", async () => {
  const env = { DATAFORSEO_LOGIN: "l", DATAFORSEO_PASSWORD: "p", ...lite, SERP_ROUTE: "litescrape" };
  const withLitescrape = await rankPlanFor(env, "", "proof_monitoring");
  const dataForSeoOnly = await rankPlanFor({ DATAFORSEO_LOGIN: "l", DATAFORSEO_PASSWORD: "p" }, "", "proof_monitoring");
  assert.ok(withLitescrape.daily > 0);
  assert.deepEqual(withLitescrape, dataForSeoOnly);
});

test("a Litescrape page reads as ranks, an AI Overview and page features, and never calls the feedback link", async () => {
  const { calls, fetcher } = recorder(page);
  const allowance = createAllowance(1, 0);
  const serp = await googleSerp(lite, "crm", "GB", fetcher, Date.now(), allowance);
  assert.equal(serp.provider, "litescrape");
  assert.deepEqual(
    serp.organic.map((row) => [row.position, row.domain]),
    [
      [1, "a.example"],
      [2, "b.example"]
    ]
  );
  assert.equal(serp.aiOverview.shown, true);
  assert.equal(serp.aiOverview.fullText, "A CRM keeps customer records. Tracks deals.");
  assert.deepEqual(
    serp.aiOverview.references.map((ref) => ref.domain),
    ["a.example"]
  );
  assert.equal(serp.features.questions[0].q, "What is a CRM?");
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url.pathname, "/api/google/search");
  assert.deepEqual(Object.fromEntries(calls[0].url.searchParams), {
    q: "crm",
    gl: "gb",
    hl: "en",
    num: "10",
    device: "desktop",
    resolve_all_links: "false"
  });
  assert.equal(calls[0].headers.authorization, "Bearer key");
  assert.deepEqual([allowance.used, allowance.calls], [0.0003, 1]);
});

test("a deferred AI Overview is fetched with one more call", async () => {
  const deferred = { ...page, ai_overview: undefined, search_metadata: { ai_overview_state: "deferred" } };
  const { calls, fetcher } = recorder((url) =>
    Response.json(url.pathname.endsWith("/ai-overview") ? { ai_overview: page.ai_overview } : deferred)
  );
  const serp = await googleSerp(lite, "crm", "US", fetcher);
  assert.deepEqual(
    calls.map((call) => call.url.pathname),
    ["/api/google/search", "/api/google/ai-overview"]
  );
  assert.equal(serp.aiOverview.shown, true);
});

test("Litescrape out of credits falls back to the next provider and is refunded", async () => {
  const env = { ...lite, SERPER_API_KEY: "s", SERP_ROUTE: "litescrape" };
  const allowance = createAllowance(1, 0);
  const { fetcher } = recorder((url) =>
    url.hostname === "api.litescrape.com"
      ? Response.json({ error_code: "insufficient_credits" }, { status: 402 })
      : Response.json({ organic: [{ position: 1, link: "https://a.example/", title: "A" }] })
  );
  const original = console.error;
  console.error = () => {};
  const serp = await googleSerp(env, "crm", "US", fetcher, Date.now(), allowance).finally(() => {
    console.error = original;
  });
  assert.equal(serp.provider, "serper");
  assert.deepEqual(serp.fellBackFrom, ["litescrape"]);
  assert.deepEqual([allowance.used, allowance.calls], [0.001, 1]);
});

test("the accuracy check passes only with enough keywords, matching ranks and matching AI Overview presence", () => {
  const ref = {
    organic: [
      { position: 1, domain: "a.example" },
      { position: 2, domain: "b.example" }
    ],
    aiOverview: { shown: true }
  };
  assert.deepEqual(compareSerp(ref, { organic: [{ position: 2, domain: "a.example" }] }), {
    domains: 2,
    matched: 1,
    overview: false
  });
  const same = Array.from({ length: 200 }, (_, index) => ({ keyword: `k${index}`, reference: ref, candidate: ref }));
  assert.equal(accuracyReport(same).passed, true);
  assert.equal(accuracyReport(same.slice(0, 199)).passed, false);
  const off = same.map((pair, index) =>
    index < 21 ? { ...pair, candidate: { ...ref, aiOverview: { shown: false } } } : pair
  );
  const report = accuracyReport(off);
  assert.equal(report.overview, 0.895);
  assert.equal(report.passed, false);
  assert.equal(report.misses.length, 21);
});

test("the accuracy run asks DataForSEO and Litescrape for every keyword", async () => {
  const dfs = {
    tasks: [
      {
        status_code: 20000,
        result: [
          {
            items: [
              { type: "organic", rank_group: 1, url: "https://a.example/crm", title: "Best CRM" },
              { type: "organic", rank_group: 2, url: "https://www.b.example/guide", title: "CRM guide" },
              { type: "ai_overview", markdown: "A CRM keeps customer records.", references: [] }
            ]
          }
        ]
      }
    ]
  };
  const { calls, fetcher } = recorder((url) => Response.json(url.hostname === "api.litescrape.com" ? page : dfs));
  const report = await runAccuracy({
    keywords: ["crm", "best crm"],
    market: "US",
    env: { DATAFORSEO_LOGIN: "l", DATAFORSEO_PASSWORD: "p", LITESCRAPE_API_KEY: "key" },
    fetcher
  });
  assert.equal(calls.length, 4);
  assert.deepEqual([report.keywords, report.position, report.overview, report.passed], [2, 1, 1, false]);
});

test("mobile, other-engine and place checks stay on whatever order SERP_ROUTE gives", () => {
  const dfs = { DATAFORSEO_LOGIN: "l", DATAFORSEO_PASSWORD: "p" };
  assert.equal(dataForSeoRouted({ ...dfs, ...lite, SERP_ROUTE: "litescrape" }), true);
  assert.equal(dataForSeoRouted({ ...dfs, SERPER_API_KEY: "s", SERP_ROUTE: "serper" }), true);
  assert.equal(dataForSeoRouted({ SERPER_API_KEY: "s" }), false);
});

test("spend is filed under the provider that was charged", async () => {
  const db = createTestD1();
  const allowance = createAllowance(1, 0);
  allowance.take(0.0003, "litescrape");
  allowance.take(0.0006, "dataforseo");
  allowance.take(0.0006, "dataforseo");
  allowance.refund(0.0006, "dataforseo");
  allowance.take(0.001);
  assert.deepEqual(allowance.byVendor, [
    { vendor: "litescrape", calls: 1, used: 0.0003 },
    { vendor: "dataforseo", calls: 1, used: 0.0006 }
  ]);
  const now = Date.parse("2026-12-07T12:00:00Z");
  await recordSpend({ WAITLIST_DB: db }, "o@x.dev", "serper", allowance, now);
  const rows = db.rows(`SELECT owner_email, month, vendor, calls, usd FROM vendor_spend ORDER BY owner_email, vendor`);
  assert.deepEqual(
    rows
      .filter((row) => row.owner_email === "o@x.dev" && row.month.length === 7)
      .map((row) => [row.vendor, row.calls, Number(row.usd.toFixed(6))]),
    [
      ["dataforseo", 1, 0.0006],
      ["litescrape", 1, 0.0003],
      ["serper", 1, 0.001]
    ]
  );
  const total = rows.filter((row) => row.owner_email === "*");
  assert.deepEqual(
    total.map((row) => [row.calls, Number(row.usd.toFixed(6))]),
    [[3, 0.0019]]
  );

  const feature = createAllowance(1, 0);
  feature.take(0.0003, "litescrape");
  await recordSpend({ WAITLIST_DB: db }, "f@x.dev", "dataforseo-content-score", feature, now);
  assert.deepEqual(
    db
      .rows(`SELECT vendor FROM vendor_spend WHERE owner_email = 'f@x.dev' AND length(month) = 7`)
      .map((row) => row.vendor),
    ["litescrape-content-score"]
  );
});
