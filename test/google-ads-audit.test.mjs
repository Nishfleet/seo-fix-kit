import assert from "node:assert/strict";
import { deflateRawSync } from "node:zlib";
import test from "node:test";
import fc from "fast-check";
import { AD_LIMITS, AI_GENERATED_LABEL, adGroupsCsv, validAdGroups } from "../shared/ad-copy.js";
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
        csv.trim().split("\n").length === valid.length + 1 &&
        csv.split("\n")[0].endsWith(",Labels") &&
        csv
          .trim()
          .split("\n")
          .slice(1)
          .every((line) => line.endsWith(`,${AI_GENERATED_LABEL}`))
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
  const { createTestD1 } = await import("./support/d1.mjs");
  const env = { AI_VISIBILITY_ANTHROPIC_API_KEY: "test", WAITLIST_DB: createTestD1() };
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
    GOOGLE_ADS_ENABLED: "true"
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
    assert.ok(!("developer-token" in sent[0].headers), "developer tokens were retired on 9 Sep 2026");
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

function zipOf(name, text) {
  const data = deflateRawSync(Buffer.from(text));
  const nameBytes = Buffer.from(name);
  const local = Buffer.alloc(30);
  local.writeUInt32LE(0x04034b50, 0);
  local.writeUInt16LE(8, 8);
  local.writeUInt32LE(data.length, 18);
  local.writeUInt32LE(Buffer.byteLength(text), 22);
  local.writeUInt16LE(nameBytes.length, 26);
  const central = Buffer.alloc(46);
  central.writeUInt32LE(0x02014b50, 0);
  central.writeUInt16LE(8, 10);
  central.writeUInt32LE(data.length, 20);
  central.writeUInt32LE(Buffer.byteLength(text), 24);
  central.writeUInt16LE(nameBytes.length, 28);
  const centralOffset = local.length + nameBytes.length + data.length;
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(1, 8);
  end.writeUInt16LE(1, 10);
  end.writeUInt32LE(central.length + nameBytes.length, 12);
  end.writeUInt32LE(centralOffset, 16);
  return new Uint8Array(Buffer.concat([local, nameBytes, data, central, nameBytes, end]));
}

const csvText = (rows) =>
  `\uFEFF${rows.map((row) => row.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(",")).join("\r\n")}\r\n`;

test("Microsoft Advertising reports unzip and parse back to the rows that were written", async () => {
  const { reportRows, unzipFirstFile } = await import("../worker/lib/microsoft-ads.js");
  const cell = fc.string({ maxLength: 20 }).filter((text) => !/[\r\n]/.test(text) && text.trim() === text && text);
  await fc.assert(
    fc.asyncProperty(fc.array(fc.tuple(cell, cell, cell), { minLength: 1, maxLength: 20 }), async (rows) => {
      const parsed = reportRows(await unzipFirstFile(zipOf("report.csv", csvText([["A", "B", "C"], ...rows]))));
      assert.deepEqual(
        parsed.map((row) => [row.A, row.B, row.C]),
        rows
      );
    }),
    { numRuns: 50 }
  );
});

