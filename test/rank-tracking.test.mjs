import assert from "node:assert/strict";
import { test } from "node:test";
import fc from "fast-check";
import {
  aiOverviewSummary,
  brandSiteCard,
  parseDataForSeoAiMode,
  parseDataForSeoSerp,
  parseSerperOverview
} from "../shared/ai-overviews.js";
import { directoriesFor, tradesFor } from "../shared/citation-directories.js";
import {
  buildLocalSeoPack,
  citationChecklistRows,
  citationQuery,
  citationResult,
  cityOf,
  localSeoPackTeaser,
  reviewGap
} from "../shared/local-seo-pack.js";
import {
  GRID_SIZES,
  GRID_SPACINGS_KM,
  MAPS_COST_USD,
  affordableKeywords,
  gridPoints,
  gridSetting,
  localRankGridTeaser,
  parsePlaces,
  pickPin,
  rankAt,
  rivalProfiles,
  sameBusiness,
  topRivals
} from "../shared/local-rank-grid.js";
import { parseLocalSeoInput } from "../shared/local-seo-audit.js";
import { reviewLink, reviewPolicyProblems, reviewRequestKit } from "../shared/review-requests.js";
import { keywordDifficulty, parseOrganic, rankSummary, rankTrackingTeaser } from "../shared/rank-tracking.js";
import { MONTHLY_DATA_BUDGET_USD, createAllowance, spendMonth } from "../shared/spend-budget.js";
import { resetLinkGraphCache } from "../worker/lib/link-graph.js";
import { localCitationsForAudit } from "../worker/lib/local-citations.js";
import { localRankGridForAudit } from "../worker/lib/local-rank-grid.js";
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
  assert.deepEqual(rankTrackingTeaser(first), { status: "locked", tracked: 2, top3: 1, top10: 1, aiOverviews: null });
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

function dataForSeoPayload(links, overviewRefs) {
  const items = links.map((url, index) => ({ type: "organic", rank_group: index + 1, url, title: "t" }));
  if (overviewRefs) {
    items.unshift({
      type: "ai_overview",
      items: [{ type: "ai_overview_element", text: "An answer.", references: overviewRefs.map((url) => ({ url })) }]
    });
  }
  return { tasks: [{ status_code: 20000, result: [{ items }] }] };
}

test("DataForSEO answers carry AI Overview citations for the site and its rivals", async () => {
  resetLinkGraphCache();
  const fetcher = async (url, init) => {
    assert.match(String(url), /dataforseo/);
    assert.match(init.headers.authorization, /^Basic /);
    const [task] = JSON.parse(String(init.body));
    assert.equal(task.location_code, 2840);
    if (String(url).endsWith("/serp/google/ai_mode/live/advanced")) {
      assert.equal(task.language_code, "en");
      if (task.keyword === "Site") {
        return Response.json({
          tasks: [
            {
              status_code: 20000,
              result: [{ items: [{ type: "navigational_site", url: "https://www.rival.com/", links: [] }] }]
            }
          ]
        });
      }
      const refs = task.keyword === "crm login" ? ["https://site.com/login"] : ["https://rival.com/x"];
      return Response.json(dataForSeoPayload([], refs));
    }
    assert.equal(task.load_async_ai_overview, true);
    if (task.keyword === "best crm") {
      return Response.json(
        dataForSeoPayload(
          ["https://site.com/a", "https://rival.com/b"],
          ["https://rival.com/b", "https://www.site.com/a"]
        )
      );
    }
    if (task.keyword === "crm pricing") {
      return Response.json(dataForSeoPayload(["https://big.com/p"], ["https://rival.com/p", "https://big.com/p"]));
    }
    return Response.json(dataForSeoPayload(["https://big.com/q"], null));
  };
  const env = { DATAFORSEO_LOGIN: "l", DATAFORSEO_PASSWORD: "p", REPORTS: memoryBucket() };
  const result = await rankTrackingForAudit(
    env,
    { access_mode: "founder-override", target_url: "https://site.com/" },
    {
      keywordRows: [{ keyword: "best crm" }, { keyword: "crm pricing" }, { keyword: "crm login" }],
      searchConsoleRows: [],
      competitorUrls: ["https://rival.com"],
      fetcher
    }
  );
  assert.equal(result.provider, "Google results via DataForSEO");
  const byKeyword = Object.fromEntries(result.keywords.map((row) => [row.keyword, row]));
  assert.equal(byKeyword["best crm"].position, 1);
  assert.deepEqual([byKeyword["best crm"].aiOverview.cited, byKeyword["best crm"].aiOverview.citedRank], [true, 2]);
  assert.deepEqual(byKeyword["crm pricing"].aiOverview.rivalsCited, ["rival.com"]);
  assert.equal(byKeyword["crm login"].aiOverview.shown, false);
  assert.deepEqual(
    { ...result.aiOverviews, rivals: undefined, topSources: undefined },
    { checked: 3, shown: 2, cited: 1, missed: 1, rivals: undefined, topSources: undefined }
  );
  assert.deepEqual(result.aiOverviews.rivals, [{ domain: "rival.com", count: 2 }]);
  assert.equal(result.cost.calls, 7);
  assert.deepEqual(
    [result.brandCard.query, result.brandCard.owner, result.brandCard.domain],
    ["Site", "rival", "rival.com"]
  );
  assert.deepEqual(
    [byKeyword["crm login"].aiMode.cited, byKeyword["best crm"].aiMode.rivalsCited],
    [true, ["rival.com"]]
  );
  assert.deepEqual([result.aiModes.checked, result.aiModes.cited], [3, 1]);
  assert.deepEqual(rankTrackingTeaser(result).aiOverviews, { shown: 2, cited: 1 });
});

