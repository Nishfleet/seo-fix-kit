import assert from "node:assert/strict";
import test from "node:test";
import fc from "fast-check";
import { AD_LIMITS, adGroupsCsv, validAdGroups } from "../shared/ad-copy.js";
import {
  ADS_ACCOUNT_TITLES,
  auditGoogleAdsAccount,
  negativeSuggestions,
  seoOverlap,
  wastedSearchTerms
} from "../shared/google-ads-audit.js";
import { teaseReport } from "../shared/report-teaser.js";
import { adsAccounts, parseAccountData, pickAccountForHost, readAccount } from "../worker/lib/google-ads.js";

const term = (term, cost, clicks, conversions, campaign = "Search") => ({ term, cost, clicks, conversions, campaign });

const account = {
  account: { id: "1", name: "Acme", currency: "USD" },
  campaigns: [
    { name: "Search", cost: 1000, conversions: 10, budgetLost: 0.3, rankLost: 0.1, bidding: "MANUAL_CPC" },
    { name: "Brand", cost: 100, conversions: 5, budgetLost: 0, rankLost: 0.6, bidding: "TARGET_CPA" }
  ],
  searchTerms: [
    term("boiler repair austin", 300, 40, 8),
    term("boiler repair jobs", 90, 12, 0),
    term("plumber jobs austin", 60, 9, 0),
    term("how to fix boiler pressure", 40, 5, 0),
    term("emergency plumber austin", 200, 25, 2),
    term("acme plumbing", 50, 30, 5, "Brand")
  ],
  keywords: [
    {
      text: "boiler repair",
      matchType: "BROAD",
      qualityScore: 3,
      landingPage: "BELOW_AVERAGE",
      cost: 400,
      bidding: "MANUAL_CPC"
    },
    { text: "emergency plumber", matchType: "PHRASE", qualityScore: 8, cost: 200, bidding: "MANUAL_CPC" }
  ],
  ads: [
    {
      type: "RESPONSIVE_SEARCH_AD",
      strength: "POOR",
      approval: "APPROVED",
      adGroup: "Boilers",
      finalUrls: ["https://acmeplumbing.example/boilers"]
    },
    {
      type: "RESPONSIVE_SEARCH_AD",
      strength: "EXCELLENT",
      approval: "DISAPPROVED",
      adGroup: "Emergency",
      finalUrls: ["https://www.acmeplumbing.example/"]
    }
  ],
  conversionActions: [
    { name: "Lead form", status: "ENABLED", primary: true, conversions: 15 },
    { name: "Calls", status: "ENABLED", primary: true, conversions: 0 }
  ]
};

test("an account audit finds wasted spend, negatives, overlap and every account problem", () => {
  const audit = auditGoogleAdsAccount(account, {
    host: "acmeplumbing.example",
    keywordRows: [{ query: "emergency plumber austin", position: 2, clicks: 50 }]
  });
  assert.equal(audit.totals.cost, 1100);
  assert.equal(audit.totals.cpa, 73.33);
  assert.deepEqual(
    audit.wasted.terms.map((row) => row.term),
    ["boiler repair jobs", "plumber jobs austin", "how to fix boiler pressure"]
  );
  assert.equal(audit.wasted.cost, 190);
  const negatives = audit.negatives.keywords.map((item) => `${item.matchType}:${item.keyword}`);
  assert.ok(negatives.includes("PHRASE:jobs"));
  assert.ok(
    !negatives.some((item) => /:boiler$|:repair$|:austin$/.test(item)),
    "never negates converting or keyword words"
  );
  assert.ok(audit.negatives.csv.startsWith("Campaign,Keyword,Criterion Type\n"));
  assert.deepEqual(
    audit.overlap.map((row) => row.term),
    ["emergency plumber austin"]
  );
  assert.deepEqual(audit.finalHosts, ["acmeplumbing.example"]);
  assert.deepEqual(audit.problems.map((item) => item.key).sort(), [
    "broadManual",
    "budgetLimited",
    "disapproved",
    "lowQuality",
    "overlap",
    "rankLimited",
    "silentConversions",
    "wasted",
    "weakAds"
  ]);
  for (const item of audit.problems) assert.equal(item.title, ADS_ACCOUNT_TITLES[item.key]);
  assert.match(audit.problems.find((item) => item.key === "lowQuality").fix, /page/);
});