test("Microsoft Advertising: audit reads the account that advertises the site, and approved negatives are applied", async () => {
  const { randomBytes } = await import("node:crypto");
  const { createTestD1 } = await import("./support/d1.mjs");
  const { microsoftAdsAccountForAudit, saveMicrosoftConnection } = await import("../worker/lib/microsoft-ads.js");
  const { applyAdsChanges } = await import("../worker/lib/ads-changes.js");
  const env = {
    WAITLIST_DB: createTestD1(),
    GOOGLE_TOKEN_KEY: randomBytes(32).toString("base64url"),
    MICROSOFT_ADS_CLIENT_ID: "client",
    MICROSOFT_ADS_CLIENT_SECRET: "secret",
    MICROSOFT_ADS_DEVELOPER_TOKEN: "dev"
  };
  const owner = "owner@acme.example";
  const job = { owner_email: owner, access_mode: "founder-override", target_url: "https://acme.example/" };
  assert.equal(await microsoftAdsAccountForAudit(env, job), null, "nothing runs before the owner connects");
  await saveMicrosoftConnection(env, owner, { refreshToken: "refresh-1", email: "o@outlook.com" });

  const reports = {
    campaigns: [
      [
        "AccountId",
        "AccountName",
        "CurrencyCode",
        "CampaignId",
        "CampaignName",
        "CampaignStatus",
        "Spend",
        "Conversions",
        "ImpressionLostToBudgetPercent",
        "ImpressionLostToRankAggPercent"
      ],
      ["7", "Acme", "USD", "11", "Search", "Active", "1,000.00", "10", "30.00%", "10.00%"],
      ["8", "Other", "USD", "99", "Other", "Active", "500.00", "1", "0", "0"]
    ],
    searchTerms: [
      [
        "AccountId",
        "CampaignId",
        "CampaignName",
        "AdGroupName",
        "SearchQuery",
        "DestinationUrl",
        "Spend",
        "Clicks",
        "Conversions"
      ],
      ...account.searchTerms.map((row) => [
        "7",
        "11",
        "Search",
        "Boilers",
        row.term,
        "https://acme.example/",
        row.cost,
        row.clicks,
        row.conversions
      ]),
      ["8", "99", "Other", "x", "other jobs", "https://other.example/", "500", "9", "0"]
    ],
    keywords: [
      [
        "AccountId",
        "CampaignName",
        "AdGroupName",
        "Keyword",
        "BidMatchType",
        "BidStrategyType",
        "QualityScore",
        "ExpectedCtr",
        "AdRelevance",
        "LandingPageExperience",
        "FinalUrl",
        "Spend",
        "Clicks",
        "Conversions"
      ],
      [
        "7",
        "Search",
        "Boilers",
        "boiler repair",
        "Broad",
        "ManualCpc",
        "3",
        "2",
        "2",
        "1",
        "https://www.acme.example/boilers",
        "400",
        "50",
        "3"
      ]
    ]
  };
  const kindOf = {
    CampaignPerformanceReportRequest: "campaigns",
    SearchQueryPerformanceReportRequest: "searchTerms",
    KeywordPerformanceReportRequest: "keywords"
  };
  const calls = [];
  let refreshCount = 0;
  const fetcher = async (url, init = {}) => {
    calls.push({ url, headers: init.headers || {}, body: init.body });
    if (new URL(url).hostname === "login.microsoftonline.com") {
      refreshCount += 1;
      assert.match(
        init.body,
        new RegExp(`refresh_token=refresh-${refreshCount}`),
        "a rotated refresh token is used next time"
      );
      return Response.json({ access_token: "token", refresh_token: `refresh-${refreshCount + 1}` });
    }
    if (new URL(url).hostname === "download.example")
      return new Response(zipOf("r.csv", csvText(reports[url.split("/").pop()])));
    const body = JSON.parse(init.body);
    assert.equal(init.headers.developertoken, "dev");
    if (url.endsWith("/User/Query")) return Response.json({ CustomerRoles: [{ CustomerId: "500", AccountIds: [] }] });
    if (url.endsWith("/AccountsInfo/Query"))
      return Response.json({
        AccountsInfo: [
          { Id: "7", Name: "Acme", AccountLifeCycleStatus: "Active" },
          { Id: "8", Name: "Other", AccountLifeCycleStatus: "Active" },
          { Id: "9", Name: "Closed", AccountLifeCycleStatus: "Inactive" }
        ]
      });
    if (url.endsWith("/GenerateReport/Submit")) {
      assert.deepEqual(body.ReportRequest.Scope.AccountIds, ["7", "8"]);
      assert.equal(body.ReportRequest.Time.PredefinedTime, "Last30Days");
      return Response.json({ ReportRequestId: kindOf[body.ReportRequest.Type] });
    }
    if (url.endsWith("/GenerateReport/Poll"))
      return Response.json({
        ReportRequestStatus: {
          Status: "Success",
          ReportDownloadUrl: `https://download.example/${body.ReportRequestId}`
        }
      });
    if (url.endsWith("/EntityNegativeKeywords")) {
      assert.equal(init.headers.customerid, "500");
      assert.equal(init.headers.customeraccountid, "7");
      for (const entity of body.EntityNegativeKeywords) {
        assert.equal(entity.EntityType, "Campaign");
        assert.equal(entity.EntityId, "11");
        assert.match(entity.NegativeKeywords[0].MatchType, /^(Phrase|Exact)$/);
      }
      return Response.json({
        NegativeKeywordIds: body.EntityNegativeKeywords.map((_, index) => ({ Ids: [String(1000 + index)] })),
        NestedPartialErrors: [{ Index: 0, BatchErrors: [{ Index: 0, Message: "Duplicate negative keyword." }] }]
      });
    }
    throw new Error(`unexpected ${url}`);
  };

  const audited = await microsoftAdsAccountForAudit(env, job, { fetcher, wait: async () => {} });
  assert.equal(audited.status, "ready");
  assert.equal(audited.platform, "microsoft");
  assert.equal(audited.account.id, "7", "the account whose ads point at the audited site is picked");
  assert.equal(audited.account.customerId, "500");
  assert.equal(audited.totals.cost, 1000);
  assert.ok(audited.problems.some((item) => item.key === "wasted"));
  assert.ok(audited.problems.some((item) => item.key === "budgetLimited"));
  assert.ok(audited.problems.some((item) => item.key === "broadManual"));
  assert.ok(audited.problems.some((item) => item.key === "lowQuality" && /landing page/.test(item.evidence)));
  assert.ok(!audited.problems.some((item) => item.key === "noConversions"), "conversions were recorded");
  assert.doesNotMatch(JSON.stringify(audited.problems), /Google Ads|Tag Assistant/);
  assert.ok(!audited.wasted.terms.some((row) => row.term === "other jobs"), "another account's search terms stay out");
  assert.ok(audited.changes.length > 0);

  const report = { paidAds: { microsoftAccount: audited } };
  const ids = audited.changes.map((change) => change.id);
  const args = { ownerEmail: owner, accessMode: "founder-override", reportId: "r1", report, changeIds: ids };
  await assert.rejects(applyAdsChanges(env, args, { fetcher }), { code: "NO_ADS_ACCOUNT" }, "defaults to Google");
  const result = await applyAdsChanges(env, { ...args, platform: "microsoft" }, { fetcher });
  assert.equal(result.failed, 1);
  assert.equal(result.applied, ids.length - 1);
  assert.equal(result.results[0].error, "Duplicate negative keyword.");
  const again = await applyAdsChanges(env, { ...args, platform: "microsoft", reportId: "r2" }, { fetcher });
  assert.equal(again.skippedAlreadyApplied, ids.length - 1);
});

