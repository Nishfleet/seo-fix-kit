import assert from "node:assert/strict";
import test from "node:test";
import {
  googleListingFindings,
  localSeoFromListing,
  merchantIssueSummary,
  pickListing,
  reviewSummary
} from "../shared/google-listing-rules.js";
import { authorizationUrl, grantedScopes, GOOGLE_SCOPES } from "../worker/lib/google.js";

const shop = {
  name: "locations/1",
  title: "Bean There",
  websiteUri: "https://www.beanthere.example/",
  phoneNumbers: { primaryPhone: "+1 555 0100" },
  storefrontAddress: {
    addressLines: ["1 Main St"],
    locality: "Springfield",
    administrativeArea: "IL",
    postalCode: "62701"
  },
  categories: { primaryCategory: { displayName: "Coffee shop" } },
  metadata: { mapsUri: "https://maps.google.com/?cid=1" }
};

test("a Business Profile for the audited site fills local checks and flags gaps", () => {
  const { listing } = pickListing([shop, { title: "Other", websiteUri: "https://other.example" }], "beanthere.example");
  assert.equal(listing, shop);
  const local = localSeoFromListing(listing, { enabled: false });
  assert.equal(local.address, "1 Main St, Springfield, IL, 62701");
  assert.equal(local.phone, "+1 555 0100");
  assert.equal(local.googleBusinessProfileUrl, "https://maps.google.com/?cid=1");
  assert.deepEqual(localSeoFromListing(listing, { enabled: true, phone: "1" }), { enabled: true, phone: "1" });
  const titles = googleListingFindings({
    googleListings: { business: { checked: true, locations: [shop] } },
    hostname: "beanthere.example"
  }).map((finding) => finding.title);
  assert.deepEqual(titles, [
    "Your Google Business Profile has no opening hours",
    "Your Google Business Profile has no description",
    "Your Google Business Profile uses only one category"
  ]);
});

test("a single listing that links elsewhere is flagged, an agency's many listings are not", () => {
  const away = { ...shop, websiteUri: "https://linktr.ee/beanthere" };
  const one = googleListingFindings({
    googleListings: { business: { checked: true, locations: [away] } },
    hostname: "beanthere.example"
  });
  assert.equal(one[0].title, "Your Google Business Profile links to a different website");
  const many = googleListingFindings({
    googleListings: { business: { checked: true, locations: [away, { ...away, title: "B" }] } },
    hostname: "beanthere.example"
  });
  assert.deepEqual(many, []);
});

test("Merchant Center issues count products on this site only, once each", () => {
  const product = (name, link, ...issues) => ({
    name,
    productAttributes: { link },
    productStatus: { itemLevelIssues: issues }
  });
  const gtin = { code: "invalid_gtin", severity: "DISAPPROVED", description: "Invalid GTIN" };
  const image = { code: "image_too_small", severity: "DEMOTED", description: "Image too small" };
  const products = [
    product("a", "https://beanthere.example/p/a", gtin, {
      ...gtin,
      code: "price_mismatch",
      description: "Price mismatch"
    }),
    product("b", "https://beanthere.example/p/b", image),
    product("c", "https://beanthere.example/p/c", { severity: "NOT_IMPACTED", code: "info" }),
    product("d", "https://elsewhere.example/p/d", gtin)
  ];
  const summary = merchantIssueSummary(products, "www.beanthere.example");
  assert.equal(summary.products, 3);
  assert.equal(summary.disapproved, 1);
  assert.equal(summary.demoted, 1);
  const findings = googleListingFindings({
    googleListings: { merchant: { checked: true, products } },
    hostname: "beanthere.example"
  });
  assert.deepEqual(
    findings.map((finding) => [finding.severity, finding.title]),
    [
      ["critical", "Google Shopping rejected 1 of your products"],
      ["warning", "Google Shopping limits 1 of your products"]
    ]
  );
});

test("Business Profile and Merchant Center scopes are asked for only when the owner adds them", () => {
  const env = { GOOGLE_OAUTH_CLIENT_ID: "id" };
  const scope = (extras) =>
    new URL(
      authorizationUrl(env, { redirectUri: "https://x/cb", state: "s", challenge: "c", extras })
    ).searchParams.get("scope");
  assert.ok(!scope([]).includes(GOOGLE_SCOPES.business));
  assert.ok(scope(["business", "evil"]).includes(GOOGLE_SCOPES.business));
  assert.ok(!scope(["business", "evil"]).includes("evil"));
  assert.deepEqual(grantedScopes(`${GOOGLE_SCOPES.searchConsole} ${GOOGLE_SCOPES.merchant}`), {
    searchConsole: true,
    analytics: false,
    business: false,
    merchant: true,
    ads: false,
    indexing: false
  });
  assert.ok(scope(["indexing"]).includes(GOOGLE_SCOPES.indexing));
  assert.ok(!scope([]).includes(GOOGLE_SCOPES.indexing));
});