test("no conversion tracking is critical, and unknown counts never claim an action is silent", () => {
  const none = auditGoogleAdsAccount({ ...account, conversionActions: [] });
  assert.equal(none.problems.find((item) => item.key === "noConversions").severity, "critical");
  const unknown = auditGoogleAdsAccount({
    ...account,
    conversionActions: [{ name: "Calls", status: "ENABLED", primary: true, conversions: null }]
  });
  assert.ok(!unknown.problems.some((item) => item.key === "silentConversions"));
});

test("property: suggested negatives never block a word from a converting search or an own keyword", () => {
  const word = fc.constantFrom(
    "boiler",
    "repair",
    "jobs",
    "free",
    "cheap",
    "austin",
    "diy",
    "salary",
    "pdf",
    "plumber"
  );
  const row = fc.record({
    term: fc.array(word, { minLength: 1, maxLength: 4 }).map((parts) => parts.join(" ")),
    cost: fc.integer({ min: 1, max: 500 }),
    clicks: fc.integer({ min: 0, max: 50 }),
    conversions: fc.constantFrom(0, 0, 1, 3)
  });
  fc.assert(
    fc.property(fc.array(row, { maxLength: 25 }), fc.array(word, { maxLength: 3 }), (rows, own) => {
      const keywords = own.map((text) => ({ text }));
      const wasted = wastedSearchTerms(rows, { cpa: 50 });
      const negatives = negativeSuggestions({ searchTerms: rows, keywords, wasted });
      const safe = new Set([
        ...rows.filter((item) => item.conversions > 0).flatMap((item) => item.term.split(" ")),
        ...own
      ]);
      const convertingTerms = new Set(rows.filter((item) => item.conversions > 0).map((item) => item.term));
      return negatives.every((item) =>
        item.matchType === "PHRASE" ? !safe.has(item.keyword) : !convertingTerms.has(item.keyword)
      );
    })
  );
});

test("property: wasted terms never convert and cost more than nothing", () => {
  const row = fc.record({
    term: fc.string({ minLength: 1, maxLength: 20 }),
    cost: fc.double({ min: 0, max: 100, noNaN: true }),
    clicks: fc.integer({ min: 0, max: 10 }),
    conversions: fc.constantFrom(0, 0.5, 2),
    status: fc.constantFrom("NONE", "ADDED", "EXCLUDED")
  });
  fc.assert(
    fc.property(fc.array(row, { maxLength: 30 }), fc.option(fc.double({ min: 1, max: 80, noNaN: true })), (rows, cpa) =>
      wastedSearchTerms(rows, { cpa }).every(
        (item) =>
          item.cost > 0 &&
          rows
            .filter((row) => row.term.trim().toLowerCase() === item.term)
            .every((row) => row.conversions === 0 && row.status !== "EXCLUDED")
      )
    )
  );
});

test("brand searches never count as SEO overlap", () => {
  const overlap = seoOverlap({
    searchTerms: [term("acme plumbing", 50, 20, 4), term("water heater install", 30, 4, 0)],
    keywordRows: [
      { query: "acme plumbing", position: 1, clicks: 300 },
      { query: "water heater install", position: 3, clicks: 12 }
    ],
    brand: "acme"
  });
  assert.deepEqual(
    overlap.map((row) => row.term),
    ["water heater install"]
  );
});

