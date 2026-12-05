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