async function spendDb(spend) {
  const { createTestD1 } = await import("./support/d1.mjs");
  const db = createTestD1();
  const at = new Date().toISOString();
  await db
    .prepare(
      `INSERT INTO offer_entitlements (id, owner_email, offer_key, status, created_at, updated_at) VALUES
        ('e1', 'pro@x.co', 'proof_monitoring', 'active', ?, ?)`
    )
    .bind(at, at)
    .run();
  for (const [key, usd] of spend) {
    const [owner, period] = key.split("|");
    await db
      .prepare(
        `INSERT INTO vendor_spend (owner_email, month, vendor, calls, usd, updated_at) VALUES (?, ?, 'x', 1, ?, ?)`
      )
      .bind(owner, period, usd, at)
      .run();
  }
  return db;
}

async function spentIn(db, owner, period) {
  const row = await db
    .prepare(`SELECT COALESCE(SUM(usd), 0) AS usd FROM vendor_spend WHERE owner_email = ? AND month = ?`)
    .bind(owner, period)
    .first();
  return Number(row.usd);
}

async function trackFiveKeywords(env) {
  let calls = 0;
  const fetcher = async () => {
    calls += 1;
    return Response.json({ organic: [{ link: "https://site.com/", position: 1 }] });
  };
  const result = await rankTrackingForAudit(
    env,
    { owner_email: "pro@x.co", target_url: "https://site.com/" },
    {
      keywordRows: ["a", "b", "c", "d", "e"].map((keyword) => ({ keyword })),
      searchConsoleRows: [],
      competitorUrls: [],
      fetcher
    }
  );
  return { calls, result };
}

test("a plan's monthly data allowance stops paid calls once it is spent", async () => {
  const pro = MONTHLY_DATA_BUDGET_USD.proof_monitoring;
  const db = await spendDb(new Map([[`pro@x.co|${spendMonth()}`, pro - 0.002]]));
  const env = { SERPER_API_KEY: "key", REPORTS: memoryBucket(), WAITLIST_DB: db };
  const { calls, result } = await trackFiveKeywords(env);
  assert.equal(calls, 2, "only $0.002 of the Pro allowance was left");
  assert.equal(result.cost.calls, 2);
  assert.match(result.warnings.join(" "), /allowance for your plan is used up/);
  assert.ok(Math.abs((await spentIn(db, "pro@x.co", spendMonth())) - pro) < 1e-6);
  assert.ok(Math.abs((await spentIn(db, "*", new Date().toISOString().slice(0, 10))) - 0.002) < 1e-6);
});