test("a Microsoft account that recorded no conversions is flagged with Microsoft wording", () => {
  const audited = auditGoogleAdsAccount(
    { ...account, conversionActions: null, campaigns: account.campaigns.map((row) => ({ ...row, conversions: 0 })) },
    { host: "acme.example", platform: "microsoft" }
  );
  const missing = audited.problems.find((item) => item.key === "noConversions");
  assert.ok(missing);
  assert.match(missing.title, /Microsoft Advertising/);
  assert.match(missing.fix, /UET/);
});

test("property: pause and budget proposals only touch money that bought nothing, and move no more than was wasted", async () => {
  const { budgetMoveChanges, pauseKeywordChanges } = await import("../shared/google-ads-audit.js");
  const id = fc.integer({ min: 1, max: 99999 }).map(String);
  const keyword = fc.record({
    text: fc.constantFrom("a", "b", "c", "d"),
    adGroupId: id,
    criterionId: id,
    cost: fc.integer({ min: 0, max: 500 }),
    clicks: fc.integer({ min: 0, max: 50 }),
    conversions: fc.constantFrom(0, 0, 1, 3)
  });
  const campaign = fc.record({
    id,
    name: fc.constantFrom("A", "B", "C"),
    cost: fc.integer({ min: 1, max: 3000 }),
    conversions: fc.integer({ min: 0, max: 40 }),
    budget: fc.integer({ min: 0, max: 200 }),
    budgetLost: fc.double({ min: 0, max: 1, noNaN: true }),
    sharedBudget: fc.boolean()
  });
  const property = fc.property(
    fc.array(keyword, { maxLength: 20 }),
    fc.array(campaign, { maxLength: 8 }),
    fc.integer({ min: 0, max: 5000 }),
    fc.integer({ min: 0, max: 50 }),
    (keywords, campaigns, wastedCost, conversions) => {
      const totals = { cost: 3000, conversions, cpa: conversions ? 3000 / conversions : null };
      const pauses = pauseKeywordChanges(keywords, totals);
      if (!conversions) assert.equal(pauses.length, 0, "never pause anything while conversions aren't tracked");
      for (const change of pauses) {
        const source = keywords.find((row) => `pause:${row.adGroupId}:${row.criterionId}` === change.id);
        assert.equal(source.conversions, 0);
        assert.ok(source.clicks >= 10 && source.cost >= totals.cpa);
      }
      const moves = budgetMoveChanges(campaigns, { wastedCost, totals });
      const added = moves.reduce((sum, change) => sum + change.to - change.from, 0);
      assert.ok(added <= wastedCost / 30 + 0.01, "a budget move never adds more than the daily waste it replaces");
      for (const change of moves) {
        const source = campaigns.find((row) => row.id === change.campaignId);
        assert.ok(source.conversions > 0 && !source.sharedBudget && source.budgetLost >= 0.1);
        assert.ok(change.to > change.from && change.to <= change.from * 1.5 + 0.01);
      }
    }
  );
  fc.assert(property);
  fc.assert(property, { seed: 108043749 });
  const duplicated = [
    { id: "99989", name: "A", cost: 1, conversions: 0, budget: 0, budgetLost: 0, sharedBudget: false },
    { id: "99989", name: "A", cost: 1, conversions: 1, budget: 2, budgetLost: 0.332220367278798, sharedBudget: false }
  ];
  assert.deepEqual(
    budgetMoveChanges(duplicated, { wastedCost: 30, totals: { cost: 3000, conversions: 1, cpa: 3000 } }),
    []
  );
});