test("the teaser shows how much spend is wasted but not where", () => {
  const audit = auditGoogleAdsAccount(account, { host: "acmeplumbing.example" });
  const teaser = teaseReport({
    paidAds: {
      status: "ready",
      running: true,
      platforms: ["Google Ads"],
      problems: [],
      keywordPlan: { bidGaps: [], alreadyWinning: [] },
      negatives: { keywords: [] },
      account: audit
    }
  });
  assert.equal(teaser.paidAds.account.wastedCost, 190);
  assert.ok(!/boiler repair jobs|plumber jobs/.test(JSON.stringify(teaser)));
});

test("Google Ads rows parse into the audit shape, and the account with ads on this site is picked", async () => {
  const calls = [];
  const fake = {
    listAccessible: async () => ["customers/111", "customers/222"],
    search: async (id, query, login = "") => {
      calls.push([id, query.split(" FROM ")[1].split(" ")[0], login]);
      if (/FROM customer_client/.test(query))
        return [{ customerClient: { id: "333", descriptiveName: "Client", manager: false, status: "ENABLED" } }];
      if (/FROM customer$/.test(query) || (/FROM customer\b(?! WHERE)/.test(query) && !/segments/.test(query)))
        return [{ customer: id === "111" ? { manager: true } : { descriptiveName: "Other", currencyCode: "EUR" } }];
      if (/FROM ad_group_ad/.test(query))
        return id === "333"
          ? [
              {
                adGroupAd: { ad: { finalUrls: ["https://www.acmeplumbing.example/x"], type: "RESPONSIVE_SEARCH_AD" } },
                adGroup: { name: "A" }
              }
            ]
          : [{ adGroupAd: { ad: { finalUrls: ["https://elsewhere.example/"] } } }];
      if (/FROM search_term_view/.test(query))
        return [
          {
            searchTermView: { searchTerm: "boiler jobs" },
            campaign: { name: "S" },
            metrics: { costMicros: "12500000", clicks: "4" }
          }
        ];
      if (/FROM keyword_view/.test(query))
        return [{ adGroup: { id: "9" }, adGroupCriterion: { criterionId: "7" }, metrics: { costMicros: "3000000" } }];
      if (/FROM ad_group_criterion/.test(query))
        return [
          {
            adGroup: { id: "9" },
            adGroupCriterion: {
              criterionId: "7",
              keyword: { text: "boiler", matchType: "BROAD" },
              qualityInfo: { qualityScore: 3 }
            }
          }
        ];
      if (/segments.conversion_action/.test(query))
        return [
          { segments: { conversionAction: "customers/333/conversionActions/5" }, metrics: { allConversions: 2 } }
        ];
      if (/FROM conversion_action/.test(query))
        return [{ conversionAction: { id: "5", name: "Lead", status: "ENABLED", primaryForGoal: true } }];
      return [];
    }
  };
  const accounts = await adsAccounts(fake);
  assert.deepEqual(
    accounts.map((item) => [item.id, item.loginCustomerId]),
    [
      ["333", "111"],
      ["222", ""]
    ]
  );
  const picked = await pickAccountForHost(fake, accounts, "acmeplumbing.example");
  assert.equal(picked.account.id, "333");
  const data = await readAccount(fake, picked.account, picked.ads);
  assert.equal(data.searchTerms[0].cost, 12.5);
  assert.equal(data.keywords[0].cost, 3);
  assert.equal(data.keywords[0].qualityScore, 3);
  assert.equal(data.conversionActions[0].conversions, 2);
  assert.ok(calls.filter(([id]) => id === "333").every(([, , login]) => login === "111"));
  assert.equal(
    parseAccountData({ conversionActions: [{ conversionAction: { id: "1" } }] }).conversionActions[0].conversions,
    null
  );
});