test("a busy day across all customers alerts support at 80% and at 100% but stops nobody", async () => {
  const sent = [];
  const env = {
    SERPER_API_KEY: "key",
    DATA_SPEND_DAILY_USD: "0.001",
    DATA_SPEND_ALERT_USD: "0.0025",
    SEOFIXKIT_EMAIL_FROM: "app@seofixkit.com",
    EMAIL: { send: async (message) => sent.push(message) },
    REPORTS: memoryBucket(),
    WAITLIST_DB: await spendDb(new Map())
  };
  const { calls } = await trackFiveKeywords(env);
  assert.equal(calls, 5, "a customer's own allowance is the only stop; DATA_SPEND_DAILY_USD is for system spend");
  assert.deepEqual(
    sent.map((message) => message.subject),
    ["Paid data spend reached 80% of today's expected level", "Paid data spend reached 100% of today's expected level"]
  );
  const again = await trackFiveKeywords({ ...env, REPORTS: memoryBucket() });
  assert.equal(again.calls, 5, "the next run goes ahead too");
  assert.equal(sent.length, 2, "each alert is sent once a day");
});

test("an allowance never spends more than its budget, whatever the order of costs", () => {
  fc.assert(
    fc.property(
      fc.double({ min: 0, max: 50, noNaN: true }),
      fc.double({ min: 0, max: 60, noNaN: true }),
      fc.array(fc.double({ min: 0, max: 1, noNaN: true }), { maxLength: 200 }),
      (budget, spent, costs) => {
        const allowance = createAllowance(budget, spent);
        for (const cost of costs) allowance.take(cost);
        assert.ok(allowance.used <= Math.max(0, budget - spent) + 1e-6);
        assert.ok(allowance.calls <= costs.length);
      }
    )
  );
});

test("AI Mode keeps the site card apart from the answer and names whose card it is", () => {
  const card = {
    type: "navigational_site",
    url: "https://www.site.com/",
    links: [{ title: "Pricing", url: "https://site.com/pricing" }, { title: "" }]
  };
  const answer = { type: "ai_overview", markdown: "Site sells CRM.", references: [{ url: "https://rival.com/r" }] };
  const payload = (items) => ({ tasks: [{ result: [{ items }] }] });
  const cardOnly = parseDataForSeoAiMode(payload([card]));
  assert.equal(cardOnly.shown, false);
  assert.deepEqual(cardOnly.siteCard, {
    shown: true,
    domain: "site.com",
    url: "https://www.site.com/",
    sitelinks: [{ title: "Pricing", url: "https://site.com/pricing" }]
  });
  const both = parseDataForSeoAiMode(payload([card, answer]));
  assert.equal(both.shown, true);
  assert.deepEqual(
    both.references.map((ref) => ref.domain),
    ["rival.com"]
  );
  assert.equal(brandSiteCard("site", both, "site.com", ["rival.com"]).owner, "you");
  assert.equal(brandSiteCard("site", parseDataForSeoAiMode(payload([answer])), "site.com", []).owner, "none");
  assert.equal(parseDataForSeoAiMode(null).siteCard.shown, false);
});

test("AI Overview parsers tolerate missing or odd fields", () => {
  assert.deepEqual(parseDataForSeoSerp(null), { organic: [], aiOverview: { shown: false, text: "", references: [] } });
  assert.equal(parseSerperOverview({ organic: [] }), null);
  const overview = parseSerperOverview({
    aiOverview: { references: [{ link: "https://a.com/x" }, { link: "nope" }, {}] }
  });
  assert.deepEqual(
    overview.references.map((ref) => ref.domain),
    ["a.com"]
  );
  assert.deepEqual(aiOverviewSummary([]), { checked: 0, shown: 0, cited: 0, missed: 0, rivals: [], topSources: [] });
});

