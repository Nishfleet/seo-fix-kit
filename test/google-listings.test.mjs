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
    indexing: false,
    youtube: false,
    youtubeAnalytics: false,
    sitemaps: false,
    docs: false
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
    specialHours: { specialHourPeriods: [{ startDate: { year: 2026, month: 12, day: 25 }, closed: true }] },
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
    page("https://a.example/name", "When you leave a review, please mention Sarah by name."),
    page("https://a.example/ok", "We'd love your honest review on Google. Reviews mention our fast service.")
  ]).map((finding) => finding.title);
  assert.deepEqual(titles, [
    "Your site only asks happy customers for reviews",
    "Your site offers a reward for reviews",
    "Your site asks for 5-star reviews",
    "Your site tells customers what to write in reviews"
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
  assert.deepEqual(schema, {
    streetAddress: true,
    areaServed: ["Leeds", "York"],
    addresses: [{ streetAddress: "1 Main St", postalCode: "" }],
    nodes: [{ name: "", addresses: [{ streetAddress: "1 Main St", postalCode: "" }] }]
  });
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

test("service pages: missing services and service/area pairs are flagged from the profile, full coverage is quiet", async () => {
  const { buildLocalDepth, servicePageGap } = await import("../shared/local-depth.js");
  const listing = {
    title: "Pipes",
    categories: {
      primaryCategory: { displayName: "Service A" },
      additionalCategories: [{ displayName: "Service B" }]
    },
    serviceArea: { places: { placeInfos: [{ placeName: "X" }, { placeName: "Y" }] } }
  };
  const onlyAX = [
    { url: "https://site.example/a-in-x", rendered: { title: "Service A in X", h1s: ["Service A in X"] } }
  ];
  const gap = servicePageGap({
    listing,
    pages: onlyAX,
    questions: ["How much does Service B cost in Y?"]
  });
  assert.deepEqual(gap.services, ["Service A", "Service B"]);
  assert.deepEqual(gap.areas, ["X", "Y"]);
  assert.deepEqual(gap.missingServices, ["Service B"]);
  assert.deepEqual(gap.missingServiceAreas, [
    { service: "Service A", area: "Y" },
    { service: "Service B", area: "X" },
    { service: "Service B", area: "Y" }
  ]);
  assert.equal(gap.findings.length, 2);
  const serviceFinding = gap.findings.find((finding) => finding.services);
  assert.deepEqual(serviceFinding.services, ["Service B"]);
  assert.match(serviceFinding.title, /Service B/);
  const pairFinding = gap.findings.find((finding) => finding.pairs);
  assert.deepEqual(
    pairFinding.pairs.map((pair) => `${pair.service} in ${pair.area}`),
    ["Service A in Y", "Service B in X", "Service B in Y"]
  );
  assert.match(pairFinding.fix, /one page per service per main area/i);
  assert.match(pairFinding.fix, /title, H1 and first line/i);
  assert.match(pairFinding.fix, /How much does Service B cost in Y\?/);
  assert.match(pairFinding.fix, /jobs done there, travel times or a review from a customer there/i);
  assert.match(pairFinding.fix, /one clear next step/i);
  assert.match(pairFinding.fix, /doorway-page/i);
  assert.match(pairFinding.source, /spam-policies/);

  const depth = buildLocalDepth({ listing, pages: onlyAX });
  assert.equal(depth.status, "ready");
  assert.deepEqual(depth.servicePages.missingServices, ["Service B"]);
  assert.deepEqual(
    depth.findings.filter((finding) => finding.services || finding.pairs).map((finding) => finding.title),
    [
      "Missing service pages: Service B",
      "Missing service and area pages: Service A in Y, Service B in X, Service B in Y"
    ]
  );

  const everyPage = ["A", "B"].flatMap((service) =>
    ["X", "Y"].map((area) => ({
      url: `https://site.example/${service.toLowerCase()}-${area.toLowerCase()}`,
      rendered: { title: `Service ${service} in ${area}`, h1s: [] }
    }))
  );
  const complete = servicePageGap({ listing, pages: everyPage });
  assert.deepEqual(complete.missingServices, []);
  assert.deepEqual(complete.missingServiceAreas, []);
  assert.deepEqual(complete.findings, []);

  const fallback = servicePageGap({
    localSeo: { address: "1 Main St, Leeds", localKeywords: ["Plumber", "Boiler repair"] },
    pages: [
      {
        url: "https://site.example/leeds-plumber",
        rendered: { title: "Leeds plumber", h1s: ["Plumber in Leeds"] }
      }
    ]
  });
  assert.deepEqual(fallback.services, ["Plumber", "Boiler repair"]);
  assert.deepEqual(fallback.areas, ["Leeds"]);
  assert.deepEqual(fallback.missingServices, ["Boiler repair"]);
  assert.deepEqual(fallback.missingServiceAreas, [{ service: "Boiler repair", area: "Leeds" }]);

  const multi = servicePageGap({
    locations: [
      {
        websiteUri: "https://site.example/",
        storefrontAddress: { locality: "X" },
        categories: { primaryCategory: { displayName: "Service A" } }
      },
      {
        websiteUri: "https://site.example/y",
        storefrontAddress: { locality: "Y" },
        categories: { primaryCategory: { displayName: "Service A" } }
      }
    ],
    pages: onlyAX
  });
  assert.deepEqual(multi.areas, ["X", "Y"]);
  assert.deepEqual(multi.missingServiceAreas, [{ service: "Service A", area: "Y" }]);
});

test("multi-location: every listing is checked against its page, and hidden store locators are flagged", async () => {
  const { multiLocationAudit, multiLocationTeaser, storeLocatorFindings, uncrawledLocationUrls } =
    await import("../shared/multi-location.js");
  const place = (id, path, street, phone, extra = {}) => ({
    name: `locations/${id}`,
    title: `Bean There ${id}`,
    websiteUri: `https://beanthere.example${path}`,
    phoneNumbers: { primaryPhone: phone },
    storefrontAddress: { addressLines: [street], locality: "Leeds" },
    ...extra
  });
  const page = (path, text, status = 200) => ({
    url: `https://beanthere.example${path}`,
    finalUrl: `https://beanthere.example${path}`,
    status,
    ok: status < 400,
    static: { bodyText: text, links: [] },
    rendered: { bodyText: text, links: [] }
  });
  const locations = [
    place(1, "/locations/leeds", "12 Briggate", "0113 496 0001"),
    place(2, "/", "4 Kirkgate", "0113 496 0002"),
    place(3, "/locations/york", "9 Stonegate", "01904 000 333"),
    place(4, "/locations/hull", "1 Whitefriargate", "01482 000 444", {
      reviews: { averageRating: 3.2, totalReviewCount: 20, reviews: [{ starRating: "TWO", replied: false }] }
    }),
    place(5, "/locations/gone", "7 Low Street", "01234 567 890"),
    { ...place(6, "/", "x", "1"), websiteUri: "https://other.example/" }
  ];
  const pages = [
    page("/", "Welcome"),
    page("/locations/leeds", "Bean There Leeds, 12 Briggate Street, call (0113) 496 0001"),
    page("/locations/york", "Bean There York, 9 Stonegate, call 01904 999 999"),
    page("/locations/hull", "1 Whitefriargate, 01482 000 444")
  ];
  assert.deepEqual(uncrawledLocationUrls(locations, "beanthere.example", pages), [
    "https://beanthere.example/locations/gone"
  ]);
  const probes = new Map([["beanthere.example/locations/gone", { ok: false, status: 404 }]]);
  const audit = multiLocationAudit({ locations, host: "www.beanthere.example", pages, probes });
  assert.equal(audit.total, 5);
  const row = (id) => audit.rows.find((item) => item.name === `Bean There ${id}`);
  assert.equal(row(1).phoneOnPage, true);
  assert.equal(row(1).addressOnPage, true);
  assert.equal(row(2).landing, "homepage");
  assert.equal(row(3).phoneOnPage, false);
  assert.equal(row(5).page, "broken");
  assert.deepEqual(
    audit.findings.map((item) => item.title),
    [
      "1 of your 5 Google listings link to your homepage",
      "1 Google listing links to a broken page",
      "1 location page doesn't match its Google listing",
      "1 location needs review attention"
    ]
  );
  assert.deepEqual(multiLocationTeaser(audit), { total: 5, problems: 4 });
  assert.equal(multiLocationAudit({ locations: locations.slice(0, 1), host: "beanthere.example", pages }), null);

  const locator = {
    url: "https://beanthere.example/stores",
    static: { scripts: [{ src: "https://cdn.storerocket.io/widget.js" }], internalLinks: [], bodyText: "" },
    rendered: {
      scripts: [],
      bodyText: "Find a store",
      internalLinks: [
        { href: "https://beanthere.example/stores/leeds" },
        { href: "https://beanthere.example/stores/york" }
      ]
    }
  };
  const [hidden] = storeLocatorFindings({ pages: [locator], sitemapUrls: [] });
  assert.equal(hidden.title, "Your store locator hides your stores from search engines");
  assert.match(hidden.evidence, /StoreRocket/);
  assert.deepEqual(
    storeLocatorFindings({
      pages: [locator],
      sitemapUrls: ["https://beanthere.example/stores/leeds", "https://beanthere.example/stores/york"]
    }),
    []
  );
  const mapsOnly = {
    url: "https://beanthere.example/contact",
    static: {
      scripts: [{ src: "https://maps.googleapis.com/maps/api/js?key=x" }],
      internalLinks: [],
      bodyText: "Visit us"
    },
    rendered: { scripts: [], internalLinks: [], bodyText: "Visit us" }
  };
  assert.deepEqual(storeLocatorFindings({ pages: [mapsOnly], sitemapUrls: [] }), []);
});

test("review velocity: new reviews a month against rivals from stored snapshots", async () => {
  const { buildLocalDepth, reviewCounts, reviewVelocity } = await import("../shared/local-depth.js");
  const now = Date.parse("2026-12-06T00:00:00Z");
  const grid = {
    status: "ready",
    business: { ratingCount: 44 },
    rivals: [
      { name: "Pipe Pros", ratingCount: 160 },
      { name: "Drain Kings", ratingCount: 90 },
      { name: "New Rival", ratingCount: 12 }
    ],
    keywords: []
  };
  const current = reviewCounts({ grid });
  assert.deepEqual(current.rivals[0], { name: "Pipe Pros", count: 160 });
  const history = [
    { checkedAt: "2026-12-01T00:00:00Z", reviews: { yours: 43, rivals: [{ name: "Pipe Pros", count: 158 }] } },
    {
      checkedAt: "2026-11-06T00:00:00Z",
      reviews: {
        yours: 40,
        rivals: [
          { name: "pipe pros", count: 130 },
          { name: "Drain Kings", count: 89 }
        ]
      }
    },
    { checkedAt: "2026-05-01T00:00:00Z", reviews: { yours: 1, rivals: [] } }
  ];
  const trend = reviewVelocity(current, history, now);
  assert.equal(trend.days, 30);
  assert.deepEqual(trend.yours, { count: 44, perMonth: 4 });
  assert.deepEqual(
    trend.rivals.map((rival) => [rival.name, rival.perMonth]),
    [
      ["Pipe Pros", 30],
      ["Drain Kings", 1]
    ]
  );
  assert.equal(reviewVelocity(current, history.slice(0, 1), now), null);
  assert.equal(reviewCounts({ grid: null, listing: null }), null);

  const depth = buildLocalDepth({ grid, history, now });
  const finding = depth.findings.find((item) => /gaining Google reviews faster/.test(item.title));
  assert.equal(finding.title, "A rival is gaining Google reviews faster than you");
  assert.match(finding.evidence, /you gained about 4 reviews a month\. Pipe Pros: about 30 a month \(160 in total\)/);
  const even = buildLocalDepth({
    grid,
    history: [
      { checkedAt: "2026-11-06T00:00:00Z", reviews: { yours: 10, rivals: [{ name: "Pipe Pros", count: 140 }] } }
    ],
    now
  });
  assert.ok(!even.findings.some((item) => /gaining Google reviews faster/.test(item.title)));
});

test("Business Profile performance: 28-day totals, search terms and a drop warning", async () => {
  const { keywordQuery, performanceFindings, performanceQuery, performanceRanges, summarizePerformance } =
    await import("../shared/gbp-performance.js");
  const ranges = performanceRanges(Date.parse("2026-12-06T12:00:00Z"));
  assert.deepEqual(ranges.end, { year: 2026, month: 12, day: 3 });
  assert.deepEqual(ranges.start, { year: 2026, month: 10, day: 9 });
  assert.deepEqual(
    [ranges.monthStart, ranges.monthEnd],
    [
      { year: 2026, month: 9, day: 1 },
      { year: 2026, month: 11, day: 30 }
    ]
  );
  const query = new URLSearchParams(performanceQuery(ranges));
  assert.ok(query.getAll("dailyMetrics").includes("CALL_CLICKS"));
  assert.equal(query.get("dailyRange.startDate.day"), "9");
  assert.equal(new URLSearchParams(keywordQuery(ranges)).get("monthlyRange.endMonth.month"), "11");

  const day = (offset) => {
    const date = new Date(Date.UTC(2026, 11, 3) - offset * 86_400_000);
    return { year: date.getUTCFullYear(), month: date.getUTCMonth() + 1, day: date.getUTCDate() };
  };
  const metric = (dailyMetric, recent, older) => ({
    dailyMetric,
    timeSeries: {
      datedValues: [
        { date: day(0), value: String(recent) },
        { date: day(27), value: "0" },
        { date: day(28), value: String(older) },
        { date: day(60), value: "999" }
      ]
    }
  });
  const series = {
    multiDailyMetricTimeSeries: [
      {
        dailyMetricTimeSeries: [
          metric("BUSINESS_IMPRESSIONS_MOBILE_MAPS", 300, 500),
          metric("BUSINESS_IMPRESSIONS_DESKTOP_SEARCH", 100, 100),
          metric("CALL_CLICKS", 8, 30),
          metric("WEBSITE_CLICKS", 10, 12),
          metric("BUSINESS_DIRECTION_REQUESTS", 2, 10)
        ]
      }
    ]
  };
  const keywords = {
    searchKeywordsCounts: [
      { searchKeyword: "plumber leeds", insightsValue: { threshold: "15" } },
      { searchKeyword: "pipes r us", insightsValue: { value: "120" } }
    ]
  };
  const summary = summarizePerformance(series, keywords, ranges);
  assert.deepEqual(summary.current, {
    views: 400,
    calls: 8,
    websiteClicks: 10,
    directions: 2,
    messages: 0,
    bookings: 0,
    actions: 20
  });
  assert.equal(summary.previous.actions, 52);
  assert.equal(summary.change.calls, -73);
  assert.deepEqual(
    summary.searchTerms.map((row) => [row.term, row.count, row.below]),
    [
      ["pipes r us", 120, null],
      ["plumber leeds", null, 15]
    ]
  );
  const [drop] = performanceFindings(summary, "Pipes R Us");
  assert.equal(drop.title, "Calls, clicks and directions from your Google profile fell 62%");
  assert.match(drop.evidence, /calls 30 → 8, direction requests 10 → 2\. Profile views 600 → 400/);
  assert.deepEqual(performanceFindings({ ...summary, previous: { ...summary.previous, actions: 10 } }), []);
  assert.equal(summarizePerformance(null, null, ranges), null);
});

test("Business Profile numbers are kept with each local check and come back as one history row per check", async () => {
  const { performanceSnapshot, profilePerformanceRow } = await import("../shared/gbp-performance.js");
  const { localDepthForAudit } = await import("../worker/lib/local-depth.js");
  const { createTestD1 } = await import("./support/d1.mjs");
  const performance = {
    days: 28,
    through: "2026-12-04",
    current: { views: 400, calls: 8, websiteClicks: 10, directions: 2, messages: 1, bookings: 0, actions: 21 },
    previous: { views: 600 },
    change: {},
    searchTerms: [{ term: "plumber leeds" }]
  };
  assert.deepEqual(performanceSnapshot(performance), {
    through: "2026-12-04",
    days: 28,
    views: 400,
    calls: 8,
    websiteClicks: 10,
    directions: 2,
    messages: 1,
    bookings: 0
  });
  assert.equal(performanceSnapshot({ ...performance, metricsMissing: true }), null);

  const env = { WAITLIST_DB: createTestD1() };
  const listing = {
    name: "locations/1",
    title: "Pipes R Us",
    websiteUri: "https://www.pipes.example/",
    storefrontAddress: { addressLines: ["1 Main St"], locality: "Leeds" },
    categories: { primaryCategory: { displayName: "Plumber" } },
    performance
  };
  await localDepthForAudit(
    env,
    { owner_email: "o@example.com", target_url: "https://www.pipes.example/", access_mode: "founder-override" },
    { googleListings: { business: { checked: true, locations: [listing] } }, now: Date.parse("2026-12-07T09:00:00Z") }
  );
  const [saved] = env.WAITLIST_DB.rows("SELECT site, checked_at, profile_json FROM local_snapshots");
  const profile = JSON.parse(saved.profile_json);
  assert.equal(profile.performance.calls, 8);
  assert.equal(profile.performance.searchTerms, undefined, "only the totals are kept");
  assert.deepEqual(profilePerformanceRow({ site: saved.site, checkedAt: saved.checked_at, profile }), {
    checked_at: "2026-12-07T09:00:00.000Z",
    site: "pipes.example",
    through: "2026-12-04",
    days: 28,
    views: 400,
    calls: 8,
    website_clicks: 10,
    directions: 2,
    messages: 1,
    bookings: 0
  });
  assert.equal(profilePerformanceRow({ site: "pipes.example", checkedAt: "x", profile: { name: "old" } }), null);
});

test("Business Profile posts: validation, scheduling, cancelling and the publish loop", async () => {
  const { cleanPostInput, localPostBody } = await import("../shared/gbp-posts.js");
  const { cancelGbpPost, createGbpPost, listGbpPosts, publishDueGbpPosts } = await import("../worker/lib/gbp-posts.js");
  const { createTestD1 } = await import("./support/d1.mjs");
  const now = Date.parse("2026-12-06T12:00:00Z");
  assert.equal(cleanPostInput({}, now).error, "Write the post first.");
  assert.match(cleanPostInput({ summary: "Call 0113 496 0000 today" }, now).error, /phone number/);
  assert.match(cleanPostInput({ summary: "Hi", action: "BOOK" }, now).error, /page the button should open/);
  assert.match(cleanPostInput({ summary: "Hi", imageUrl: "http://x.example/a.jpg" }, now).error, /https/);
  assert.match(cleanPostInput({ summary: "Hi", publishAt: "2026-12-01T00:00:00Z" }, now).error, /future/);
  const { post } = cleanPostInput(
    {
      summary: " Winter menu is here ",
      action: "call",
      actionUrl: "https://x.example",
      imageUrl: "https://x.example/a.jpg"
    },
    now
  );
  assert.deepEqual(localPostBody(post), {
    languageCode: "en",
    topicType: "STANDARD",
    summary: "Winter menu is here",
    callToAction: { actionType: "CALL" },
    media: [{ mediaFormat: "PHOTO", sourceUrl: "https://x.example/a.jpg" }]
  });

  assert.match(cleanPostInput({ summary: "Hi", type: "OFFER" }, now).error, /title/);
  assert.match(
    cleanPostInput(
      { summary: "Hi", type: "EVENT", title: "Gig", startAt: "2026-12-09T20:00", endAt: "2026-12-09T19:00" },
      now
    ).error,
    /after the start/
  );
  assert.match(
    cleanPostInput(
      { summary: "Hi", type: "EVENT", title: "Gig", startAt: "2026-11-01T20:00", endAt: "2026-11-02T19:00" },
      now
    ).error,
    /after the post goes live/
  );
  const offer = cleanPostInput(
    {
      summary: "Two for one",
      type: "offer",
      title: "Winter deal",
      startAt: "2026-12-08T09:00",
      endAt: "2026-12-24T18:00",
      couponCode: "WINTER",
      redeemUrl: "https://x.example/deal",
      terms: "One per table.",
      action: "BOOK",
      actionUrl: "https://x.example/"
    },
    now
  ).post;
  assert.deepEqual(localPostBody(offer), {
    languageCode: "en",
    topicType: "OFFER",
    event: {
      title: "Winter deal",
      schedule: {
        startDate: { year: 2026, month: 12, day: 8 },
        startTime: { hours: 9, minutes: 0 },
        endDate: { year: 2026, month: 12, day: 24 },
        endTime: { hours: 18, minutes: 0 }
      }
    },
    offer: { couponCode: "WINTER", redeemOnlineUrl: "https://x.example/deal", termsConditions: "One per table." },
    summary: "Two for one"
  });

  const env = { WAITLIST_DB: createTestD1() };
  const owner = "owner@example.com";
  const later = await createGbpPost(
    env,
    owner,
    "bean.example",
    {
      summary: "Open late on Friday",
      action: "LEARN_MORE",
      actionUrl: "https://bean.example/",
      publishAt: "2026-12-08T09:00:00Z"
    },
    now
  );
  assert.equal(later.status, "scheduled");
  const nowPost = await createGbpPost(env, owner, "bean.example", { summary: "Hello" }, now);
  const event = await createGbpPost(
    env,
    owner,
    "jazz.example",
    {
      summary: "Live jazz",
      type: "EVENT",
      title: "Jazz night",
      startAt: "2026-12-12T19:00",
      endAt: "2026-12-12T23:00",
      publishAt: "2026-12-09T09:00:00Z"
    },
    now
  );
  assert.equal(event.topic.title, "Jazz night");
  assert.equal((await listGbpPosts(env, owner, "jazz.example"))[0].topic.type, "EVENT");
  assert.equal(await cancelGbpPost(env, owner, "jazz.example", event.id, now), true);
  assert.equal(nowPost.status, "failed");
  assert.match(nowPost.error, /Connect Google Business Profile/);
  const third = await createGbpPost(
    env,
    owner,
    "bean.example",
    { summary: "Gone", publishAt: "2026-12-07T09:00:00Z" },
    now
  );
  assert.equal(await cancelGbpPost(env, owner, "bean.example", third.id, now), true);
  assert.equal(await cancelGbpPost(env, owner, "bean.example", third.id, now), false);
  assert.equal(await cancelGbpPost(env, "other@example.com", "bean.example", later.id, now), false);

  assert.deepEqual(await publishDueGbpPosts(env, now), { due: 0, posted: 0 });
  const due = Date.parse("2026-12-08T09:05:00Z");
  for (let attempt = 0; attempt < 3; attempt += 1) await publishDueGbpPosts(env, due + attempt * 900_000);
  const rows = await listGbpPosts(env, owner, "bean.example");
  assert.deepEqual(
    rows.map((row) => [row.summary, row.status]),
    [
      ["Open late on Friday", "failed"],
      ["Gone", "cancelled"],
      ["Hello", "failed"]
    ]
  );
});

test("Review watch: new low-star alerts, auto-reply budget, chat text and the cron gate", async () => {
  const { autoReplyBudget, lowStarAlertText, sortNewReviews, watchInterval } =
    await import("../shared/review-watch.js");
  const { buildLowStarEmail, ensureReviewWatch, listAutoReplies, runReviewWatch, saveReviewWatch, undoAutoReply } =
    await import("../worker/lib/review-watch.js");
  const { alertParts } = await import("../worker/lib/slack.js");
  const { createTestD1 } = await import("./support/d1.mjs");
  const reviews = [
    { id: "r-1", starRating: "ONE", reviewer: "Sam", comment: "Cold coffee" },
    { id: "r-2", starRating: "FIVE", reviewer: "Ana", comment: "Lovely" },
    { id: "r-3", starRating: "THREE", reviewer: "Lee", comment: "Fine" },
    { id: "r-4", starRating: "TWO", reviewer: "", comment: "" }
  ];
  assert.deepEqual(sortNewReviews(reviews, [], { first: true }).low, []);
  const sorted = sortNewReviews(reviews, ["r-1"]);
  assert.deepEqual(
    sorted.low.map((review) => review.id),
    ["r-4"]
  );
  assert.deepEqual(
    sorted.positive.map((review) => review.id),
    ["r-2"]
  );
  assert.deepEqual(sorted.ids, ["r-1", "r-2", "r-3", "r-4"]);
  assert.equal(watchInterval("agency_workspace"), 3_600_000);
  assert.equal(watchInterval("proof_monitoring"), 86_400_000);
  assert.equal(autoReplyBudget({ auto_day: "2026-12-06", auto_count: 18 }, "2026-12-06"), 2);
  assert.equal(autoReplyBudget({ auto_day: "2026-12-05", auto_count: 18 }, "2026-12-06"), 20);
  const text = lowStarAlertText("bean.example", [reviews[0], reviews[3]]);
  assert.equal(text.subject, "2 new low-star Google reviews for bean.example");
  assert.equal(text.lines[1], "2★ A customer: No text, rating only.");
  const email = buildLowStarEmail("bean.example", [reviews[0]], {
    appOrigin: "https://seofixkit.com",
    unsubscribeUrl: "https://seofixkit.com/email/unsubscribe/t"
  });
  assert.equal(email.subject, "A new low-star Google review for bean.example");
  assert.match(email.html, /Cold coffee/);
  const chat = alertParts("review.low_star", {
    site: { host: "bean.example" },
    reviews: [{ stars: 1, reviewer: "Sam", comment: "Cold coffee" }]
  });
  assert.equal(chat.header, "A new low-star Google review for bean.example");
  assert.match(chat.body, /1★ Sam: Cold coffee/);

  const env = { WAITLIST_DB: createTestD1() };
  const owner = "owner@example.com";
  const watch = await ensureReviewWatch(env, owner, "www.bean.example");
  assert.equal(watch.mode, "alerts");
  assert.equal(watch.site, "bean.example");
  assert.match((await saveReviewWatch(env, owner, "bean.example", "loud")).error, /listed options/);
  assert.equal((await saveReviewWatch(env, owner, "bean.example", "auto_positive")).watch.mode, "auto_positive");
  const now = Date.parse("2026-12-06T12:00:00Z");
  assert.deepEqual(await runReviewWatch(env, { now }), { checked: 0, others: 0 });
  await env.WAITLIST_DB.prepare(
    `INSERT INTO offer_entitlements (id, owner_email, offer_key, status, created_at, updated_at) VALUES
      ('e1', ?, 'proof_monitoring', 'active', ?, ?)`
  )
    .bind(owner, "2026-12-01T00:00:00Z", "2026-12-01T00:00:00Z")
    .run();
  assert.deepEqual(await runReviewWatch(env, { now }), { checked: 0, others: 0 }, "a lapsed site waits an hour");
  assert.deepEqual(await runReviewWatch(env, { now: now + 3_600_000 }), { checked: 1, others: 0 });
  assert.deepEqual(await runReviewWatch(env, { now: now + 2 * 3_600_000 }), { checked: 0, others: 0 });
  assert.deepEqual(await runReviewWatch(env, { now: now + 3_600_000 + 86_400_000 }), { checked: 1, others: 0 });
  await env.WAITLIST_DB.prepare(
    `INSERT INTO review_auto_replies (owner_email, site, review_id, stars, reviewer, reply, posted_at) VALUES (?,
      'bean.example', 'review-2', 5, 'Ana', 'Thank you, Ana!', ?)`
  )
    .bind(owner, "2026-12-06T12:00:00Z")
    .run();
  assert.equal((await listAutoReplies(env, owner, "bean.example"))[0].reply, "Thank you, Ana!");
  assert.equal((await undoAutoReply(env, owner, "bean.example", "nope")).status, 404);
  assert.match((await undoAutoReply(env, owner, "bean.example", "review-2")).error, /Connect Google Business Profile/);
});

test("a rejected automatic reply pauses auto replies and alerts the owner once", async () => {
  const { getReviewWatch, pauseRejectedAutoReplies, saveReviewWatch } = await import("../worker/lib/review-watch.js");
  const { alertParts } = await import("../worker/lib/slack.js");
  const { createTestD1 } = await import("./support/d1.mjs");
  const db = createTestD1();
  const sent = [];
  const env = {
    WAITLIST_DB: db,
    SEOFIXKIT_EMAIL_FROM: "SEO Fix Kit <hello@seofixkit.com>",
    EMAIL: { send: async (message) => sent.push(message) }
  };
  const owner = "owner@example.com";
  const now = Date.parse("2026-12-06T12:00:00Z");
  const logReply = (site, reviewId) =>
    db.insert("review_auto_replies", {
      owner_email: owner,
      site,
      review_id: reviewId,
      stars: 5,
      reviewer: "Ana",
      reply: "Thanks!",
      status: "posted",
      posted_at: "2026-12-05T12:00:00Z"
    });
  db.insert("audit_reports", {
    id: "bean-example-1",
    url: "https://bean.example/",
    owner_email: owner,
    target_host: "bean.example",
    origin: "https://bean.example",
    score: 80,
    summary_json: "{}",
    report_json: "{}",
    created_at: "2026-12-01T00:00:00Z",
    updated_at: "2026-12-01T00:00:00Z"
  });

  await saveReviewWatch(env, owner, "bean.example", "auto_positive", now);
  logReply("bean.example", "r-9");
  const watch = await getReviewWatch(env, owner, "bean.example");
  await pauseRejectedAutoReplies(env, watch, ["r-9"], now);
  assert.equal(watch.mode, "alerts");
  assert.equal((await getReviewWatch(env, owner, "bean.example")).mode, "alerts");
  assert.equal(sent.length, 1, "the mode flip alerts the owner");
  const email = JSON.stringify(sent[0]);
  assert.match(email, /Google rejected an automatic reply on bean\.example, so we paused automatic replies/);
  assert.match(email, /beta\/reports\/bean-example-1#insights/);
  assert.doesNotMatch(email, /\u2014/);

  await pauseRejectedAutoReplies(env, watch, ["r-9"], now);
  await pauseRejectedAutoReplies(env, { ...watch, mode: "auto_positive" }, ["r-9"], now);
  assert.equal(sent.length, 1, "nothing changed, so no second alert");

  await saveReviewWatch(env, owner, "cafe.example", "alerts", now);
  logReply("cafe.example", "r-10");
  await pauseRejectedAutoReplies(env, await getReviewWatch(env, owner, "cafe.example"), ["r-10"], now);
  assert.equal(sent.length, 1, "already on alerts, so no alert");

  const chat = alertParts("review.reply_rejected", {
    site: { host: "bean.example" },
    dashboard_url: "https://seofixkit.com/beta/reports/bean-example-1#insights"
  });
  assert.equal(chat.header, "Automatic review replies paused for bean.example");
  assert.match(chat.body, /Rewrite it and turn them back on/);
  assert.equal(chat.action.url, "https://seofixkit.com/beta/reports/bean-example-1#insights");
});

test("Business Profile edits: validation, plans, preview, apply, Google updates and undo", async () => {
  const { cleanGbpEdit, gbpEditPlan, googleUpdateRows } = await import("../shared/gbp-edits.js");
  const { applyGbpEdit, gbpEditorState, previewGbpEdit, resolveGoogleUpdate, undoGbpEdit } =
    await import("../worker/lib/gbp-edits.js");
  const { createTestD1 } = await import("./support/d1.mjs");
  assert.match(cleanGbpEdit({ field: "description", value: "See https://x.example" }).error, /links/);
  assert.match(cleanGbpEdit({ field: "websiteUri", value: "ftp://x" }).error, /full web address/);
  assert.match(cleanGbpEdit({ field: "primaryCategory", value: "Dentist" }).error, /Google's list/);
  assert.match(
    cleanGbpEdit({ field: "regularHours", value: { MONDAY: { open: "9am", close: "5pm" } } }).error,
    /24-hour/
  );
  const hours = cleanGbpEdit({
    field: "regularHours",
    value: {
      MONDAY: { open: "09:00", close: "17:00" },
      FRIDAY: { open: "18:00", close: "02:00" },
      SUNDAY: { closed: true }
    }
  }).edit.value;
  assert.deepEqual(hours.periods[1], {
    openDay: "FRIDAY",
    openTime: { hours: 18, minutes: 0 },
    closeDay: "SATURDAY",
    closeTime: { hours: 2, minutes: 0 }
  });

  const location = {
    name: "locations/111",
    account: "accounts/9",
    title: "Bean Cafe",
    websiteUri: "https://bean.example/",
    profile: { description: "Old words" },
    categories: {
      primaryCategory: { name: "categories/gcid:cafe", displayName: "Cafe" },
      additionalCategories: [{ name: "categories/gcid:bakery" }]
    },
    serviceItems: [
      { structuredServiceItem: { serviceTypeId: "job_type_id:espresso" } },
      { freeFormServiceItem: { label: { displayName: "Old cake" } } }
    ],
    metadata: { hasGoogleUpdated: true }
  };
  const category = gbpEditPlan(
    cleanGbpEdit({ field: "primaryCategory", value: { name: "categories/gcid:coffee_shop" } }).edit,
    location
  );
  assert.equal(category.mask, "categories");
  assert.deepEqual(category.after.categories.additionalCategories, [
    { name: "categories/gcid:bakery" },
    { name: "categories/gcid:cafe" }
  ]);
  const services = gbpEditPlan(cleanGbpEdit({ field: "services", value: "Latte\nLatte\nScones" }).edit, location);
  assert.equal(services.after.serviceItems.length, 3);
  assert.equal(services.after.serviceItems[0].structuredServiceItem.serviceTypeId, "job_type_id:espresso");
  const updated = {
    location: { ...location, websiteUri: "https://bean-cafe.example/" },
    diffMask: "websiteUri,unknownField",
    pendingMask: "profile.description"
  };
  assert.deepEqual(googleUpdateRows(location, updated), [
    { field: "websiteUri", label: "Website", mine: "https://bean.example/", google: "https://bean-cafe.example/" }
  ]);

  const calls = [];
  const live = structuredClone(location);
  const google = {
    businessSiteListings: async () => ({ accessToken: "t", listings: [structuredClone(live)] }),
    googleUpdatedBusinessLocation: async () => updated,
    patchBusinessLocation: async (token, name, body, mask) => {
      calls.push(["patch", name, mask, body]);
      if (mask === "profile.description") live.profile = body.profile;
      if (mask === "websiteUri") live.websiteUri = body.websiteUri;
      return live;
    },
    addBusinessPhoto: async () => "accounts/9/locations/111/media/photo-1",
    deleteBusinessPhoto: async (token, name) => calls.push(["delete", name])
  };
  const env = { WAITLIST_DB: createTestD1() };
  const owner = "owner@example.com";
  const edit = { field: "description", value: "Fresh coffee and cake in town." };
  const rows = await previewGbpEdit(env, owner, "bean.example", { edit, locations: ["locations/111"] }, { google });
  assert.deepEqual(rows[0], {
    location: "locations/111",
    title: "Bean Cafe",
    before: "Old words",
    after: "Fresh coffee and cake in town.",
    changed: true
  });
  await assert.rejects(previewGbpEdit(env, owner, "bean.example", { edit, locations: [] }, { google }), /location/);
  const [stale] = await applyGbpEdit(
    env,
    owner,
    "bean.example",
    { edit, locations: ["locations/111"], expectedBefore: { "locations/111": "Older words" } },
    { google }
  );
  assert.equal(stale.status, "changed");
  assert.equal(calls.length, 0);
  const [applied] = await applyGbpEdit(
    env,
    owner,
    "bean.example",
    { edit, locations: ["locations/111"], expectedBefore: { "locations/111": "Old words" } },
    { google }
  );
  assert.equal(applied.status, "applied");
  assert.deepEqual(calls[0].slice(0, 3), ["patch", "locations/111", "profile.description"]);
  const [photo] = await applyGbpEdit(
    env,
    owner,
    "bean.example",
    { edit: { field: "photo", value: "https://bean.example/cake.jpg" }, locations: ["locations/111"] },
    { google }
  );
  const state = await gbpEditorState(env, owner, "www.bean.example", { google });
  assert.equal(state.listings[0].googleUpdates[0].field, "websiteUri");
  const logged = state.edits.find((row) => row.id === applied.id);
  assert.equal(logged.status, "in review");
  assert.equal(state.edits.find((row) => row.id === photo.id).status, "live");

  const kept = await resolveGoogleUpdate(
    env,
    owner,
    "bean.example",
    { location: "locations/111", field: "websiteUri", choice: "google" },
    { google }
  );
  assert.equal(kept.source, "took-google");
  assert.equal(live.websiteUri, "https://bean-cafe.example/");

  assert.equal(await undoGbpEdit(env, owner, "bean.example", applied.id, { google }), true);
  assert.equal(live.profile.description, "Old words");
  await assert.rejects(undoGbpEdit(env, owner, "bean.example", applied.id, { google }), /Only applied/);
  await undoGbpEdit(env, owner, "bean.example", photo.id, { google });
  assert.deepEqual(calls.at(-1), ["delete", "accounts/9/locations/111/media/photo-1"]);
  await assert.rejects(undoGbpEdit(env, "other@example.com", "bean.example", photo.id, { google }), /isn't in the log/);
});

test("Business Profile holiday hours and attributes: finding, plans and undo", async () => {
  const { cleanGbpEdit, gbpEditPlan, gbpEditSummary } = await import("../shared/gbp-edits.js");
  const { applyGbpEdit, gbpAttributeOptions, undoGbpEdit } = await import("../worker/lib/gbp-edits.js");
  const { createTestD1 } = await import("./support/d1.mjs");
  const now = Date.parse("2026-12-10T12:00:00Z");
  const listing = { ...shop, regularHours: { periods: [{}] }, profile: { description: "Coffee" } };
  const titles = (location, at) =>
    googleListingFindings({
      googleListings: { business: { checked: true, locations: [location] } },
      hostname: "beanthere.example",
      now: at
    }).map((finding) => finding.title);
  assert.ok(titles(listing, now).includes("Your Google Business Profile has no holiday hours for Christmas Day"));
  assert.ok(!titles(listing, Date.parse("2026-10-01T00:00:00Z")).some((title) => /holiday hours/.test(title)));
  assert.ok(
    titles({ ...listing, regularHours: undefined }, now).every((title) => !/holiday hours/.test(title)),
    "no regular hours is its own finding"
  );

  assert.match(
    cleanGbpEdit({ field: "specialHours", value: [{ date: "2026-12-01", closed: true }] }, now).error,
    /from today/
  );
  assert.match(
    cleanGbpEdit({ field: "specialHours", value: [{ date: "2026-12-25", closed: true }, { date: "2026-12-25" }] }, now)
      .error,
    /twice/
  );
  assert.match(cleanGbpEdit({ field: "attributes", value: { "attributes/x y": true } }, now).error, /Google's list/);
  const special = cleanGbpEdit(
    {
      field: "specialHours",
      value: [
        { date: "2026-12-31", open: "20:00", close: "02:00" },
        { date: "2026-12-25", closed: true }
      ]
    },
    now
  ).edit;
  const location = {
    name: "locations/111",
    specialHours: {
      specialHourPeriods: [
        { startDate: { year: 2026, month: 12, day: 25 }, openTime: { hours: 10 }, closeTime: { hours: 14 } },
        { startDate: { year: 2026, month: 12, day: 26 }, closed: true }
      ]
    },
    attributes: [{ name: "attributes/has_wheelchair_accessible_entrance", valueType: "BOOL", values: [false] }]
  };
  const plan = gbpEditPlan(special, location);
  assert.equal(plan.mask, "specialHours");
  assert.equal(
    gbpEditSummary("specialHours", plan.after),
    "2026-12-25 closed, 2026-12-26 closed, 2026-12-31 20:00-02:00"
  );
  assert.deepEqual(plan.after.specialHours.specialHourPeriods[2].endDate, { year: 2027, month: 1, day: 1 });

  const attributes = cleanGbpEdit(
    {
      field: "attributes",
      value: { "attributes/has_wheelchair_accessible_entrance": true, "attributes/has_outdoor_seating": null }
    },
    now
  ).edit;
  const attributePlan = gbpEditPlan(attributes, location);
  assert.equal(attributePlan.mask, "attributes/has_wheelchair_accessible_entrance,attributes/has_outdoor_seating");
  assert.deepEqual(attributePlan.after.attributes, [
    { name: "attributes/has_wheelchair_accessible_entrance", valueType: "BOOL", values: [true] }
  ]);
  assert.equal(gbpEditSummary("attributes", attributePlan.before), "Wheelchair accessible entrance: no");

  const calls = [];
  const google = {
    businessSiteListings: async () => ({
      accessToken: "t",
      listings: [{ name: "locations/111", account: "accounts/9", title: "Bean" }]
    }),
    readBusinessAttributes: async () => location.attributes,
    businessAttributeOptions: async () => [
      { name: "attributes/has_wheelchair_accessible_entrance", label: "Wheelchair accessible entrance", group: "" },
      { name: "attributes/has_outdoor_seating", label: "Outdoor seating", group: "" }
    ],
    updateBusinessAttributes: async (token, name, list, mask) => calls.push([name, mask, list])
  };
  const env = { WAITLIST_DB: createTestD1() };
  const options = await gbpAttributeOptions(env, "o@example.com", "bean.example", "locations/111", { google });
  assert.deepEqual(
    options.map((row) => row.value),
    [false, null]
  );
  const [applied] = await applyGbpEdit(
    env,
    "o@example.com",
    "bean.example",
    { edit: { field: "attributes", value: attributes.value }, locations: ["locations/111"] },
    { google, now }
  );
  assert.equal(applied.status, "applied");
  await undoGbpEdit(env, "o@example.com", "bean.example", applied.id, { google, now });
  assert.deepEqual(calls[1], ["locations/111", attributePlan.mask, location.attributes]);
});

test("holiday hours reminder follows the listing's country", async () => {
  const { COUNTRY_HOLIDAYS, upcomingHolidays } = await import("../shared/public-holidays.js");
  const at = (date) => Date.parse(`${date}T12:00:00Z`);
  const names = (date, country) => upcomingHolidays(at(date), country).map((holiday) => holiday.name);
  assert.deepEqual(names("2026-11-10", "US"), ["Thanksgiving"]);
  assert.deepEqual(names("2026-03-20", "GB"), ["Good Friday", "Easter Monday"]);
  assert.deepEqual(names("2027-03-10", "GB"), ["Good Friday", "Easter Monday"]);
  assert.deepEqual(names("2026-10-20", "IN"), ["Diwali"]);
  assert.deepEqual(names("2026-11-10", "XX"), [], "unknown countries fall back to Christmas and New Year");
  assert.deepEqual(names("2026-12-12", ""), ["Christmas Day", "New Year's Day"]);
  for (const year of [2026, 2027, 2028])
    for (const [country, list] of Object.entries(COUNTRY_HOLIDAYS))
      for (const holiday of list) assert.ok(Number.isFinite(holiday.on(year)), `${country} ${holiday.name} ${year}`);
  assert.ok(Object.keys(COUNTRY_HOLIDAYS).length >= 15);

  const listing = {
    ...shop,
    storefrontAddress: { ...shop.storefrontAddress, regionCode: "US" },
    regularHours: { periods: [{}] },
    profile: { description: "Coffee" }
  };
  const holidayTitle = (location) =>
    googleListingFindings({
      googleListings: { business: { checked: true, locations: [location] } },
      hostname: "beanthere.example",
      now: at("2026-11-10")
    }).find((finding) => /holiday hours/.test(finding.title))?.title;
  assert.equal(holidayTitle(listing), "Your Google Business Profile has no holiday hours for Thanksgiving");
  assert.equal(
    holidayTitle({
      ...listing,
      specialHours: { specialHourPeriods: [{ startDate: { year: 2026, month: 11, day: 26 }, closed: true }] }
    }),
    undefined
  );
});

test("Business Profile status: Google's verification state, findings, change alerts and the publishing pause", async () => {
  const { listingStatus, listingStatusFindings, statusChanges, statusAlertText } =
    await import("../shared/gbp-status.js");
  const { checkListingStatus, storedListingStatuses } = await import("../worker/lib/gbp-status.js");
  const { createGbpPost, listGbpPosts, publishDueGbpPosts } = await import("../worker/lib/gbp-posts.js");
  const { alertParts } = await import("../worker/lib/slack.js");
  const { createTestD1 } = await import("./support/d1.mjs");
  const state = (voice, metadata) => listingStatus(voice, metadata).state;
  assert.equal(state({ hasVoiceOfMerchant: true }), "live");
  assert.equal(state({ complyWithGuidelines: { recommendationReason: "BUSINESS_LOCATION_SUSPENDED" } }), "suspended");
  assert.equal(state({ complyWithGuidelines: { recommendationReason: "BUSINESS_LOCATION_DISABLED" } }), "disabled");
  assert.equal(state({ complyWithGuidelines: {} }), "guidelines");
  assert.equal(state({ resolveOwnershipConflict: {} }), "duplicate");
  assert.equal(state({ hasVoiceOfMerchant: true }, { duplicateLocation: "locations/9" }), "duplicate");
  assert.equal(state({ verify: { hasPendingVerification: true } }), "pending");
  assert.equal(state({ waitForVoiceOfMerchant: {} }), "waiting");
  assert.equal(state({}), "unverified");
  assert.equal(state(null), "unknown");
  assert.equal(state(null, { duplicateLocation: "locations/9" }), "duplicate");
  assert.equal(state(null, { duplicateLocation: "accounts/1" }), "unknown");

  const findings = listingStatusFindings([
    { name: "locations/1", title: "Bean Cafe", state: "suspended" },
    { name: "locations/2", title: "Bean Leeds", state: "duplicate", duplicateOf: "locations/9" },
    { name: "locations/3", title: "Bean York", state: "live" }
  ]);
  assert.deepEqual(
    findings.map((finding) => [finding.severity, finding.title]),
    [
      ["critical", "Bean Cafe is suspended on Google"],
      ["warning", "Google marked Bean Leeds as a duplicate"]
    ]
  );
  assert.match(findings[1].evidence, /copy of locations\/9/);

  const live = { name: "locations/1", title: "Bean Cafe", state: "live" };
  assert.deepEqual(statusChanges([live], []), [], "a healthy first check is not news");
  assert.equal(statusChanges([{ ...live, state: "unverified" }], []).length, 1, "a bad first check is");
  assert.deepEqual(statusChanges([{ ...live, state: "unknown" }], [live]), [], "an unreadable check changes nothing");
  const [change] = statusChanges([{ ...live, state: "suspended" }], [live]);
  assert.equal(change.previous, "live");
  assert.deepEqual(statusAlertText("bean.example", [change]), {
    subject: "Bean Cafe: Business Profile is now suspended",
    lines: ["Bean Cafe: Live → Suspended"]
  });
  const chat = alertParts("listing.status_changed", {
    site: { host: "bean.example" },
    locations: [{ name: "locations/1", title: "Bean Cafe", state: "live", previous: "suspended" }]
  });
  assert.equal(chat.header, "Bean Cafe: Business Profile is now live");

  const env = { WAITLIST_DB: createTestD1() };
  const owner = "owner@example.com";
  const now = Date.parse("2026-12-06T12:00:00Z");
  let google = [live, { name: "locations/2", title: "Bean Leeds", state: "live" }];
  const read = async () => ({ connected: true, statuses: google });
  assert.deepEqual((await checkListingStatus(env, owner, "www.bean.example", { now, read })).changes, []);
  const scheduled = await createGbpPost(
    env,
    owner,
    "bean.example",
    { summary: "Mince pies", publishAt: "2026-12-07T09:00:00Z" },
    now
  );
  google = [{ ...live, state: "suspended" }, google[1]];
  const second = await checkListingStatus(env, owner, "bean.example", { now: now + 3_600_000, read });
  assert.equal(second.paused, true);
  assert.deepEqual(
    second.changes.map((row) => [row.name, row.previous, row.state]),
    [["locations/1", "live", "suspended"]]
  );
  const stored = await storedListingStatuses(env, owner, "bean.example");
  assert.deepEqual(
    stored.map((row) => [row.name, row.state, row.primary]),
    [
      ["locations/1", "suspended", true],
      ["locations/2", "live", false]
    ]
  );
  await assert.rejects(createGbpPost(env, owner, "bean.example", { summary: "Now" }, now), { status: 409 });
  const due = Date.parse("2026-12-07T09:05:00Z");
  assert.deepEqual(await publishDueGbpPosts(env, due), { due: 1, posted: 0 });
  const [held] = await listGbpPosts(env, owner, "bean.example");
  assert.equal(held.id, scheduled.id);
  assert.equal(held.status, "scheduled");
  assert.equal(held.publishAt, "2026-12-08T09:05:00.000Z");
  assert.match(held.error, /suspended/);
});

test("Repeating Business Profile posts: validation, the next date, and the series in the publish loop", async () => {
  const { cleanPostInput, nextRepeat } = await import("../shared/gbp-posts.js");
  const { cancelGbpPost, createGbpPost, listGbpPosts, publishDueGbpPosts } = await import("../worker/lib/gbp-posts.js");
  const { createTestD1 } = await import("./support/d1.mjs");
  const now = Date.parse("2026-12-06T12:00:00Z");
  assert.match(cleanPostInput({ summary: "Hi", repeat: "daily" }, now).error, /weekly, monthly/);
  assert.match(cleanPostInput({ summary: "Hi", repeat: "weekly", repeatUntil: "soon" }, now).error, /end date/);
  assert.match(
    cleanPostInput({ summary: "Hi", repeat: "weekly", repeatUntil: "2026-12-01" }, now).error,
    /after the first/
  );
  assert.match(
    cleanPostInput({ summary: "Hi", repeat: "weekly", repeatUntil: "2028-01-01" }, now).error,
    /within a year/
  );
  assert.equal(
    cleanPostInput({ summary: "Hi", repeatUntil: "2027-01-01" }, now).post.repeatUntil,
    "",
    "no repeat, no end"
  );

  for (let seed = 0; seed < 200; seed += 1) {
    const from = now + seed * 3_601_017;
    const later = now + seed * 86_400_000 * 3;
    const next = nextRepeat({ repeat: "weekly", publishAt: new Date(from).toISOString() }, later);
    const gap = Date.parse(next.publishAt) - from;
    assert.ok(Date.parse(next.publishAt) > later, "the next copy is always in the future");
    assert.equal(gap % (7 * 86_400_000), 0, "weekly copies keep the weekday and time");
    assert.ok(Date.parse(next.publishAt) - later <= 7 * 86_400_000, "and never skip a week");
  }
  const month = (publishAt) => nextRepeat({ repeat: "monthly", publishAt }, 0).publishAt;
  assert.equal(month("2027-01-31T09:00:00.000Z"), "2027-02-28T09:00:00.000Z");
  assert.equal(month("2026-12-15T09:00:00.000Z"), "2027-01-15T09:00:00.000Z");
  assert.equal(nextRepeat({ repeat: "weekly", repeatUntil: "2026-12-10", publishAt: "2026-12-06T09:00:00Z" }, 0), null);
  assert.equal(nextRepeat({ publishAt: "2026-12-06T09:00:00Z" }, 0), null);
  const moved = nextRepeat(
    {
      repeat: "weekly",
      publishAt: "2026-12-06T09:00:00Z",
      topic: { type: "EVENT", title: "Quiz", startAt: "2026-12-08T19:00", endAt: "2026-12-08T22:00" }
    },
    0
  );
  assert.deepEqual([moved.topic.startAt, moved.topic.endAt], ["2026-12-15T19:00", "2026-12-15T22:00"]);

  const env = { WAITLIST_DB: createTestD1() };
  const owner = "owner@example.com";
  const first = await createGbpPost(
    env,
    owner,
    "bean.example",
    { summary: "Quiz night tonight", publishAt: "2026-12-08T17:00:00Z", repeat: "weekly", repeatUntil: "2026-12-20" },
    now
  );
  assert.deepEqual([first.repeat, first.repeatUntil], ["weekly", "2026-12-20"]);
  for (let attempt = 0; attempt < 3; attempt += 1) {
    await publishDueGbpPosts(env, Date.parse("2026-12-08T17:05:00Z") + attempt * 900_000);
  }
  let rows = await listGbpPosts(env, owner, "bean.example");
  assert.deepEqual(
    rows.map((row) => [row.publishAt, row.status, row.repeat]),
    [
      ["2026-12-15T17:00:00.000Z", "scheduled", "weekly"],
      ["2026-12-08T17:00:00.000Z", "failed", "weekly"]
    ],
    "a finished copy queues the next one, even when Google refused it"
  );
  assert.equal(await cancelGbpPost(env, owner, "bean.example", rows[0].id, now), true);
  await publishDueGbpPosts(env, Date.parse("2026-12-22T17:05:00Z"));
  rows = await listGbpPosts(env, owner, "bean.example");
  assert.equal(rows.length, 2, "cancelling the queued copy ends the series");
});

test("Business Profile message, book, order and menu links: checks, findings, edits and undo", async () => {
  const { askMapsReadiness } = await import("../shared/local-depth.js");
  const { linkAttributeValues, cleanPlaceActions, profileActions, profileActionFindings } =
    await import("../shared/profile-actions.js");
  const { cleanGbpEdit, gbpEditPlan, gbpEditSummary } = await import("../shared/gbp-edits.js");
  const { applyGbpEdit, undoGbpEdit } = await import("../worker/lib/gbp-edits.js");
  const { createTestD1 } = await import("./support/d1.mjs");
  const salon = { primaryCategory: { name: "categories/gcid:hair_salon", displayName: "Hair salon" } };
  const pizza = { primaryCategory: { name: "categories/gcid:pizza_restaurant", displayName: "Pizza restaurant" } };
  const titles = (listing) =>
    profileActionFindings(profileActions(listing), { title: "Shop" }).map((finding) => finding.title);

  assert.equal(profileActions({ categories: salon, links: null }), null, "unreadable attributes stay silent");
  assert.deepEqual(titles({ categories: salon, links: {}, placeActions: [] }), [
    "Your Business Profile has no Message button",
    "Your Business Profile has no Book link of your own"
  ]);
  assert.deepEqual(titles({ categories: pizza, links: { sms: "call us" }, placeActions: [] }), [
    "Your Business Profile's message link won't open a chat",
    "Your Business Profile has no Book or Order link of your own",
    "Your Business Profile has no menu link"
  ]);
  const googleAdded = cleanPlaceActions([
    {
      name: "locations/1/placeActionLinks/a",
      placeActionType: "APPOINTMENT",
      uri: "https://booker.example/x",
      isPreferred: true,
      providerType: "AGGREGATOR_3P",
      isEditable: false
    }
  ]);
  assert.deepEqual(
    titles({
      categories: salon,
      links: linkAttributeValues([{ name: "attributes/url_whatsapp", uriValues: [{ uri: "https://wa.me/15550100" }] }]),
      placeActions: googleAdded
    }),
    ["Google points your Book or Order button at a third-party site"]
  );
  const plumber = { primaryCategory: { displayName: "Plumber" } };
  assert.deepEqual(titles({ categories: plumber, links: { whatsapp: "https://wa.me/1555" }, placeActions: null }), []);
  const messenger = linkAttributeValues([{ name: "attributes/url_chat", uriValues: [{ uri: "https://m.me/shop" }] }]);
  assert.equal(messenger.messenger, "https://m.me/shop", "a Messenger link counts as chat, whatever the attribute");
  assert.deepEqual(titles({ categories: plumber, links: messenger, placeActions: null }), []);
  const ownOrder = (uri) =>
    profileActionFindings(
      profileActions({
        categories: pizza,
        links: { whatsapp: "https://wa.me/1555", menu: "https://pizza.example/menu" },
        placeActions: cleanPlaceActions([
          { name: "o", placeActionType: "FOOD_ORDERING", uri, isPreferred: true },
          { name: "b", placeActionType: "DINING_RESERVATION", uri: "https://pizza.example/book", isPreferred: true }
        ])
      }),
      { siteHost: "www.pizza.example", title: "Shop" }
    ).map((finding) => finding.title);
  assert.deepEqual(ownOrder("https://orders.example/pizza"), [
    "Your Order link isn't on your own website, so Maps shows a globe instead of your logo"
  ]);
  assert.deepEqual(ownOrder("https://pizza.example/order"), []);
  assert.deepEqual(ownOrder("https://order.pizza.example/"), []);
  const checks = askMapsReadiness({ categories: salon, links: {}, placeActions: [] }).checks;
  assert.deepEqual(
    checks.filter((check) => ["message", "actions"].includes(check.key)).map((check) => check.ok),
    [false, false]
  );
  assert.ok(!askMapsReadiness({ categories: plumber }).checks.some((check) => check.key === "message"));

  assert.match(cleanGbpEdit({ field: "links", value: { whatsapp: "12" } }).error, /country code/);
  assert.match(cleanGbpEdit({ field: "bookingLink", value: { type: "X", uri: "https://a.example" } }).error, /kind/);
  const links = cleanGbpEdit({
    field: "links",
    value: { whatsapp: "+44 7700 900123", sms: "", menu: "https://a.example/m" }
  }).edit;
  assert.deepEqual(links.value, { whatsapp: "https://wa.me/447700900123", sms: null, menu: "https://a.example/m" });
  const linkPlan = gbpEditPlan(links, {
    attributes: [{ name: "attributes/url_text_messaging", valueType: "URL", uriValues: [{ uri: "sms:+1555" }] }]
  });
  assert.equal(linkPlan.mask, "attributes/url_whatsapp,attributes/url_text_messaging,attributes/url_menu");
  assert.equal(gbpEditSummary("links", linkPlan.before), "Text message: sms:+1555");
  assert.equal(linkPlan.after.attributes.length, 2);

  const calls = [];
  let actions = googleAdded;
  const google = {
    businessSiteListings: async () => ({ accessToken: "t", listings: [{ name: "locations/1", title: "Shop" }] }),
    listPlaceActionLinks: async () => actions,
    createPlaceActionLink: async (token, name, link) => {
      calls.push(["create", name, link.type, link.uri, link.preferred]);
      return { name: "locations/1/placeActionLinks/mine", ...link };
    },
    patchPlaceActionLink: async (token, name, link) => calls.push(["patch", name, link.uri, link.preferred]),
    deletePlaceActionLink: async (token, name) => calls.push(["delete", name])
  };
  const env = { WAITLIST_DB: createTestD1() };
  const edit = { field: "bookingLink", value: { type: "APPOINTMENT", uri: "https://shop.example/book" } };
  const [created] = await applyGbpEdit(
    env,
    "o@example.com",
    "shop.example",
    { edit, locations: ["locations/1"] },
    { google }
  );
  assert.equal(created.status, "applied");
  assert.deepEqual(calls[0], ["create", "locations/1", "APPOINTMENT", "https://shop.example/book", true]);
  await undoGbpEdit(env, "o@example.com", "shop.example", created.id, { google });
  assert.deepEqual(calls[1], ["delete", "locations/1/placeActionLinks/mine"]);

  actions = [
    ...googleAdded,
    {
      name: "locations/1/placeActionLinks/old",
      type: "APPOINTMENT",
      uri: "https://shop.example/old",
      preferred: false,
      fromGoogle: false,
      editable: true
    }
  ];
  const [patched] = await applyGbpEdit(
    env,
    "o@example.com",
    "shop.example",
    { edit, locations: ["locations/1"] },
    { google }
  );
  assert.deepEqual(calls[2], ["patch", "locations/1/placeActionLinks/old", "https://shop.example/book", true]);
  await undoGbpEdit(env, "o@example.com", "shop.example", patched.id, { google });
  assert.deepEqual(calls[3], ["patch", "locations/1/placeActionLinks/old", "https://shop.example/old", false]);
});

test("Business Profile additional categories: validation, plan keeps the primary, summary and undo", async () => {
  const { cleanGbpEdit, gbpEditPlan, gbpEditSummary } = await import("../shared/gbp-edits.js");
  const { applyGbpEdit, undoGbpEdit } = await import("../worker/lib/gbp-edits.js");
  const { createTestD1 } = await import("./support/d1.mjs");
  const cat = (id, displayName) => ({ name: `categories/gcid:${id}`, displayName });
  assert.match(cleanGbpEdit({ field: "additionalCategories", value: ["plumber"] }).error, /Google's list/);
  const ten = Array.from({ length: 10 }, (_, index) => cat(`c${index}x`, `C${index}`));
  assert.match(cleanGbpEdit({ field: "additionalCategories", value: ten }).error, /up to 9/);
  const edit = cleanGbpEdit({
    field: "additionalCategories",
    value: [cat("plumber", "Plumber"), cat("drainage_service", "Drainage service"), cat("drainage_service", "")]
  }).edit;
  assert.equal(edit.value.length, 2, "duplicates are dropped");
  const location = {
    name: "locations/1",
    title: "Pipes",
    categories: {
      primaryCategory: cat("plumber", "Plumber"),
      additionalCategories: [cat("water_heater_installation_service", "Water heater installation")]
    }
  };
  const plan = gbpEditPlan(edit, location);
  assert.equal(plan.mask, "categories");
  assert.deepEqual(plan.after.categories.primaryCategory, { name: "categories/gcid:plumber" });
  assert.deepEqual(
    plan.after.categories.additionalCategories.map((row) => row.name),
    ["categories/gcid:drainage_service"],
    "the primary is never also listed as additional"
  );
  assert.equal(gbpEditSummary("additionalCategories", plan.before), "Water heater installation");
  assert.equal(gbpEditSummary("additionalCategories", plan.after), "Drainage service");

  const calls = [];
  const google = {
    businessSiteListings: async () => ({ accessToken: "t", listings: [location] }),
    patchBusinessLocation: async (token, name, body, mask) => calls.push([name, mask, body])
  };
  const env = { WAITLIST_DB: createTestD1() };
  const [applied] = await applyGbpEdit(
    env,
    "o@example.com",
    "pipes.example",
    { edit: { field: "additionalCategories", value: edit.value }, locations: ["locations/1"] },
    { google }
  );
  assert.equal(applied.status, "applied");
  await undoGbpEdit(env, "o@example.com", "pipes.example", applied.id, { google });
  assert.deepEqual(calls[1], ["locations/1", "categories", { categories: location.categories }]);
});

test("review themes: tags are cleaned, shares compare you with rivals, and complaints far above rivals are flagged", async () => {
  const { cleanThemeReviews, parseThemeTags, themeProfile, compareThemes, reviewThemeFindings } =
    await import("../shared/review-themes.js");
  const { runReviewThemes, latestReviewThemes, ReviewThemesError } = await import("../worker/lib/review-themes.js");
  const { createTestD1 } = await import("./support/d1.mjs");
  const reviews = (prefix, count, stars = 4) =>
    Array.from({ length: count }, (_, index) => ({
      id: `${prefix}${index}`,
      stars,
      text: `Review number ${index} with enough words`
    }));
  assert.equal(cleanThemeReviews([{ id: "a", text: "ok" }, ...reviews("x", 3)], 10).length, 3, "too short is dropped");

  const ownList = reviews("o", 20);
  const rivalList = reviews("r", 20);
  const ids = new Set([...ownList, ...rivalList].map((row) => row.id));
  const payload = {
    reviews: [
      ...ownList.map((row, index) => ({
        id: row.id,
        themes:
          index < 5
            ? [
                { theme: "speed", polarity: "negative" },
                { theme: "speed", polarity: "positive" }
              ]
            : [{ theme: "staff", polarity: "positive" }]
      })),
      ...rivalList.map((row, index) => ({
        id: row.id,
        themes: index < 1 ? [{ theme: "speed", polarity: "negative" }] : []
      })),
      { id: "unknown", themes: [{ theme: "speed", polarity: "negative" }] },
      { id: "o0", themes: [{ theme: "made_up", polarity: "negative" }] }
    ]
  };
  const tags = parseThemeTags(payload, ids);
  assert.equal(tags.has("unknown"), false);
  assert.deepEqual(tags.get("o1"), [{ theme: "speed", polarity: "negative" }], "one tag per theme");
  const result = compareThemes([
    themeProfile({ name: "Pipes", own: true, reviews: ownList }, tags),
    themeProfile({ name: "Rapid", own: false, reviews: rivalList }, tags)
  ]);
  const speed = result.rows.find((row) => row.theme === "speed");
  assert.equal(speed.you.complaints, 20);
  assert.equal(speed.rivals.complaints, 5);
  const findings = reviewThemeFindings(result);
  assert.deepEqual(
    findings.map((row) => row.title),
    ["Reviewers complain about speed and wait time more than at nearby rivals"]
  );
  const alone = reviewThemeFindings(
    compareThemes([themeProfile({ name: "Pipes", own: true, reviews: ownList }, tags)])
  );
  assert.deepEqual(
    alone.map((row) => row.title),
    ["Reviewers often complain about speed and wait time"],
    "no rival claim without a rival average"
  );

  const google = {
    businessReviewTexts: async () => ({
      connected: true,
      business: "Pipes",
      reviews: ownList.map((row) => ({ ...row }))
    })
  };
  const calls = [];
  const fetcher = async (url, init) => {
    calls.push(url);
    if (url.includes("serper")) {
      return new Response(JSON.stringify({ reviews: rivalList.map((row) => ({ rating: 4, snippet: row.text })) }));
    }
    const body = JSON.parse(init.body);
    const sent = JSON.parse(body.messages[0].content.split("\n").at(-1));
    return new Response(
      JSON.stringify({
        content: [
          {
            type: "text",
            text: JSON.stringify({
              reviews: sent.map((row, index) => ({
                id: row.id,
                themes: row.id.startsWith("o") && index < 5 ? [{ theme: "speed", polarity: "negative" }] : []
              }))
            })
          }
        ]
      })
    );
  };
  const env = { WAITLIST_DB: createTestD1(), AI_VISIBILITY_ANTHROPIC_API_KEY: "k", SERPER_API_KEY: "s" };
  const report = { id: "rep", localRankGrid: { rivals: [{ name: "Rapid", cid: "123" }, { name: "No cid" }] } };
  await assert.rejects(
    runReviewThemes(
      env,
      { ownerEmail: "o@example.com", accessMode: "", host: "pipes.example", report },
      { fetcher, google }
    ),
    (error) => error instanceof ReviewThemesError && error.code === "PAID_FEATURE_LOCKED"
  );
  const founder = env;
  const run = await runReviewThemes(
    founder,
    { ownerEmail: "o@example.com", accessMode: "founder-override", host: "www.pipes.example", report },
    { fetcher, google, now: Date.parse("2026-12-07T10:00:00Z") }
  );
  assert.equal(run.you.reviews, 20);
  assert.equal(run.rivals.length, 1);
  assert.equal(calls.filter((url) => url.includes("serper")).length, 1);
  const latest = await latestReviewThemes(
    founder,
    "o@example.com",
    "pipes.example",
    Date.parse("2026-12-20T10:00:00Z")
  );
  assert.equal(latest.stale, true);
  const before = calls.length;
  const thin = {
    businessReviewTexts: async () => ({ connected: true, business: "Pipes", reviews: ownList.slice(0, 4) })
  };
  await assert.rejects(
    runReviewThemes(
      founder,
      { ownerEmail: "o@example.com", accessMode: "founder-override", host: "pipes.example", report },
      { fetcher, google: thin }
    ),
    (error) => error.code === "TOO_FEW_REVIEWS"
  );
  assert.equal(calls.length, before, "no rival lookups or model call when there are too few own reviews");
});

test("LocalBusiness markup whose phone or address disagrees with the business is flagged with the right values", async () => {
  const { localBusinessSchema } = await import("../shared/local-depth.js");
  const { buildLocalSeoAudit, schemaAddressDiffers, schemaPhoneDiffers } = await import("../shared/local-seo-audit.js");
  const business = { businessName: "Park Dental", phone: "0113 496 0000", address: "12 Park Row, Leeds LS1 5HD" };
  const page = (node) => ({
    url: "https://dental.example/contact",
    localSchema: localBusinessSchema([{ types: ["dentist"], node }]),
    rendered: { schemaTypes: ["Dentist"], bodyText: "Park Dental, 12 Park Row, Leeds LS1 5HD. Call 0113 496 0000." }
  });
  const audit = (node) => buildLocalSeoAudit({ url: "https://dental.example/", pages: [page(node)] }, business);
  const stale = await audit({
    telephone: "+44 113 496 0999",
    address: { streetAddress: "14 Park Row", addressLocality: "Leeds", postalCode: "LS1 5HD" }
  });
  const repair = stale.repairOpportunities.find((row) => row.title.startsWith("Your LocalBusiness markup"));
  assert.ok(repair, "the stale markup is a repair");
  assert.equal(repair.pageUrl, "https://dental.example/contact");
  assert.match(repair.proof, /\+44 113 496 0999.*0113 496 0000/);
  assert.match(repair.proof, /14 Park Row/);
  assert.deepEqual(JSON.parse(repair.snippet), { telephone: business.phone, address: business.address });

  const same = await audit({
    telephone: "+44 113 496 0000",
    address: { streetAddress: "12 Park Row", postalCode: "ls15hd" }
  });
  assert.equal(
    same.repairOpportunities.some((row) => row.title.startsWith("Your LocalBusiness markup")),
    false,
    "the same phone in international format and the same postcode without a space are not a mismatch"
  );
  assert.equal(schemaPhoneDiffers("", business.phone), false);
  assert.equal(schemaAddressDiffers({ streetAddress: "Park Row" }, business.address), false);
  assert.equal(schemaAddressDiffers({ postalCode: "LS2 7AA" }, business.address), true);
});

test("a branch page's own phone and address in its LocalBusiness markup is not flagged, but a stale sitewide one is", async () => {
  const { localBusinessSchema } = await import("../shared/local-depth.js");
  const { buildLocalSeoAudit } = await import("../shared/local-seo-audit.js");
  const business = { businessName: "Smile Dental", phone: "0113 496 0000", address: "12 Park Row, Leeds LS1 5HD" };
  const footer = "Head office: 12 Park Row, Leeds LS1 5HD. Call 0113 496 0000.";
  const page = (path, text, node) => ({
    url: `https://smile.example${path}`,
    ...(node ? { localSchema: localBusinessSchema([{ types: ["dentist"], node }]) } : {}),
    rendered: { schemaTypes: node ? ["Dentist"] : [], bodyText: `${text} ${footer}` }
  });
  const york = {
    name: "Smile Dental York",
    telephone: "+44 1904 496123",
    address: { streetAddress: "3 Coney Street", addressLocality: "York", postalCode: "YO1 9QL" }
  };
  const branches = await buildLocalSeoAudit(
    {
      url: "https://smile.example/",
      pages: [
        page("/", "Smile Dental in Leeds and York.", null),
        page("/locations/york", "Smile Dental York, 3 Coney Street, York YO1 9QL, 01904 496 123", york)
      ]
    },
    business
  );
  assert.deepEqual(branches.siteChecks.schema.napMismatches, [], "the York page states its own details");

  const oldFooter = "Call 0113 496 0999.";
  const stale = await buildLocalSeoAudit(
    {
      url: "https://smile.example/",
      pages: ["/", "/about", "/contact"].map((path) => ({
        ...page(path, oldFooter, { telephone: "0113 496 0999" }),
        rendered: { schemaTypes: ["Dentist"], bodyText: `${oldFooter} 12 Park Row, Leeds LS1 5HD` }
      }))
    },
    business
  );
  assert.equal(stale.siteChecks.schema.napMismatches.length, 3, "an old number on every page is still stale");

  const allBranches = `${footer} York: 3 Coney Street, York YO1 9QL, 01904 496 123.`;
  const footerPage = (path, text, node) => ({
    ...page(path, text, node),
    rendered: { schemaTypes: node ? ["Dentist"] : [], bodyText: `${text} ${allBranches}` }
  });
  const unnamed = { telephone: york.telephone, address: york.address };
  const footerSite = await buildLocalSeoAudit(
    {
      url: "https://smile.example/",
      pages: [
        footerPage("/", "Smile Dental in Leeds and York.", null),
        footerPage("/about", "About Smile Dental.", null),
        footerPage("/locations/york", "Book in York.", unnamed)
      ]
    },
    business
  );
  assert.deepEqual(
    footerSite.siteChecks.schema.napMismatches,
    [],
    "a footer that lists every branch, head office included, keeps the York page's own markup"
  );
  const headOffice = {
    name: "Smile Dental",
    telephone: business.phone,
    address: { streetAddress: "12 Park Row", postalCode: "LS1 5HD" }
  };
  const named = await buildLocalSeoAudit(
    {
      url: "https://smile.example/",
      pages: [
        page("/", "Welcome.", headOffice),
        page("/locations/york", "Book now in York: 3 Coney Street, York YO1 9QL, 01904 496 123.", york)
      ]
    },
    business
  );
  assert.deepEqual(named.siteChecks.schema.napMismatches, [], "a node named for the branch is that branch");

  const oldMarkup = { telephone: "+44 113 496 1111", address: { streetAddress: "4 Old Road", postalCode: "LS2 7AA" } };
  for (const name of ["Smile Dental Ltd", "Smile Dental Leeds", "Smile Dental & Hygiene"]) {
    const single = await buildLocalSeoAudit(
      {
        url: "https://smile.example/",
        pages: ["/", "/about", "/contact"].map((path) => page(path, "Welcome.", { ...oldMarkup, name }))
      },
      business
    );
    assert.equal(
      single.siteChecks.schema.napMismatches.length,
      3,
      `"${name}" on a one-location site is still checked, so its stale markup is flagged`
    );
  }

  const current = { telephone: business.phone, address: { streetAddress: "12 Park Row", postalCode: "LS1 5HD" } };
  const contactOnly = await buildLocalSeoAudit(
    {
      url: "https://smile.example/",
      pages: [
        page("/", "Welcome.", { ...current, name: "Smile Dental Ltd" }),
        page("/about", "About us.", { ...current, name: "Smile Dental Ltd" }),
        page("/contact", "Get in touch.", { ...oldMarkup, name: "Smile Dental Ltd" })
      ]
    },
    business
  );
  assert.equal(contactOnly.siteChecks.schema.napMismatches.length, 1, "stale markup left only on /contact is flagged");
  assert.match(contactOnly.siteChecks.schema.napMismatches[0].url, /\/contact$/);

  const twoPhones = await buildLocalSeoAudit(
    {
      url: "https://smile.example/",
      pages: ["/", "/contact"].map((path) =>
        page(path, "Welcome.", { ...oldMarkup, name: "Smile Dental Ltd", telephone: ["0113 496 1111", "07700 900123"] })
      )
    },
    business
  );
  assert.equal(twoPhones.siteChecks.schema.napMismatches.length, 2, "a landline and a mobile are not two locations");

  const bothNodes = await buildLocalSeoAudit(
    {
      url: "https://smile.example/",
      pages: ["/", "/contact"].map((path) => ({
        url: `https://smile.example${path}`,
        localSchema: localBusinessSchema([
          { types: ["dentist"], node: { ...oldMarkup, name: "Smile Dental Leeds" } },
          { types: ["organization", "dentist"], node: { ...oldMarkup, name: "Smile Dental" } }
        ]),
        rendered: { schemaTypes: ["Dentist"], bodyText: `Welcome. ${footer}` }
      }))
    },
    business
  );
  assert.equal(
    bothNodes.siteChecks.schema.napMismatches.length,
    2,
    "a branch-style name beside the plain brand node, both stale, is still one location"
  );

  const twoBranches = await buildLocalSeoAudit(
    {
      url: "https://smile.example/",
      pages: [
        page("/locations/leeds", "Book now.", { ...current, name: "Smile Dental Leeds" }),
        page("/locations/york", "Book now in York: 3 Coney Street, York YO1 9QL, 01904 496 123.", york)
      ]
    },
    business
  );
  assert.deepEqual(twoBranches.siteChecks.schema.napMismatches, [], "two branch-named nodes are two locations");

  const plugin = { ...headOffice };
  const staleBranch = { ...oldMarkup, name: "Smile Dental Leeds" };
  const stalePage = (path, nodes) => ({
    url: `https://smile.example${path}`,
    localSchema: localBusinessSchema(nodes.map((node) => ({ types: ["dentist"], node }))),
    rendered: { schemaTypes: ["Dentist"], bodyText: `Get in touch. ${footer}` }
  });
  const pluginPlusStale = await buildLocalSeoAudit(
    {
      url: "https://smile.example/",
      pages: [stalePage("/", [plugin]), stalePage("/about", [plugin]), stalePage("/contact", [staleBranch])]
    },
    business
  );
  assert.deepEqual(
    pluginPlusStale.siteChecks.schema.napMismatches.map((row) => new URL(row.url).pathname),
    ["/contact"],
    "a branch-named node whose phone and address are nowhere on its page is checked like any other"
  );
  const bothOnContact = await buildLocalSeoAudit(
    {
      url: "https://smile.example/",
      pages: [stalePage("/", [plugin]), stalePage("/contact", [plugin, staleBranch])]
    },
    business
  );
  assert.equal(bothOnContact.siteChecks.schema.napMismatches.length, 1, "the same when both nodes are on /contact");
  const realBranch = await buildLocalSeoAudit(
    {
      url: "https://smile.example/",
      pages: [stalePage("/", [plugin]), page("/contact", "York: 3 Coney Street, York YO1 9QL, 01904 496 123.", york)]
    },
    business
  );
  assert.deepEqual(
    realBranch.siteChecks.schema.napMismatches,
    [],
    "a branch whose own details are on the page is left alone"
  );
});

test("department phones and partner businesses in LocalBusiness markup are not compared with the business's NAP", async () => {
  const { schemaNodes } = await import("../shared/aeo-signals.js");
  const { localBusinessSchema } = await import("../shared/local-depth.js");
  const { buildLocalSeoAudit } = await import("../shared/local-seo-audit.js");
  const business = {
    businessName: "Dave's Department Store",
    phone: "+1 408-871-7984",
    address: "1600 Saratoga Ave, San Jose, CA 95129"
  };
  const markup = JSON.stringify({
    "@context": "https://schema.org",
    "@type": "Store",
    name: "Dave's Department Store",
    telephone: "+14088717984",
    address: {
      "@type": "PostalAddress",
      streetAddress: "1600 Saratoga Ave",
      addressLocality: "San Jose",
      addressRegion: "CA",
      postalCode: "95129",
      addressCountry: "US"
    },
    department: [
      {
        "@type": "Pharmacy",
        name: "Dave's Pharmacy",
        telephone: "+14088719385",
        address: { "@type": "PostalAddress", streetAddress: "1600 Saratoga Ave", postalCode: "95129" }
      }
    ],
    member: [{ "@type": "AutoRepair", name: "Partner Garage", telephone: "+14085550100" }]
  });
  const schema = localBusinessSchema(schemaNodes([markup]));
  assert.deepEqual(schema.telephones, ["+14088717984"], "only the top-level business's phone is its NAP");
  const audit = await buildLocalSeoAudit(
    {
      url: "https://dave.example/",
      pages: ["/", "/pharmacy", "/contact"].map((path) => ({
        url: `https://dave.example${path}`,
        localSchema: schema,
        rendered: { schemaTypes: ["Store"], bodyText: "Welcome to Dave's." }
      }))
    },
    business
  );
  assert.deepEqual(audit.siteChecks.schema.napMismatches, [], "a department's own number is not a wrong phone");

  const stale = localBusinessSchema(
    schemaNodes([markup.replace('"telephone":"+14088717984"', '"telephone":"+14085551111"')])
  );
  const staleAudit = await buildLocalSeoAudit(
    {
      url: "https://dave.example/",
      pages: [
        { url: "https://dave.example/", localSchema: stale, rendered: { schemaTypes: ["Store"], bodyText: "Hi." } }
      ]
    },
    business
  );
  assert.equal(
    staleAudit.siteChecks.schema.napMismatches[0]?.phone?.markup,
    "+14085551111",
    "the top node is still checked"
  );
});

test("LocalBusiness nested under about, publisher, provider, subOrganization or department counts as found and is checked", async () => {
  const { schemaNodes } = await import("../shared/aeo-signals.js");
  const { localBusinessSchema } = await import("../shared/local-depth.js");
  const { buildLocalSeoAudit } = await import("../shared/local-seo-audit.js");
  const business = { businessName: "Acme Plumbing", phone: "0113 496 0000", address: "12 Park Row, Leeds LS1 5HD" };
  const plumber = (telephone, streetAddress, postalCode) => ({
    "@type": "Plumber",
    name: "Acme Plumbing",
    telephone,
    address: { "@type": "PostalAddress", streetAddress, postalCode }
  });
  const layouts = {
    about: (node) => ({ "@type": "ContactPage", about: node }),
    publisher: (node) => ({ "@type": "WebSite", publisher: node }),
    provider: (node) => ({ "@type": "Service", provider: node }),
    subOrganization: (node) => ({ "@type": "Organization", name: "Acme Group", subOrganization: node }),
    department: (node) => ({ "@type": "Organization", name: "Acme Group", department: [node] })
  };
  const run = (markup) =>
    buildLocalSeoAudit(
      {
        url: "https://acme.example/",
        pages: ["/", "/contact"].map((path) => ({
          url: `https://acme.example${path}`,
          localSchema: localBusinessSchema(schemaNodes([JSON.stringify(markup)])),
          rendered: {
            schemaTypes: [markup["@type"]],
            bodyText: "Acme Plumbing, 12 Park Row, Leeds LS1 5HD. Call 0113 496 0000. Emergency plumber in Leeds."
          }
        }))
      },
      business
    );
  for (const [key, wrap] of Object.entries(layouts)) {
    const right = await run(wrap(plumber("0113 496 0000", "12 Park Row", "LS1 5HD")));
    assert.equal(right.siteChecks.schema.found, true, `${key}: nested LocalBusiness is found`);
    assert.ok(
      !right.repairOpportunities.some((row) => row.title === "LocalBusiness schema is missing"),
      `${key}: no missing warning`
    );
    const stale = await run(wrap(plumber("0113 496 1111", "4 Old Road", "LS2 7AA")));
    assert.equal(stale.siteChecks.schema.found, true, key);
    assert.equal(stale.siteChecks.schema.napMismatches.length, 2, `${key}: its stale phone and address are checked`);
  }
});

test("real branches are left alone when their details are on any crawled page, stale ones are flagged", async () => {
  const { schemaNodes } = await import("../shared/aeo-signals.js");
  const { localBusinessSchema } = await import("../shared/local-depth.js");
  const { buildLocalSeoAudit } = await import("../shared/local-seo-audit.js");
  const business = { businessName: "Acme Plumbing", phone: "0113 496 0000", address: "12 Park Row, Leeds LS1 5HD" };
  const node = (name, telephone, streetAddress, postalCode) => ({
    "@type": "Plumber",
    name,
    telephone,
    address: { "@type": "PostalAddress", streetAddress, postalCode }
  });
  const hq = node("Acme Plumbing", "0113 496 0000", "12 Park Row", "LS1 5HD");
  const york = node("Acme Plumbing York", "01904 496 123", "3 Coney Street", "YO1 9QL");
  const bradford = node("Acme Plumbing Bradford", "01274 496 456", "8 Ivegate", "BD1 1SQ");
  const graph = (...nodes) => localBusinessSchema(schemaNodes([JSON.stringify({ "@graph": nodes })]));
  const page = (path, bodyText, localSchema, phoneHrefs = []) => ({
    url: `https://acme.example${path}`,
    ...(localSchema ? { localSchema } : {}),
    rendered: { schemaTypes: localSchema ? ["Plumber"] : [], bodyText, phoneHrefs }
  });
  const site = (pages) => buildLocalSeoAudit({ url: "https://acme.example/", pages }, business);
  const homeText =
    "Acme Plumbing. Head office 12 Park Row, Leeds LS1 5HD, 0113 496 0000. See our York and Bradford branches.";
  const yorkText = "Acme Plumbing York, 3 Coney Street, York YO1 9QL. Call 01904 496 123.";
  const bradfordText = "Acme Plumbing Bradford, 8 Ivegate, Bradford BD1 1SQ. Call 01274 496 456.";
  const all = graph(hq, york, bradford);

  const homeGraph = await site([
    page("/", homeText, all),
    page("/york", yorkText, graph(york)),
    page("/bradford", bradfordText, graph(bradford))
  ]);
  assert.deepEqual(homeGraph.siteChecks.schema.napMismatches, [], "a home page graph of every branch");

  const sitewide = await site(
    ["/", "/york", "/bradford", "/about", "/services", "/contact"].map((path) =>
      page(path, path === "/york" ? yorkText : path === "/bradford" ? bradfordText : homeText, all)
    )
  );
  assert.deepEqual(sitewide.siteChecks.schema.napMismatches, [], "the same graph on every page");

  const telOnly = await site([
    page("/", homeText, graph(hq)),
    page("/york", "Acme Plumbing York, 3 Coney Street, York YO1 9QL. Call us.", graph(york), ["+441904496123"])
  ]);
  assert.deepEqual(telOnly.siteChecks.schema.napMismatches, [], "a phone shown only as a Call us button");

  const spaced = await site([
    page("/", homeText, graph(hq)),
    page("/york", "Acme Plumbing York, 3 Coney Street, York YO1 9QL. Call 019 0449 6123.", graph(york))
  ]);
  assert.deepEqual(spaced.siteChecks.schema.napMismatches, [], "a phone spaced differently in the text");

  const ghost = node("Acme Plumbing Leeds", "0113 496 1111", "4 Old Road", "LS2 7AA");
  const stale = await site([
    page("/", homeText, graph(hq)),
    page("/about", homeText, graph(hq)),
    page("/contact", homeText, graph(ghost))
  ]);
  assert.deepEqual(
    stale.siteChecks.schema.napMismatches.map((row) => new URL(row.url).pathname),
    ["/contact"],
    "a branch-named node whose details appear on no page is still flagged"
  );
});

test("a moving notice that names the old address doesn't hide stale markup", async () => {
  const { localBusinessSchema } = await import("../shared/local-depth.js");
  const { buildLocalSeoAudit } = await import("../shared/local-seo-audit.js");
  const business = { businessName: "Acme Plumbing", phone: "0113 496 0000", address: "12 Park Row, Leeds LS1 5HD" };
  const stale = (name, telephone = business.phone) =>
    localBusinessSchema([
      {
        types: ["plumber"],
        node: { name, telephone, address: { streetAddress: "4 Old Road", postalCode: "LS2 7AA" } }
      }
    ]);
  const footer = "Acme Plumbing, 12 Park Row, Leeds LS1 5HD. Call 0113 496 0000.";
  const paths = ["/", "/services", "/about", "/contact", "/boilers", "/blog"];
  const run = (notice, schema) =>
    buildLocalSeoAudit(
      {
        url: "https://acme.example/",
        pages: paths.map((path) => ({
          url: `https://acme.example${path}`,
          localSchema: schema,
          rendered: {
            schemaTypes: ["Plumber"],
            bodyText: `${path === "/about" ? notice : "Plumbers in Leeds."} ${footer}`
          }
        }))
      },
      business
    ).then((audit) => audit.siteChecks.schema.napMismatches.length);
  const leeds = stale("Acme Plumbing Leeds");
  assert.equal(await run("Family run since 1990.", leeds), 6, "no notice");
  assert.equal(
    await run("We've moved from 4 Old Road, Leeds LS2 7AA to 12 Park Row, Leeds LS1 5HD.", leeds),
    6,
    "a moving notice"
  );
  assert.equal(
    await run(
      "Our old number 0113 496 1111 no longer works. We left 4 Old Road, Leeds LS2 7AA in 2025.",
      stale("Acme Plumbing Leeds", "0113 496 1111")
    ),
    6,
    "an old number and address named as old"
  );
  assert.equal(await run("In 2025 we left 4 Old Road, Leeds LS2 7AA.", leeds), 6, "a short history line");
  assert.equal(await run("Nous avons déménagé du 4 Old Road, Leeds LS2 7AA.", leeds), 6, "a moving notice in French");
});

test("moving notices hide the old address whatever their layout, branch cards next to moving words stay", async () => {
  const { schemaNodes } = await import("../shared/aeo-signals.js");
  const { localBusinessSchema } = await import("../shared/local-depth.js");
  const { buildLocalSeoAudit } = await import("../shared/local-seo-audit.js");
  const business = { businessName: "Acme Plumbing", phone: "0113 496 0000", address: "12 Park Row, Leeds LS1 5HD" };
  const node = (name, telephone, streetAddress, postalCode, type = "Plumber") => ({
    "@type": type,
    name,
    telephone,
    address: { "@type": "PostalAddress", streetAddress, postalCode }
  });
  const graph = (...nodes) => localBusinessSchema(schemaNodes([JSON.stringify({ "@graph": nodes })]));
  const lines = (...blocks) => ({
    bodyText: blocks.join(" ")
  });
  const footer = "Acme Plumbing, 12 Park Row, Leeds LS1 5HD. Call 0113 496 0000.";
  const paths = ["/", "/services", "/about", "/contact", "/boilers", "/blog"];
  const run = (
    notice,
    { schema = graph(node("Acme Plumbing Leeds", "0113 496 0000", "4 Old Road", "LS2 7AA")), phoneHrefs = [] } = {}
  ) =>
    buildLocalSeoAudit(
      {
        url: "https://acme.example/",
        pages: paths.map((path) => ({
          url: `https://acme.example${path}`,
          localSchema: schema,
          rendered: {
            schemaTypes: ["Plumber"],
            ...lines(...(path === "/about" ? notice : ["Plumbers in Leeds."]), footer),
            ...(path === "/about" ? { phoneHrefs } : {})
          }
        }))
      },
      business
    ).then((audit) => audit.siteChecks.schema.napMismatches.length);
  const notices = {
    Z4: ["We have moved! From 4 Old Road, Leeds LS2 7AA to 12 Park Row, Leeds LS1 5HD."],
    H1: ["We've moved!", "Old address: 4 Old Road, Leeds LS2 7AA.", "New address: 12 Park Row, Leeds LS1 5HD."],
    H2: [
      "New premises! From 1 March you will find us at 12 Park Row, Leeds LS1 5HD instead of 4 Old Road, Leeds LS2 7AA."
    ],
    H3: ["New address", "Old address\t4 Old Road, Leeds LS2 7AA.", "New address\t12 Park Row, Leeds LS1 5HD."],
    H4: ["Our new home! Goodbye 4 Old Road, Leeds LS2 7AA. Hello 12 Park Row, Leeds LS1 5HD."]
  };
  for (const [key, notice] of Object.entries(notices)) assert.equal(await run(notice), 6, key);
  assert.equal(await run(["Family run since 1990."]), 6, "no notice");

  const york = node("Acme Plumbing York", "01904 000111", "1 Stonegate", "YO1 8AA");
  const bradford = node("Acme Plumbing Bradford", "01274 000222", "9 Market Street", "BD1 1AA");
  const oldPhone = {
    schema: graph(node("Acme Plumbing Leeds", "0113 496 1111", "12 Park Row", "LS1 5HD"), york, bradford)
  };
  assert.equal(await run(["Our old number 0113 496 1111 no longer works."], oldPhone), 6, "H5c");
  assert.equal(
    await run(["Our old number 0113 496 1111 no longer works."], { ...oldPhone, phoneHrefs: ["+441134961111"] }),
    6,
    "H5: a tel: link to the old number"
  );

  const branches = (type, brand, yorkText, bradfordText) => {
    const hq = node(brand, "0113 496 0000", "12 Park Row", "LS1 5HD", type);
    const y = node(`${brand} York`, "01904 000111", "1 Stonegate", "YO1 8AA", type);
    const b = node(`${brand} Bradford`, "01274 000222", "9 Market Street", "BD1 1AA", type);
    const page = (path, schema, blocks) => ({
      url: `https://acme.example${path}`,
      localSchema: schema,
      rendered: { schemaTypes: [type], ...lines(...blocks, `${brand}, 12 Park Row, Leeds LS1 5HD. 0113 496 0000`) }
    });
    return buildLocalSeoAudit(
      {
        url: "https://acme.example/",
        pages: [
          page("/", graph(hq, y, b), ["Welcome."]),
          page("/about", graph(hq), ["Family firm since 1990."]),
          page("/york", graph(y), yorkText),
          page("/bradford", graph(b), bradfordText)
        ]
      },
      { ...business, businessName: brand }
    ).then((audit) => audit.siteChecks.schema.napMismatches.length);
  };
  const bradfordCard = ["Acme Plumbing Bradford", "9 Market Street, Bradford BD1 1AA", "01274 000222"];
  assert.equal(
    await branches(
      "Plumber",
      "Acme Plumbing",
      ["York branch: Tel 01904 000111. In 2021 we moved to 1 Stonegate, York YO1 8AA."],
      bradfordCard
    ),
    0,
    "M1: a branch that says where it moved to"
  );
  assert.equal(
    await branches(
      "MovingCompany",
      "Acme Removals",
      [
        "Acme Removals York",
        "1 Stonegate, York YO1 8AA",
        "01904 000111",
        "We have moved over 5,000 families since 1990."
      ],
      [
        "Acme Removals Bradford",
        "9 Market Street, Bradford BD1 1AA",
        "01274 000222",
        "Office relocations and house moves."
      ]
    ),
    0,
    "M3: a removals firm's branch cards"
  );

  const more = {
    U1: ["Acme Plumbing is moving! From 4 Old Road, Leeds LS2 7AA to 12 Park Row, Leeds LS1 5HD."],
    U2: ["Change of address", "4 Old Road, Leeds LS2 7AA is now 12 Park Row, Leeds LS1 5HD."],
    U3: ["Our Leeds office is relocating from 4 Old Road, Leeds LS2 7AA to 12 Park Row, Leeds LS1 5HD on 1 March."],
    U4: ["Relocation notice", "Moving from 4 Old Road, Leeds LS2 7AA to 12 Park Row, Leeds LS1 5HD."],
    U5: ["Our new address is 12 Park Row, Leeds LS1 5HD (we were at 4 Old Road, Leeds LS2 7AA)."],
    U6: [
      "We've moved!",
      "Thank you to all our customers.",
      "Thirty years on, we needed more space.",
      "From 4 Old Road, Leeds LS2 7AA to 12 Park Row, Leeds LS1 5HD."
    ]
  };
  for (const [key, notice] of Object.entries(more)) assert.equal(await run(notice), 6, key);

  const yorkCard = (...blocks) => ["Acme Plumbing York", "1 Stonegate, York YO1 8AA", ...blocks];
  const copy = {
    N1: [
      "Our new office is now open",
      "Find us two minutes' walk from York station at 1 Stonegate, York YO1 8AA.",
      "Tel 01904 000111"
    ],
    N3: yorkCard("Say goodbye to blocked drains - call 01904 000111"),
    N4: yorkCard("Rather than wait for a callback, ring our York team on 01904 000111."),
    N5: yorkCard("Boiler service was: £120, now £90 - book on 01904 000111")
  };
  for (const [key, blocks] of Object.entries(copy))
    assert.equal(await branches("Plumber", "Acme Plumbing", blocks, bradfordCard), 0, key);
  assert.equal(
    await branches(
      "MovingCompany",
      "Acme Removals",
      ["Moving to a new home?", "Get a free quote from our York team at 1 Stonegate, York YO1 8AA, on 01904 000111"],
      ["Acme Removals Bradford", "9 Market Street, Bradford BD1 1AA", "01274 000222"]
    ),
    0,
    "N2: a removals firm's quote line"
  );
});

test("department, member, offer and review nodes under an Organization are not checked as the business", async () => {
  const { schemaNodes } = await import("../shared/aeo-signals.js");
  const { localBusinessSchema } = await import("../shared/local-depth.js");
  const { buildLocalSeoAudit } = await import("../shared/local-seo-audit.js");
  const business = { businessName: "Acme Motors", phone: "0113 496 0000", address: "12 Park Row, Leeds LS1 5HD" };
  const dealer = (name, telephone, streetAddress, postalCode) => ({
    "@type": "AutoDealer",
    name,
    ...(telephone ? { telephone } : {}),
    ...(streetAddress ? { address: { "@type": "PostalAddress", streetAddress, postalCode } } : {})
  });
  const text = "Acme Motors, 12 Park Row, Leeds LS1 5HD. Call 0113 496 0000. New and used cars in Leeds.";
  const run = async (markup, bodyText = text, paths = ["/", "/service", "/contact"]) => {
    const localSchema = localBusinessSchema(schemaNodes([JSON.stringify(markup)]));
    const audit = await buildLocalSeoAudit(
      {
        url: "https://acme.example/",
        pages: paths.map((path) => ({
          url: `https://acme.example${path}`,
          ...(localSchema ? { localSchema } : {}),
          rendered: {
            schemaTypes: [markup["@type"]],
            bodyText: typeof bodyText === "function" ? bodyText(path) : bodyText
          }
        }))
      },
      business
    );
    return audit.siteChecks.schema;
  };
  const org = (extra) => ({ "@type": "Organization", name: "Acme Motors", ...extra });
  const service = dealer("Acme Motors Service", "0113 496 0700");

  const departments = await run(
    org({ department: [dealer("Acme Motors Sales", "0113 496 0000", "12 Park Row", "LS1 5HD"), service] })
  );
  assert.deepEqual(departments.napMismatches, [], "a service desk beside the sales department");
  const mainPhone = await run(org({ telephone: "0113 496 0000", department: service }));
  assert.deepEqual(mainPhone.napMismatches, [], "a service desk under an Organization with the main phone");

  const york = dealer("York", "01904 496 123", "3 Coney Street", "YO1 9QL");
  const bradford = dealer("Bradford", "01274 496 456", "8 Ivegate", "BD1 1SQ");
  const branches = await run(
    org({ telephone: "0113 496 0000", subOrganization: [york, bradford] }),
    (path) =>
      path === "/york"
        ? "York branch, 3 Coney Street, York YO1 9QL, 01904 496 123."
        : path === "/bradford"
          ? "Bradford branch, 8 Ivegate, Bradford BD1 1SQ, 01274 496 456."
          : text,
    ["/", "/york", "/bradford", "/about", "/contact", "/finance"]
  );
  assert.deepEqual(branches.napMismatches, [], "subOrganization branches on every page");
  const branchesNoHq = await run(org({ subOrganization: [york, bradford] }), (path) =>
    path === "/service"
      ? "York 3 Coney Street, York YO1 9QL, 01904 496 123. Bradford 8 Ivegate BD1 1SQ, 01274 496 456."
      : text
  );
  assert.deepEqual(branchesNoHq.napMismatches, [], "branches whose details are on a crawled page");

  const partner = dealer("Partner Garage", "0113 496 9999", "4 Old Road", "LS2 7AA");
  assert.deepEqual((await run(org({ member: partner }))).napMismatches, [], "a member partner business");
  assert.deepEqual(
    (await run(org({ makesOffer: { "@type": "Offer", offeredBy: partner } }))).napMismatches,
    [],
    "a partner offering through makesOffer"
  );
  const review = {
    "@type": "BlogPosting",
    headline: "Our tyre supplier",
    review: { "@type": "Review", itemReviewed: partner, reviewRating: { "@type": "Rating", ratingValue: 5 } }
  };
  assert.deepEqual((await run(review)).napMismatches, [], "a reviewed supplier's shop");

  const partnersOnly = await run({
    "@type": "ItemList",
    itemListElement: [{ "@type": "ListItem", position: 1, item: partner }]
  });
  assert.equal(partnersOnly.found, false, "a list of partners is not the business's own markup");
  const locator = await run({
    "@type": "ItemList",
    itemListElement: ["Leeds", "York", "Bradford"].map((place, index) => ({
      "@type": "ListItem",
      position: index + 1,
      item: dealer(`Acme Motors ${place}`, `0113 496 000${index}`)
    }))
  });
  assert.equal(locator.found, true, "a store locator list of the brand's own locations is its markup");
  assert.deepEqual(locator.napMismatches, [], "and its entries are not checked as one business");

  const staleUnit = await run(
    org({ subOrganization: dealer("Acme Motors", "0113 496 1111", "4 Old Road", "LS2 7AA") })
  );
  assert.equal(staleUnit.found, true);
  assert.equal(staleUnit.napMismatches.length, 3, "a single stale subOrganization node is still checked");
  const staleDepartment = await run(
    org({ department: dealer("Acme Motors", "0113 496 1111", "4 Old Road", "LS2 7AA") })
  );
  assert.equal(staleDepartment.napMismatches.length, 3, "a single stale department node is still checked");
});

test("page text puts a space between blocks, so one card's text never runs into the next", async () => {
  const { extractStaticFacts } = await import("../shared/audit-engine.js");
  const facts = extractStaticFacts(
    "<html><body><div><p>Acme York</p><p>1 Stonegate,  York</p></div><p>We have moved over 5,000 families.</p></body></html>",
    "https://acme.example/york"
  );
  assert.equal(facts.bodyText, "Acme York 1 Stonegate, York We have moved over 5,000 families.");
});

test("only a list of the brand's own locations counts, however the owner typed the brand", async () => {
  const { schemaNodes } = await import("../shared/aeo-signals.js");
  const { localBusinessSchema } = await import("../shared/local-depth.js");
  const { buildLocalSeoAudit } = await import("../shared/local-seo-audit.js");
  const shop = (name, telephone, streetAddress, postalCode) => ({
    "@type": "Plumber",
    name,
    telephone,
    address: { "@type": "PostalAddress", streetAddress, postalCode }
  });
  const list = (...items) => ({
    "@type": "ItemList",
    itemListElement: items.map((item, index) => ({ "@type": "ListItem", position: index + 1, item }))
  });
  const leeds = (name = "Acme Plumbing Leeds") => shop(name, "+44 113 496 0000", "12 Park Row", "LS1 5HD");
  const york = (name = "Acme Plumbing York") => shop(name, "+44 1904 000111", "1 Stonegate", "YO1 8AA");
  const footer = "12 Park Row, Leeds LS1 5HD. 0113 496 0000";
  const yorkText =
    "York branch: 1 Stonegate, York YO1 8AA. Tel 01904 000111. Bradford branch: 9 Market Street, Bradford BD1 1AA. Tel 01274 000222";
  const run = async (markup, businessName = "Acme Plumbing", listOn = "/contact") => {
    const audit = await buildLocalSeoAudit(
      {
        url: "https://acme.example/",
        pages: ["/", "/contact", "/york"].map((path) => {
          const localSchema = path === listOn ? localBusinessSchema(schemaNodes([JSON.stringify(markup)])) : null;
          return {
            url: `https://acme.example${path}`,
            ...(localSchema ? { localSchema } : {}),
            rendered: {
              schemaTypes: localSchema ? [markup["@type"]] : [],
              bodyText: `${path === "/york" ? yorkText : "Welcome."} ${footer}`
            }
          };
        })
      },
      { businessName, phone: "0113 496 0000", address: "12 Park Row, Leeds LS1 5HD" }
    );
    return audit.siteChecks.schema;
  };

  const partners = list(
    shop("Acme Plumbing Supplies Ltd", "+44 113 222 3333", "8 Kirkstall Road", "LS3 1AB"),
    shop("Acme Plumbing & Heating Merchants", "+44 1904 222 444", "2 Foss Islands Road", "YO31 7UL")
  );
  assert.equal((await run(partners)).found, false, "P1: a partner list whose names start like the brand");
  const apex = list(
    shop("Apex Glazing", "+44 113 222 3333", "8 Kirkstall Road", "LS3 1AB"),
    shop("Apex Scaffolding Ltd", "+44 1904 222 444", "2 Foss Islands Road", "YO31 7UL")
  );
  assert.equal((await run(apex, "Apex")).found, false, "P1b: a short brand");
  const reviewed = {
    "@type": "Review",
    reviewRating: { "@type": "Rating", ratingValue: 5 },
    itemReviewed: shop("Acme Plumbing", "+44 113 496 1111", "4 Old Road", "LS2 7AA")
  };
  assert.equal((await run(reviewed)).found, false, "P6: the business inside Review.itemReviewed");

  const own = list(leeds(), york());
  assert.equal((await run(own)).found, true, "Z1: the brand's own store locator");
  assert.equal((await run(own, "Acme Plumbing Ltd")).found, true, "P2: brand typed with Ltd");
  const smith = list(leeds("Smith and Sons Plumbing Leeds"), york("Smith and Sons Plumbing York"));
  assert.equal((await run(smith, "Smith & Sons Plumbing")).found, true, "P5: & typed, and in the markup");

  const staleHq = await run(list(shop("Acme Plumbing Leeds", "+44 113 496 1111", "4 Old Road", "LS2 7AA"), york()));
  assert.equal(staleHq.found, true);
  assert.deepEqual(
    staleHq.napMismatches.map((row) => [new URL(row.url).pathname, row.phone?.markup, row.address?.markup]),
    [["/contact", "+44 113 496 1111", "4 Old Road, LS2 7AA"]],
    "P7: the stale entry for the business's own town is checked"
  );

  const graph = (...nodes) => ({ "@context": "https://schema.org", "@graph": nodes });
  const hq = shop("Acme Plumbing", "+44 113 496 0000", "12 Park Row", "LS1 5HD");
  const bradford = shop("Acme Plumbing Bradford", "+44 1274 000222", "9 Market Street", "BD1 1AA");
  const south = shop("Acme Plumbing Leeds South", "+44 113 496 5555", "7 Dewsbury Road", "LS11 5AA");
  assert.deepEqual(
    (await run(list(leeds("Acme Plumbing Leeds North"), south, york()))).napMismatches,
    [],
    "Q2: a second branch in the business's own town"
  );
  const yorkRoad = await buildLocalSeoAudit(
    {
      url: "https://acme.example/",
      pages: ["/", "/contact"].map((path) => ({
        url: `https://acme.example${path}`,
        ...(path === "/contact"
          ? {
              localSchema: localBusinessSchema(
                schemaNodes([
                  JSON.stringify(
                    list(shop("Acme Plumbing Leeds", "+44 113 496 0000", "12 York Road", "LS9 7AA"), york())
                  )
                ])
              )
            }
          : {}),
        rendered: { schemaTypes: [], bodyText: "Welcome. 12 York Road, Leeds LS9 7AA. 0113 496 0000" }
      }))
    },
    { businessName: "Acme Plumbing", phone: "0113 496 0000", address: "12 York Road, Leeds LS9 7AA" }
  );
  assert.deepEqual(yorkRoad.siteChecks.schema.napMismatches, [], "Q4: a York branch for a business on York Road");
  assert.equal((await run(own, "The Acme Plumbing Company")).found, true, "Q5: brand typed with The and Company");
  const wholesale = list(shop("Smith Electrical Wholesale", "+44 113 496 0000", "8 Kirkstall Road", "LS3 1AB"));
  assert.equal((await run(wholesale, "Smith & Sons")).found, false, "Q3: a one-word brand keeps its & Sons");

  for (const businessName of ["Acme Plumbing", "Acme Plumbing Ltd"])
    assert.deepEqual(
      (await run(graph(hq, york(), bradford), businessName, "/")).napMismatches,
      [],
      `P2b: real branch markup with the brand typed as ${businessName}`
    );
});

test("the local markup check reads each page's text once, so a site-wide store locator stays fast", async () => {
  const { buildLocalSeoAudit } = await import("../shared/local-seo-audit.js");
  const words = "plumbing heating boiler repair emergency service leeds york bradford family firm ".repeat(70);
  const listed = Array.from({ length: 10 }, (_, i) => ({
    name: `Acme Plumbing Branch ${i}`,
    url: "",
    locality: `Town${i}`,
    telephones: [`+44 113 496 ${1000 + i}`],
    addresses: [{ streetAddress: `${i} High Street`, postalCode: `LS${i} 1AA` }]
  }));
  const pages = Array.from({ length: 300 }, (_, i) => ({
    url: `https://acme.example/p${i}`,
    rendered: { title: `Page ${i}`, h1s: [`Page ${i}`], bodyText: `${words} page ${i}`, links: [] },
    localSchema: { partnersOnly: true, listed }
  }));
  const started = performance.now();
  const audit = await buildLocalSeoAudit(
    { url: "https://acme.example/", pages },
    { businessName: "Acme Plumbing", phone: "0113 496 0000", address: "12 Park Row, Leeds LS1 5HD" }
  );
  assert.equal(audit.siteChecks.schema.found, false);
  assert.ok(performance.now() - started < 1500, `300 pages took ${Math.round(performance.now() - started)} ms`);
});