test("property: AI ad groups that pass validation always fit Google's limits", () => {
  const group = fc.record({
    name: fc.string({ maxLength: 100 }),
    keywords: fc.array(fc.string({ maxLength: 90 }), { maxLength: 25 }),
    headlines: fc.array(fc.string({ maxLength: 40 }), { maxLength: 20 }),
    descriptions: fc.array(fc.string({ maxLength: 100 }), { maxLength: 6 }),
    path1: fc.string({ maxLength: 30 }),
    path2: fc.string({ maxLength: 30 })
  });
  fc.assert(
    fc.property(fc.array(group, { maxLength: 5 }), (groups) => {
      const valid = validAdGroups({ ad_groups: groups });
      const csv = adGroupsCsv(valid, "https://acme.example/");
      return (
        valid.length <= AD_LIMITS.groups &&
        valid.every(
          (item) =>
            item.headlines.length >= 3 &&
            item.headlines.length <= 15 &&
            item.headlines.every((text) => text.length <= 30 && !text.includes("!")) &&
            item.descriptions.length >= 2 &&
            item.descriptions.every((text) => text.length <= 90) &&
            item.path1.length <= 15 &&
            item.path2.length <= 15
        ) &&
        csv.trim().split("\n").length === valid.length + 1
      );
    })
  );
});

test("AI ad copy uses only paid plans, sends page facts and returns only valid ads", async () => {
  const { writeAdCopy } = await import("../worker/lib/ad-copy.js");
  const report = {
    url: "https://acme.example/",
    pages: [
      {
        url: "https://acme.example/",
        rendered: {
          title: "Boiler repair | Acme",
          h1s: ["Boiler repair in Austin"],
          leadText: "Same-day boiler repair."
        }
      }
    ],
    paidAds: {
      keywordPlan: {
        bidGaps: [
          { keyword: "boiler repair cost", source: "keyword-planner" },
          { keyword: "private console query", source: "search-console" }
        ],
        alreadyWinning: [{ query: "another console query" }]
      },
      account: { converting: [{ term: "private ads search term" }] }
    }
  };
  const env = { AI_VISIBILITY_ANTHROPIC_API_KEY: "test" };
  await assert.rejects(writeAdCopy(env, { ownerEmail: "a@b.c", accessMode: "", report }), { status: 402 });
  let sent;
  const reply = {
    ad_groups: [
      {
        name: "Boiler repair",
        keywords: ["boiler repair cost"],
        headlines: [
          "Boiler Repair in Austin",
          "Same-Day Boiler Repair",
          "Book a Boiler Repair",
          "Way too long headline for google ads"
        ],
        descriptions: ["Same-day boiler repair across Austin.", "Book online in two minutes."],
        path1: "boiler repair",
        path2: "austin"
      }
    ]
  };
  const fetcher = async (url, init) => {
    sent = JSON.parse(init.body);
    return new Response(
      JSON.stringify({ stop_reason: "end_turn", content: [{ type: "text", text: JSON.stringify(reply) }] })
    );
  };
  const result = await writeAdCopy(env, { ownerEmail: "", accessMode: "founder-override", report }, { fetcher });
  assert.match(sent.messages[0].content, /boiler repair cost/);
  assert.match(sent.messages[0].content, /Boiler repair in Austin/);
  assert.doesNotMatch(
    sent.messages[0].content,
    /console query|ads search term/,
    "Google user data never goes to the AI"
  );
  assert.equal(result.adGroups[0].headlines.length, 3);
  assert.equal(result.adGroups[0].path1, "boiler-repair");
  assert.equal(result.finalUrl, "https://acme.example/");
});