test("the Maps rank grid is a square centred on the listing, one spacing apart", () => {
  fc.assert(
    fc.property(
      fc.double({ min: -70, max: 70, noNaN: true }),
      fc.double({ min: -179, max: 179, noNaN: true }),
      (lat, lng) => {
        const points = gridPoints(lat, lng, 5, 1);
        assert.equal(points.length, 25);
        const centre = points[12];
        assert.ok(Math.abs(centre.lat - lat) < 1e-5 && Math.abs(centre.lng - lng) < 1e-5);
        const km = (a, b) => {
          const dy = (a.lat - b.lat) * 111.32;
          const dx = (a.lng - b.lng) * 111.32 * Math.cos((lat * Math.PI) / 180);
          return Math.hypot(dx, dy);
        };
        assert.ok(Math.abs(km(points[0], points[1]) - 1) < 0.01);
        assert.ok(Math.abs(km(points[0], points[5]) - 1) < 0.01);
      }
    )
  );
  assert.ok(sameBusiness({ title: "Joe's Café & Bar" }, { name: "Joes Cafe and Bar" }));
  assert.ok(!sameBusiness({ title: "Joe's Pizza" }, { name: "Joe's Café" }));
});

test("a chosen grid size and spacing is always a square centred on the listing, and never runs past the allowance", () => {
  fc.assert(
    fc.property(
      fc.constantFrom(...GRID_SIZES),
      fc.constantFrom(...GRID_SPACINGS_KM),
      fc.double({ min: -60, max: 60, noNaN: true }),
      (size, spacingKm, lat) => {
        const points = gridPoints(lat, 10, size, spacingKm);
        assert.equal(points.length, size * size);
        const centre = points[(size * size - 1) / 2];
        assert.ok(Math.abs(centre.lat - lat) < 1e-5 && Math.abs(centre.lng - 10) < 1e-5);
        assert.equal(centre.row, (size - 1) / 2);
        assert.ok(Math.abs((points[0].lat - points[size].lat) * 111.32 - spacingKm) < 0.01);
      }
    )
  );
  fc.assert(
    fc.property(fc.anything(), fc.anything(), (size, spacing) => {
      const setting = gridSetting(size, spacing);
      assert.ok(GRID_SIZES.includes(setting.size) && GRID_SPACINGS_KM.includes(setting.spacingKm));
    })
  );
  fc.assert(
    fc.property(
      fc.integer({ min: 1, max: 5 }),
      fc.constantFrom(...GRID_SIZES),
      fc.double({ min: 0, max: 50, noNaN: true }),
      (cap, size, left) => {
        const count = affordableKeywords(cap, size, left, MAPS_COST_USD);
        assert.ok(count <= cap);
        if (count > 1) assert.ok(count * size * size * MAPS_COST_USD + MAPS_COST_USD <= left + 1e-9);
      }
    )
  );
  assert.deepEqual(gridSetting("13", "0.25"), { size: 13, spacingKm: 0.25 });
  assert.deepEqual(gridSetting(4, 7), { size: 5, spacingKm: 1 });
  const parsed = parseLocalSeoInput({ localSeo: { businessName: "Bright", gridSize: 9, gridSpacingKm: 2 } });
  assert.equal(parsed.input.gridSize, 9);
  assert.equal(parsed.input.gridSpacingKm, 2);
});

test("review requests link to Google's review form, never gate or reward, and come with ready copy", () => {
  assert.equal(
    reviewLink({ placeId: "ChIJN1t_tDeuEmsRUsoyG83frY4" }),
    "https://search.google.com/local/writereview?placeid=ChIJN1t_tDeuEmsRUsoyG83frY4"
  );
  assert.equal(reviewLink({ newReviewUri: "https://g.page/r/abc/review" }), "https://g.page/r/abc/review");
  assert.equal(reviewLink({ newReviewUri: "https://evil.example/review", placeId: "bad id" }), "");
  assert.equal(reviewLink({ newReviewUri: "javascript:alert(1)" }), "");
  assert.deepEqual(
    reviewPolicyProblems(
      "If you were happy with us, please review us on Google. Leave a 5-star review and get 10% off for your review."
    ).map((p) => p.id),
    ["gating", "incentive", "stars"]
  );
  for (const text of [
    "Please mention Jake by name in your review!",
    "It would help if your review mentions our emergency plumbing service in Austin.",
    "Mention Maria in your review",
    "In your review, please include the city name.",
    "Please use keywords like roof repair in your review."
  ])
    assert.deepEqual(
      reviewPolicyProblems(text).map((p) => p.id),
      ["direction"],
      text
    );
  for (const text of [
    "Please leave us an honest review on Google.",
    "Reviews mention our fast service.",
    "Leave a review on Google. Our team reads every one."
  ])
    assert.deepEqual(reviewPolicyProblems(text), [], text);
  const kit = reviewRequestKit({
    grid: { business: { placeId: "ChIJN1t_tDeuEmsRUsoyG83frY4", listedName: "Bright Dental" } }
  });
  assert.equal(kit.source, "maps");
  assert.ok(kit.templates.emailBody.includes(kit.link) && kit.templates.sms.includes(kit.link));
  for (const text of Object.values(kit.templates)) assert.deepEqual(reviewPolicyProblems(text), []);
  const listed = reviewRequestKit({
    listing: {
      title: "Bright",
      metadata: { newReviewUri: "https://g.page/r/x/review", placeId: "ChIJN1t_tDeuEmsRUsoyG83frY4" }
    }
  });
  assert.equal(listed.source, "business-profile");
  assert.equal(listed.link, "https://g.page/r/x/review");
  assert.equal(reviewRequestKit({}), null);
});