test("approved pauses, budget moves and paused ads go to the right Google Ads and Microsoft endpoints", async () => {
  const { randomBytes } = await import("node:crypto");
  const { createTestD1 } = await import("./support/d1.mjs");
  const { saveGoogleConnection, GOOGLE_SCOPES } = await import("../worker/lib/google.js");
  const { saveMicrosoftConnection } = await import("../worker/lib/microsoft-ads.js");
  const { applyAdsChanges, publishAdDraft } = await import("../worker/lib/ads-changes.js");
  const data = {
    ...account,
    account: { id: "1234567890", name: "Acme", currency: "USD", customerId: "500" },
    campaigns: [
      {
        ...account.campaigns[0],
        conversions: 14,
        id: "11",
        budget: 50,
        budgetId: "customers/1234567890/campaignBudgets/77",
        sharedBudget: false
      },
      {
        ...account.campaigns[1],
        conversions: 1,
        id: "22",
        budget: 10,
        budgetId: "customers/1234567890/campaignBudgets/78"
      }
    ],
    searchTerms: account.searchTerms.map((row) => ({ ...row, campaignId: row.campaign === "Brand" ? "22" : "11" })),
    keywords: [
      ...account.keywords.map((row, index) => ({
        ...row,
        adGroupId: "300",
        adGroup: "Boilers",
        criterionId: String(900 + index),
        campaign: "Search",
        campaignId: "11",
        clicks: 40,
        conversions: 3,
        finalUrl: "https://acmeplumbing.example/boilers"
      })),
      {
        text: "boiler parts",
        matchType: "PHRASE",
        adGroupId: "300",
        adGroup: "Boilers",
        criterionId: "999",
        campaign: "Search",
        campaignId: "11",
        cost: 180,
        clicks: 30,
        conversions: 0
      }
    ]
  };
  const audited = auditGoogleAdsAccount(data, { host: "acmeplumbing.example" });
  const pause = audited.changes.find((change) => change.type === "pause_keyword");
  const budget = audited.changes.find((change) => change.type === "raise_budget");
  assert.equal(pause?.id, "pause:300:999");
  assert.equal(budget?.campaignId, "11");
  assert.ok(budget.to > 50 && budget.to <= 75);
  assert.match(pause.label, /Pause keyword "boiler parts"/);
  assert.deepEqual(
    audited.adGroups.map((group) => group.id),
    ["300"]
  );

  const db = createTestD1();
  const env = {
    WAITLIST_DB: db,
    GOOGLE_OAUTH_CLIENT_ID: "client",
    GOOGLE_OAUTH_CLIENT_SECRET: "secret",
    GOOGLE_TOKEN_KEY: randomBytes(32).toString("base64url"),
    GOOGLE_ADS_ENABLED: "true",
    MICROSOFT_ADS_CLIENT_ID: "client",
    MICROSOFT_ADS_CLIENT_SECRET: "secret",
    MICROSOFT_ADS_DEVELOPER_TOKEN: "dev"
  };
  const owner = "owner@acmeplumbing.example";
  await saveGoogleConnection(env, owner, {
    refreshToken: "refresh",
    scope: `${GOOGLE_SCOPES.searchConsole} ${GOOGLE_SCOPES.ads}`,
    googleEmail: "o@gmail.com"
  });
  await saveMicrosoftConnection(env, owner, { refreshToken: "refresh", email: "o@outlook.com" });
  const report = {
    url: "https://acmeplumbing.example/",
    paidAds: { account: audited, microsoftAccount: { ...audited, platform: "microsoft" } }
  };
  const sent = [];
  const realFetch = globalThis.fetch;
  globalThis.fetch = async () => Response.json({ access_token: "token" });
  const fetcher = async (url, init = {}) => {
    if (new URL(url).hostname === "login.microsoftonline.com") return Response.json({ access_token: "token" });
    const body = JSON.parse(init.body);
    sent.push({ url, method: init.method, body });
    if (new URL(url).hostname === "googleads.googleapis.com")
      return Response.json({ results: body.operations.map((_, index) => ({ resourceName: `r/${index}` })) });
    if (url.endsWith("/Ads")) return Response.json({ AdIds: ["5"], PartialErrors: [] });
    return Response.json({ PartialErrors: [] });
  };
  const args = {
    ownerEmail: owner,
    accessMode: "founder-override",
    reportId: "r1",
    report,
    changeIds: [pause.id, budget.id]
  };
  const ad = {
    adGroupId: "300",
    headlines: ["Boiler Repair Today", "Same-Day Boiler Repair", "Book a Boiler Engineer"],
    descriptions: ["Same-day boiler repair across Austin.", "Book online in two minutes."],
    path1: "boilers"
  };
  try {
    const google = await applyAdsChanges(env, args, { fetcher });
    assert.equal(google.applied, 2);
    const pauseCall = sent.find((call) => call.url.endsWith("/adGroupCriteria:mutate"));
    assert.deepEqual(pauseCall.body.operations, [
      {
        update: { resourceName: "customers/1234567890/adGroupCriteria/300~999", status: "PAUSED" },
        updateMask: "status"
      }
    ]);
    const budgetCall = sent.find((call) => call.url.endsWith("/campaignBudgets:mutate"));
    assert.equal(budgetCall.body.operations[0].update.resourceName, "customers/1234567890/campaignBudgets/77");
    assert.equal(budgetCall.body.operations[0].update.amountMicros, String(Math.round(budget.to * 100) * 10_000));

    await assert.rejects(
      publishAdDraft(env, { ...args, draft: { ...ad, finalUrl: "https://evil.example/" } }, { fetcher }),
      { code: "INVALID_FINAL_URL" }
    );
    await assert.rejects(publishAdDraft(env, { ...args, draft: { ...ad, adGroupId: "1" } }, { fetcher }), {
      code: "UNKNOWN_AD_GROUP"
    });
    const published = await publishAdDraft(env, { ...args, draft: ad }, { fetcher });
    assert.equal(published.status, "published_paused");
    const adCall = sent.find((call) => call.url.endsWith("/adGroupAds:mutate"));
    assert.equal(adCall.body.operations[0].create.status, "PAUSED");
    assert.equal(adCall.body.operations[0].create.ad.finalUrls[0], "https://acmeplumbing.example/boilers");
    assert.equal((await publishAdDraft(env, { ...args, draft: ad }, { fetcher })).status, "already_published");

    sent.length = 0;
    const microsoft = await applyAdsChanges(env, { ...args, platform: "microsoft" }, { fetcher });
    assert.equal(microsoft.applied, 2);
    const keywordCall = sent.find((call) => call.url.endsWith("/Keywords"));
    assert.equal(keywordCall.method, "PUT");
    assert.deepEqual(keywordCall.body, { AdGroupId: "300", Keywords: [{ Id: "999", Status: "Paused" }] });
    const campaignCall = sent.find((call) => call.url.endsWith("/Campaigns"));
    assert.equal(campaignCall.method, "PUT");
    assert.deepEqual(campaignCall.body.Campaigns, [{ Id: "11", DailyBudget: budget.to }]);
    await publishAdDraft(env, { ...args, platform: "microsoft", draft: ad }, { fetcher });
    const msAd = sent.find((call) => call.url.endsWith("/Ads")).body.Ads[0];
    assert.equal(msAd.Type, "ResponsiveSearch");
    assert.equal(msAd.Status, "Paused");
    assert.deepEqual(msAd.Headlines[0], { Asset: { Type: "TextAsset", Text: "Boiler Repair Today" } });
  } finally {
    globalThis.fetch = realFetch;
  }
});