test("Business Profile reviews flag missing replies and a low rating", () => {
  const now = Date.parse("2026-12-10T00:00:00Z");
  const review = (starRating, createTime, replied) => ({ starRating, createTime, replied });
  const reviews = {
    averageRating: 3.64,
    totalReviewCount: 22,
    reviews: [
      review("FIVE", "2026-12-08T00:00:00Z", true),
      review("TWO", "2026-11-30T00:00:00Z", false),
      review("FOUR", "2026-11-10T00:00:00Z", false)
    ]
  };
  assert.deepEqual(reviewSummary(reviews, now), {
    total: 22,
    average: 3.6,
    read: 3,
    unanswered: 2,
    unansweredLow: 1,
    oldestUnansweredDays: 30
  });
  const listing = {
    ...shop,
    regularHours: { periods: [{}] },
    profile: { description: "Coffee" },
    categories: { ...shop.categories, additionalCategories: [{}] },
    reviews
  };
  const findings = googleListingFindings({
    googleListings: { business: { checked: true, locations: [listing] } },
    hostname: "beanthere.example",
    now
  });
  assert.deepEqual(
    findings.map((finding) => [finding.title, finding.severity]),
    [
      ["2 Google reviews have no reply", "warning"],
      ["Your Google rating is 3.6 from 22 reviews", "warning"]
    ]
  );
  assert.match(findings[0].evidence, /1 of them 3 stars or fewer\. The oldest is 30 days old\./);
  const happy = googleListingFindings({
    googleListings: {
      business: {
        checked: true,
        locations: [{ ...listing, reviews: { averageRating: 4.8, totalReviewCount: 3, reviews: [] } }]
      }
    },
    hostname: "beanthere.example",
    now
  });
  assert.deepEqual(happy, []);
});

test("local depth: map share, run compare, same address, profile edits and Ask Maps readiness", async () => {
  const {
    askMapsReadiness,
    buildLocalDepth,
    compareGridRuns,
    gridSnapshot,
    profileChanges,
    profileSnapshot,
    sameAddressBusinesses,
    shareOfLocalVoice,
    streetKey
  } = await import("../shared/local-depth.js");
  const cell = (row, col, rank, top3) => ({ row, col, rank, top3 });
  const grid = {
    status: "ready",
    checkedAt: "2026-12-05T00:00:00Z",
    business: {
      name: "Bean There",
      listedName: "Bean There",
      phone: "555 0100",
      address: "1 Main Street, Springfield"
    },
    keywords: [
      {
        keyword: "coffee",
        cells: [
          cell(0, 0, 1, ["Bean There", "Cup Co"]),
          cell(0, 1, 5, ["Cup Co", "Brew"]),
          cell(1, 0, 0, ["Cup Co"]),
          cell(1, 1, null, [])
        ],
        summary: { points: 3, top3: 1, found: 2, averageRank: 9 }
      }
    ],
    rivals: []
  };
  const voice = shareOfLocalVoice(grid);
  assert.equal(voice.share, 33);
  assert.deepEqual(voice.keywords[0].topCompetitor, { name: "Cup Co", share: 100 });
  assert.deepEqual(
    voice.keywords[0].cells.map((c) => c.leader),
    ["", "Cup Co", "Cup Co"]
  );
  const before = gridSnapshot({
    ...grid,
    keywords: [
      {
        ...grid.keywords[0],
        cells: grid.keywords[0].cells.map((c) => ({ ...c, rank: c.rank === 1 ? 4 : c.rank })),
        summary: { points: 3, top3: 0, averageRank: 10 }
      }
    ]
  });
  const compare = compareGridRuns(gridSnapshot(grid), before);
  assert.deepEqual([compare.keywords[0].better, compare.keywords[0].worse, compare.keywords[0].shareBefore], [1, 0, 0]);
  assert.equal(compareGridRuns(gridSnapshot(grid), null), null);

  assert.equal(streetKey("1 Main Street, Suite 4, Springfield"), streetKey("1 main st #2"));
  assert.equal(streetKey("Springfield"), "");
  const neighbours = sameAddressBusinesses(
    [
      { title: "Bean There", address: "1 Main St" },
      { title: "Cup Co", address: "1 Main St., Springfield", category: "Cafe", cid: "9" },
      { title: "Cup Co", address: "1 Main St", category: "Cafe", cid: "9" },
      { title: "Far Away", address: "2 Main St" }
    ],
    { ...grid.business, category: "Cafe" }
  );
  assert.deepEqual(neighbours, [{ name: "Cup Co", category: "Cafe", sameCategory: true }]);

  const old = profileSnapshot({ business: grid.business });
  const moved = profileSnapshot({ business: { ...grid.business, phone: "+1 (555) 0199", listedName: "Bean There" } });
  assert.deepEqual(
    profileChanges(moved, old).map((c) => c.field),
    ["phone"]
  );
  assert.deepEqual(profileChanges(profileSnapshot({ business: { ...grid.business, phone: "5550100" } }), old), []);

  const now = Date.parse("2026-12-05T00:00:00Z");
  const ready = askMapsReadiness(
    {
      profile: { description: "x".repeat(300) },
      categories: { additionalCategories: [{}] },
      serviceItems: [{}, {}, {}],
      regularHours: { periods: [{}] },
      attributeCount: 6,
      media: { count: 12, latest: "2026-11-20T00:00:00Z" },
      posts: { latest: "2026-12-01T00:00:00Z" },
      reviews: { totalReviewCount: 20, reviews: [{ replied: true }] }
    },
    now
  );
  assert.equal(ready.score, 100);
  const bare = askMapsReadiness({ reviews: { totalReviewCount: 0, reviews: [] } }, now);
  assert.equal(bare.score, 0);
  assert.equal(bare.checks.find((c) => c.key === "photos").ok, null);

  const depth = buildLocalDepth({
    grid: { ...grid, sameAddress: neighbours },
    previous: { checkedAt: "2026-11-28T00:00:00Z", profile: old, grid: before },
    aiAnswers: {
      prompts: [
        {
          prompt: "Who are the best coffee in Springfield?",
          engine: "Perplexity",
          named: false,
          rivalsNamed: ["Cup Co"]
        }
      ]
    },
    host: "beanthere.example",
    now
  });
  assert.deepEqual(
    depth.findings.map((f) => f.title),
    ["1 other business is listed at your address", "AI answers don't name you for local searches"]
  );
  assert.equal(buildLocalDepth({}), null);
});