test("a 3 by 3 grid two kilometres apart searches nine points per keyword, zoomed out to match", async () => {
  const seen = [];
  const fetcher = async (url, init) => {
    const body = JSON.parse(String(init.body));
    seen.push(body);
    if (String(url).endsWith("/places")) {
      return Response.json({
        places: [{ title: "Bright Dental", latitude: 51.5, longitude: -0.12, cid: "42", placeId: "ChIJabcdefghijk" }]
      });
    }
    return Response.json({ places: [{ title: "Bright Dental", cid: "42", position: 1 }] });
  };
  const grid = await localRankGridForAudit(
    { SERPER_API_KEY: "key", REPORTS: memoryBucket() },
    { access_mode: "founder-override", target_url: "https://brightdental.co.uk/" },
    {
      localSeo: {
        enabled: true,
        businessName: "Bright Dental",
        localKeywords: ["dentist"],
        gridSize: 3,
        gridSpacingKm: 2
      },
      fetcher
    }
  );
  assert.equal(grid.size, 3);
  assert.equal(grid.spacingKm, 2);
  assert.equal(grid.business.placeId, "ChIJabcdefghijk");
  assert.equal(grid.keywords[0].cells.length, 9);
  assert.equal(seen.length, 1 + 9);
  assert.ok(seen.slice(1).every((body) => body.ll.endsWith(",13z")));
});

test("the Maps rank grid finds the listing, ranks it at every point and names who beats it", async () => {
  const seen = [];
  const fetcher = async (url, init) => {
    const body = JSON.parse(String(init.body));
    seen.push([String(url), body]);
    assert.equal(init.headers["x-api-key"], "key");
    if (String(url).endsWith("/places")) {
      return Response.json({ places: [{ title: "Bright Dental", latitude: 51.5, longitude: -0.12, cid: "42" }] });
    }
    const [lat] = body.ll.slice(1).split(",").map(Number);
    const north = lat > 51.5;
    const places = north
      ? [
          { title: "Rival Dentist", cid: "7" },
          { title: "Other" },
          { title: "Third" },
          { title: "Bright Dental", cid: "42" }
        ]
      : [
          { title: "Bright Dental", cid: "42" },
          { title: "Rival Dentist", cid: "7" }
        ];
    return Response.json({ places: places.map((place, index) => ({ ...place, position: index + 1 })) });
  };
  const env = { SERPER_API_KEY: "key", REPORTS: memoryBucket() };
  const grid = await localRankGridForAudit(
    env,
    { access_mode: "founder-override", target_url: "https://brightdental.co.uk/" },
    {
      localSeo: { enabled: true, businessName: "Bright Dental", address: "1 High St", localKeywords: ["dentist"] },
      keywordRows: [{ keyword: "emergency dentist", impressions: 9 }],
      fetcher
    }
  );
  assert.equal(grid.status, "ready");
  assert.equal(grid.market, "GB");
  assert.deepEqual(
    grid.keywords.map((row) => row.keyword),
    ["dentist", "emergency dentist"]
  );
  const [row] = grid.keywords;
  assert.deepEqual(row.summary, { points: 25, found: 25, top3: 15, averageRank: 2.2 });
  assert.equal(row.rivals[0].name, "Rival Dentist");
  assert.equal(seen.length, 1 + 50);
  assert.equal(grid.cost.calls, 51);
  assert.deepEqual(localRankGridTeaser(grid), { status: "locked", keywords: 2, points: 50, top3: 30 });

  const again = await localRankGridForAudit(
    env,
    { access_mode: "founder-override", target_url: "https://brightdental.co.uk/" },
    { localSeo: { enabled: true, businessName: "Bright Dental", localKeywords: ["dentist"] }, fetcher }
  );
  assert.equal(again.cost.calls, 1, "grid points come from the cache; only the new lookup query is paid");
});