test("property: ChatGPT ads proposals only pause campaigns that spent with no clicks, and totals add up", async () => {
  const { auditOpenaiAdsAccount } = await import("../shared/openai-ads-audit.js");
  const campaign = fc.record({
    id: fc.stringMatching(/^cmp_[a-z0-9]{1,6}$/),
    name: fc.constantFrom("A", "B", "C"),
    impressions: fc.integer({ min: 0, max: 50_000 }),
    clicks: fc.integer({ min: 0, max: 500 }),
    spend: fc.integer({ min: 0, max: 5000 }),
    conversions: fc.constant(null)
  });
  fc.assert(
    fc.property(fc.uniqueArray(campaign, { selector: (row) => row.id, maxLength: 10 }), (campaigns) => {
      const audit = auditOpenaiAdsAccount({ account: { id: "acct_1", currency: "usd" }, campaigns });
      assert.equal(audit.currency, "USD");
      assert.equal(
        audit.totals.clicks,
        campaigns.reduce((sum, row) => sum + row.clicks, 0)
      );
      assert.ok(Math.abs(audit.totals.spend - campaigns.reduce((sum, row) => sum + row.spend, 0)) < 0.01);
      for (const change of audit.changes) {
        const source = campaigns.find((row) => row.id === change.campaignId);
        assert.equal(change.type, "pause_campaign");
        assert.equal(source.clicks, 0);
        assert.ok(source.spend >= 5);
      }
      assert.equal(new Set(audit.changes.map((change) => change.id)).size, audit.changes.length);
    })
  );
});