test("approved Google Ads changes: only proposed ids are sent, partial failures are mapped, repeats are skipped", async () => {
  const { randomBytes } = await import("node:crypto");
  const { createTestD1 } = await import("./support/d1.mjs");
  const { saveGoogleConnection, GOOGLE_SCOPES } = await import("../worker/lib/google.js");
  const { applyAdsChanges, listAppliedChanges, negativeOperations, selectChanges } =
    await import("../worker/lib/ads-changes.js");
  const audited = auditGoogleAdsAccount(
    {
      ...account,
      account: { id: "123-456-7890", name: "Acme", currency: "USD", loginCustomerId: "999" },
      searchTerms: account.searchTerms.map((row) => ({ ...row, campaignId: row.campaign === "Brand" ? "22" : "11" }))
    },
    { host: "acme.example" }
  );
  assert.ok(audited.changes.length >= 1, "wasted search terms propose negative keyword changes");
  for (const change of audited.changes) {
    assert.equal(change.type, "add_negative_keyword");
    assert.ok(change.campaigns.every((campaign) => /^\d+$/.test(campaign.id)));
  }

  fc.assert(
    fc.property(
      fc.array(fc.oneof(fc.constantFrom(...audited.changes.map((c) => c.id)), fc.string()), { maxLength: 60 }),
      (ids) => {
        const picked = selectChanges(audited, ids);
        const proposed = new Set(audited.changes.map((c) => c.id));
        assert.ok(picked.every((change) => proposed.has(change.id) && ids.includes(change.id)));
        for (const { operation } of negativeOperations("1234567890", picked)) {
          assert.equal(operation.create.negative, true);
          assert.match(operation.create.campaign, /^customers\/1234567890\/campaigns\/\d+$/);
        }
      }
    )
  );

  const db = createTestD1();
  const env = {
    WAITLIST_DB: db,
    GOOGLE_OAUTH_CLIENT_ID: "client",
    GOOGLE_OAUTH_CLIENT_SECRET: "secret",
    GOOGLE_TOKEN_KEY: randomBytes(32).toString("base64url"),
    GOOGLE_ADS_DEVELOPER_TOKEN: "dev"
  };
  const owner = "owner@acme.example";
  const report = { paidAds: { account: audited } };
  const ids = audited.changes.map((change) => change.id);
  const args = { ownerEmail: owner, accessMode: "founder-override", reportId: "r1", report, changeIds: ids };
  await assert.rejects(applyAdsChanges(env, args), { status: 409, code: "ADS_NOT_CONNECTED" });
  await saveGoogleConnection(env, owner, {
    refreshToken: "refresh",
    scope: `${GOOGLE_SCOPES.searchConsole} ${GOOGLE_SCOPES.ads}`,
    googleEmail: "o@gmail.com"
  });
  await assert.rejects(applyAdsChanges(env, { ...args, changeIds: ["made-up"] }), { status: 400 });

  const realFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response(JSON.stringify({ access_token: "token" }));
  const sent = [];
  const fetcher = async (url, init) => {
    const body = JSON.parse(init.body);
    sent.push({ url, headers: init.headers, body });
    return new Response(
      JSON.stringify({
        results: body.operations.map((_, index) => (index === 0 ? {} : { resourceName: `crit/${index}` })),
        partialFailureError: {
          details: [
            {
              errors: [
                {
                  message: "Duplicate negative keyword.",
                  location: { fieldPathElements: [{ fieldName: "operations", index: 0 }] }
                }
              ]
            }
          ]
        }
      })
    );
  };
  try {
    const first = await applyAdsChanges(env, args, { fetcher });
    const total = negativeOperations("1234567890", audited.changes).length;
    assert.equal(sent.length, 1);
    assert.match(sent[0].url, /customers\/1234567890\/campaignCriteria:mutate$/);
    assert.equal(sent[0].headers["login-customer-id"], "999");
    assert.equal(sent[0].body.partialFailure, true);
    assert.equal(sent[0].body.operations.length, total);
    assert.equal(first.failed, 1);
    assert.equal(first.applied, total - 1);
    assert.equal(first.results[0].error, "Duplicate negative keyword.");

    const second = await applyAdsChanges(env, { ...args, reportId: "r2" }, { fetcher });
    assert.equal(second.skippedAlreadyApplied, total - 1, "a newer report never re-adds an applied negative");
    assert.equal(sent[1].body.operations.length, 1, "only the failed change is retried");
    const rows = await listAppliedChanges(env, owner, "r1");
    assert.equal(rows.filter((row) => row.status === "applied").length, total - 1);
  } finally {
    globalThis.fetch = realFetch;
  }
});