test("the Maps rank grid makes no calls without a key, a business name or a paid plan", async () => {
  const fetcher = async () => assert.fail("no call expected");
  const localSeo = { enabled: true, businessName: "Shop", localKeywords: ["shop"] };
  assert.equal(await localRankGridForAudit({}, { target_url: "https://s.com/" }, { localSeo, fetcher }), null);
  const env = { SERPER_API_KEY: "key", REPORTS: memoryBucket() };
  assert.equal(
    await localRankGridForAudit(
      env,
      { access_mode: "founder-override", target_url: "https://s.com/" },
      {
        localSeo: { enabled: true, localKeywords: ["shop"] },
        fetcher
      }
    ),
    null
  );
  const free = {
    ...env,
    WAITLIST_DB: { prepare: () => ({ bind: () => ({ all: async () => ({ results: [] }), first: async () => null }) }) }
  };
  assert.equal(
    await localRankGridForAudit(
      free,
      { owner_email: "free@x.co", target_url: "https://s.com/" },
      { localSeo, fetcher }
    ),
    null
  );
});

test("directory listings are found by name on the right site, and a different phone is flagged", () => {
  const localSeo = { businessName: "Bright Dental", phone: "(512) 555-0199", address: "1 High St, Austin, TX 78701" };
  assert.equal(cityOf(localSeo.address), "Austin");
  assert.equal(citationQuery(localSeo, "yelp.com"), '"Bright Dental" Austin site:yelp.com');
  const listed = citationResult(
    [
      { url: "https://www.yelp.com/biz/other", title: "Other Dental", snippet: "" },
      {
        url: "https://www.yelp.com/biz/bright-dental-austin",
        title: "Bright Dental - Austin",
        snippet: "Call 512-555-0199"
      }
    ],
    "yelp.com",
    localSeo
  );
  assert.deepEqual(listed, { status: "listed", url: "https://www.yelp.com/biz/bright-dental-austin", nap: "match" });
  const differs = citationResult(
    [{ url: "https://www.bbb.org/x", title: "Bright Dental | BBB", snippet: "Phone (512) 555-7777" }],
    "bbb.org",
    localSeo
  );
  assert.equal(differs.nap, "phone-differs");
  assert.equal(
    citationResult([{ url: "https://evil.com/yelp.com", title: "Bright Dental" }], "yelp.com", localSeo).status,
    "missing"
  );
  assert.ok(directoriesFor("US", tradesFor("Kitchen Remodel Pros")).some((row) => row.id === "houzz"));
  assert.ok(!directoriesFor("US", []).some((row) => row.id === "houzz"));
  assert.ok(directoriesFor("GB", []).some((row) => row.id === "yell"));
});

test("the review target always beats every local leader and never asks for fewer reviews than you have", () => {
  const count = fc.option(fc.integer({ min: 0, max: 5000 }), { nil: null });
  fc.assert(
    fc.property(count, fc.array(count, { minLength: 1, maxLength: 6 }), (yours, leaders) => {
      const gap = reviewGap(
        { ratingCount: yours, rating: 4.5 },
        leaders.map((ratingCount, index) => ({ name: `R${index}`, ratingCount, points: 1 }))
      );
      const known = leaders.slice(0, 3).filter((value) => value !== null);
      if (!known.length) return assert.equal(gap, null);
      assert.ok(gap.target > Math.max(...known) || gap.target >= (yours ?? 0));
      assert.ok(gap.target >= (yours ?? 0));
      assert.equal(gap.behind, (yours ?? 0) <= Math.max(...known));
    })
  );
});