test("ChatGPT ads: a pasted key is checked, the audit reads campaign insights, and approved pauses hit OpenAI", async () => {
  const { randomBytes } = await import("node:crypto");
  const { createTestD1 } = await import("./support/d1.mjs");
  const { parseCampaignInsights } = await import("../shared/openai-ads-audit.js");
  const { fetchOpenaiAdAccount, openaiAdsAccountForAudit, openaiAdsClient, saveOpenaiAdsConnection } =
    await import("../worker/lib/openai-ads.js");
  const { applyAdsChanges } = await import("../worker/lib/ads-changes.js");

  assert.deepEqual(
    parseCampaignInsights({
      data: [
        { campaign_id: "cmp_1", "campaign.impressions": 10, "campaign.clicks": 0, "campaign.spend": 12.5 },
        { campaign: { id: "cmp_2", name: "Two" }, metrics: { impressions: 5, clicks: 1, spend_micros: 2_500_000 } },
        { campaign_id: "../bad", impressions: 1 }
      ]
    }).map(({ id, spend, clicks }) => [id, spend, clicks]),
    [
      ["cmp_1", 12.5, 0],
      ["cmp_2", 2.5, 1]
    ]
  );

  const env = {
    WAITLIST_DB: createTestD1(),
    GOOGLE_TOKEN_KEY: randomBytes(32).toString("base64url"),
    OPENAI_ADS_ENABLED: "true"
  };
  const sent = [];
  const fetcher = async (url, init = {}) => {
    const parsed = new URL(url);
    assert.equal(parsed.hostname, "api.ads.openai.com");
    sent.push({
      path: parsed.pathname,
      method: init.method,
      params: parsed.searchParams,
      auth: init.headers.authorization
    });
    if (init.headers.authorization !== "Bearer sk-ads-good-key-1234567890") return Response.json({}, { status: 401 });
    if (parsed.pathname === "/v1/ad_account")
      return Response.json({ id: "acct_9", name: "Acme", currency: "usd", timezone: "America/Chicago" });
    if (parsed.pathname === "/v1/campaigns")
      return Response.json({
        data: [
          { id: "cmp_1", name: "Boilers", status: "active" },
          { id: "cmp_2", name: "Brand", status: "active" },
          { id: "cmp_3", name: "Idle", status: "active" }
        ],
        has_more: false
      });
    if (parsed.pathname === "/v1/ad_account/insights")
      return Response.json({
        data: [
          { campaign_id: "cmp_1", impressions: 900, clicks: 0, spend: 40 },
          { campaign_id: "cmp_2", impressions: 4000, clicks: 80, spend: 60 }
        ]
      });
    if (parsed.pathname === "/v1/campaigns/cmp_1/pause" && init.method === "POST")
      return Response.json({ id: "cmp_1" });
    return Response.json({}, { status: 404 });
  };

  const owner = "owner@acme.example";
  await assert.rejects(fetchOpenaiAdAccount(openaiAdsClient("sk-ads-wrong-key-1234567890", fetcher)), /answered 401/);
  const account = await fetchOpenaiAdAccount(openaiAdsClient("sk-ads-good-key-1234567890", fetcher));
  assert.deepEqual([account.id, account.currency, account.timezone], ["acct_9", "USD", "America/Chicago"]);
  await saveOpenaiAdsConnection(env, owner, "sk-ads-good-key-1234567890", account);
  const stored = await env.WAITLIST_DB.prepare("SELECT api_key_enc, key_hint FROM openai_ads_connections").first();
  assert.ok(!stored.api_key_enc.includes("good-key"), "the key is stored sealed");
  assert.equal(stored.key_hint, "…7890");

  const audit = await openaiAdsAccountForAudit(
    env,
    { owner_email: owner, access_mode: "founder-override" },
    { fetcher, now: Date.parse("2026-12-06T12:00:00Z") }
  );
  assert.equal(audit.status, "ready", JSON.stringify(audit));
  const insights = sent.find((call) => call.path === "/v1/ad_account/insights");
  assert.deepEqual(JSON.parse(insights.params.get("time_ranges[]")), {
    type: "date_range",
    since: "2026-11-06",
    until: "2026-12-06",
    timezone: "America/Chicago"
  });
  assert.deepEqual(insights.params.getAll("fields[]"), ["impressions", "clicks", "spend"]);
  assert.equal(insights.params.get("aggregation_level"), "campaign");
  assert.deepEqual(
    audit.problems.map((item) => item.key),
    ["openaiNoClicks", "openaiNoDelivery"]
  );
  assert.deepEqual(
    audit.changes.map((change) => change.id),
    ["pause_campaign:cmp_1"]
  );
  assert.equal(audit.totals.spend, 100);

  const args = {
    ownerEmail: owner,
    accessMode: "founder-override",
    reportId: "r1",
    report: { url: "https://acme.example/", paidAds: { openaiAccount: audit } },
    changeIds: ["pause_campaign:cmp_1"],
    platform: "openai"
  };
  const applied = await applyAdsChanges(env, args, { fetcher });
  assert.deepEqual([applied.applied, applied.failed], [1, 0]);
  assert.ok(sent.some((call) => call.path === "/v1/campaigns/cmp_1/pause" && call.method === "POST"));
  const again = await applyAdsChanges(env, args, { fetcher });
  assert.equal(again.skippedAlreadyApplied, 1, "an applied pause is never sent twice");
  const row = await env.WAITLIST_DB.prepare("SELECT customer_id FROM ads_changes").first();
  assert.equal(row.customer_id, "oa:acct_9");
});