test("review gating and review rewards on the site are flagged, plain review requests are not", async () => {
  const { reviewGatingFindings, localAiPrompts, namedInAnswer } = await import("../shared/local-depth.js");
  const page = (url, bodyText) => ({ url, rendered: { bodyText } });
  const titles = reviewGatingFindings([
    page(
      "https://a.example/thanks",
      "If you had a great experience, please leave us a review on Google! If you're not happy, contact us first so we can fix it."
    ),
    page("https://a.example/deal", "Leave us a review and get 10% off your next visit."),
    page("https://a.example/ask", "Please give us a 5-star review."),
    page("https://a.example/ok", "We'd love your honest review on Google.")
  ]).map((finding) => finding.title);
  assert.deepEqual(titles, [
    "Your site only asks happy customers for reviews",
    "Your site offers a reward for reviews",
    "Your site asks for 5-star reviews"
  ]);
  assert.deepEqual(reviewGatingFindings([page("https://a.example/", "Read our customer reviews.")]), []);
  assert.deepEqual(localAiPrompts(["plumber", "plumber springfield", "plumber"], "Springfield", 2), [
    "Who are the best plumber in Springfield?",
    "Who are the best plumber springfield?"
  ]);
  assert.equal(namedInAnswer("Try Bean There Café or Cup Co.", "Bean There Cafe"), true);
  assert.equal(namedInAnswer("Try Bean Therapy.", "Bean There"), false);
});

test("service-area businesses: hidden address, area count, markup and area pages", async () => {
  const { localBusinessSchema, serviceAreaFindings } = await import("../shared/local-depth.js");
  const schema = localBusinessSchema([
    { types: ["plumber"], node: { address: { streetAddress: "1 Main St" }, areaServed: [{ name: "Leeds" }, "York"] } },
    { types: ["webpage"], node: {} }
  ]);
  assert.deepEqual(schema, { streetAddress: true, areaServed: ["Leeds", "York"] });
  assert.equal(localBusinessSchema([{ types: ["article"], node: {} }]), null);
  const places = (list) => ({ places: { placeInfos: list.map((placeName) => ({ placeName })) } });
  const titles = (listing, pages = []) => serviceAreaFindings({ listing, pages }).map((finding) => finding.title);
  assert.deepEqual(
    titles(
      {
        title: "Pipes",
        storefrontAddress: { addressLines: ["1 Main St"] },
        serviceArea: { businessType: "CUSTOMER_LOCATION_ONLY", ...places(["Leeds, UK", "York, UK"]) }
      },
      [{ rendered: { bodyText: "Plumbers in Leeds" } }]
    ),
    [
      "Your service-area listing shows a street address",
      "Your site's markup doesn't list the areas you serve",
      "1 of your 2 service areas aren't mentioned on your site"
    ]
  );
  assert.deepEqual(
    titles({ title: "Pipes", serviceArea: places(Array.from({ length: 21 }, (_, i) => `Town ${i}`)) }, [
      { localSchema: { streetAddress: true, areaServed: ["Town 1"] }, rendered: { bodyText: "" } }
    ]).slice(0, 2),
    [
      "Your profile lists 21 service areas",
      "Your site's LocalBusiness markup shows the address your Google profile hides"
    ]
  );
  assert.deepEqual(titles({ title: "Shop", storefrontAddress: { addressLines: ["1 Main St"] } }), []);
  assert.deepEqual(titles(null), []);
});