test("the local SEO pack turns grid and directory data into listing fixes and a prefilled checklist", async () => {
  const fetcher = async (url, init) => {
    const body = JSON.parse(String(init.body));
    if (String(url).endsWith("/search")) {
      const domain = body.q.match(/site:(\S+)/)[1];
      return Response.json({
        organic:
          domain === "facebook.com"
            ? [{ link: "https://www.facebook.com/brightdental", title: "Bright Dental", snippet: "512-555-0199" }]
            : []
      });
    }
    return Response.json({ places: [] });
  };
  const env = { SERPER_API_KEY: "key", REPORTS: memoryBucket() };
  const localSeo = {
    enabled: true,
    businessName: "Bright Dental",
    phone: "512-555-0199",
    address: "1 High St, Austin, TX"
  };
  const citations = await localCitationsForAudit(
    env,
    { access_mode: "founder-override", target_url: "https://brightdental.com/" },
    { localSeo, fetcher }
  );
  assert.equal(citations.status, "ready");
  assert.equal(citations.directories.find((row) => row.id === "facebook").status, "listed");
  assert.equal(
    citations.directories.find((row) => row.id === "bing").status,
    "unchecked",
    "Bing Places cannot be searched"
  );
  assert.ok(citations.cost.calls > 10);

  const grid = {
    status: "ready",
    business: {
      name: "Bright Dental",
      listedName: "Bright Dental Austin Best Dentist",
      rating: 4.8,
      ratingCount: 12,
      category: "Dentist",
      website: "https://other-site.com/"
    },
    rivals: [
      { name: "Smile Co", rating: 4.9, ratingCount: 140, category: "Cosmetic dentist", points: 20 },
      { name: "Tooth Hub", rating: 4.7, ratingCount: 60, category: "Cosmetic dentist", points: 12 }
    ]
  };
  const pack = buildLocalSeoPack({ grid, citations, localSeo, host: "brightdental.com" });
  const titles = pack.findings.map((finding) => finding.title);
  assert.ok(titles.some((title) => /missing from \d+ key directories/.test(title)));
  assert.ok(titles.some((title) => /more Google reviews than you \(12 vs 140\)/.test(title)));
  assert.ok(titles.some((title) => /different name/.test(title)));
  assert.ok(titles.some((title) => /Cosmetic dentist/.test(title)));
  assert.ok(titles.some((title) => /links to a different website/.test(title)));
  assert.equal(pack.reviews.target, 141);
  const rows = citationChecklistRows(pack, { website: "https://brightdental.com/" });
  assert.equal(rows[1][2], "Missing");
  assert.ok(rows.every((row, index) => index === 0 || row[5] === "Bright Dental"));
  assert.deepEqual(localSeoPackTeaser(pack), {
    status: "locked",
    missing: pack.citations.missing.length,
    reviewTarget: 141
  });
  assert.equal(buildLocalSeoPack({}), null);
});

test("the rival citation gap finds sites that list two Maps rivals and not you", async () => {
  const { citationGap, rivalCitationQuery } = await import("../shared/citation-gap.js");
  const { competitorCitationsForAudit } = await import("../worker/lib/local-citations.js");
  assert.equal(rivalCitationQuery({ name: "Smile Co", phone: "512-555-0101" }), '"Smile Co" "512-555-0101"');
  assert.equal(rivalCitationQuery({ name: "Smile Co", address: "2 Low St, Austin, TX 78701" }), '"Smile Co" Austin');
  assert.equal(rivalCitationQuery({ name: "Smile Co" }), "");
  const answers = {
    '"Smile Co" "512-555-0101"': [
      { link: "https://www.austindentists.org/smile-co", title: "Smile Co - Austin Dentists", snippet: "" },
      { link: "https://www.facebook.com/smileco", title: "Smile Co", snippet: "" },
      { link: "https://smileco.com/", title: "Smile Co", snippet: "" },
      { link: "https://txhealth.example/list", title: "Dentists", snippet: "Call 512-555-0101" },
      { link: "https://bright-listed.example/smile", title: "Smile Co", snippet: "" },
      { link: "javascript:alert(1)", title: "Smile Co", snippet: "" }
    ],
    '"Tooth Hub" "512-555-0102"': [
      { link: "https://austindentists.org/tooth-hub", title: "Tooth Hub", snippet: "" },
      { link: "https://unrelated.example/", title: "Something else", snippet: "" }
    ],
    '"Bright Dental" "512-555-0199"': [
      { link: "https://bright-listed.example/bright", title: "Bright Dental", snippet: "" }
    ]
  };
  const fetcher = async (url, init) => Response.json({ organic: answers[JSON.parse(String(init.body)).q] || [] });
  const localSeo = {
    enabled: true,
    businessName: "Bright Dental",
    phone: "512-555-0199",
    address: "1 High St, Austin, TX"
  };
  const localRankGrid = {
    status: "ready",
    business: { name: "Bright Dental", website: "https://brightdental.com/" },
    rivals: [
      { name: "Smile Co", phone: "512-555-0101", website: "https://smileco.com/" },
      { name: "Tooth Hub", phone: "512-555-0102" },
      { name: "No Phone" }
    ]
  };
  const localCitations = { status: "ready", country: "US", directories: [] };
  const env = { SERPER_API_KEY: "key", REPORTS: memoryBucket() };
  const gap = await competitorCitationsForAudit(
    env,
    { access_mode: "founder-override", target_url: "https://brightdental.com/" },
    { localSeo, localRankGrid, localCitations, fetcher }
  );
  assert.equal(gap.status, "ready");
  assert.equal(gap.cost.calls, 3);
  assert.deepEqual(
    gap.sources.map((row) => [row.domain, row.count]),
    [
      ["austindentists.org", 2],
      ["txhealth.example", 1]
    ]
  );
  const grid = { ...localRankGrid, business: { ...localRankGrid.business, rating: 4, ratingCount: 3 } };
  const pack = buildLocalSeoPack({ grid, citations: { ...localCitations, gap }, localSeo, host: "brightdental.com" });
  assert.ok(pack.findings.some((finding) => /1 site lists the businesses beating you on Maps/.test(finding.title)));
  const rows = citationChecklistRows(pack, { website: "https://brightdental.com/" });
  assert.match(rows.at(-1)[2], /Rivals listed, you're not \(Smile Co\)/);
  assert.equal(citationGap({}).length, 0);
  assert.equal(
    await competitorCitationsForAudit(env, {}, { localSeo, localRankGrid, localCitations: null, fetcher }),
    null
  );
});

test("the Maps grid counts only the customer's own listing when Google gives place ids", () => {
  const places = parsePlaces({
    places: [
      {
        position: 1,
        title: "Smile Dental York",
        cid: "222",
        address: "3 Coney Street, York",
        phoneNumber: "01904 496123"
      },
      { position: 2, title: "Smile Dental Care", cid: "333", address: "9 High Street, Leeds" },
      { position: 3, title: "Smile Dental", cid: "111", address: "12 Park Row, Leeds", phoneNumber: "0113 496 0000" }
    ]
  });
  const business = { name: "Smile Dental", cid: "111" };
  assert.equal(rankAt(places, business), 3);
  const cells = [{ rank: 3, top3: places.map((place) => place.title) }];
  assert.deepEqual(
    topRivals(cells, business).map((row) => row.name),
    ["Smile Dental Care", "Smile Dental York"]
  );
  assert.deepEqual(
    rivalProfiles([places], business).map((row) => row.name),
    ["Smile Dental York", "Smile Dental Care"]
  );
  assert.ok(sameBusiness({ title: "Smile Dental York" }, { name: "Smile Dental", cid: "111" }));
  assert.equal(pickPin(places, { name: "Smile Dental", phone: "+44 113 496 0000" }).cid, "111");
  assert.equal(pickPin(places, { name: "Smile Dental", address: "12 Park Row, Leeds LS1 5HD" }).cid, "111");
  assert.equal(pickPin(places, { name: "Smile Dental" }).cid, "222");
  assert.equal(pickPin([], { name: "Smile Dental" }), null);
});
