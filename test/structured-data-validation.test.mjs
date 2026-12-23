import assert from "node:assert/strict";
import test from "node:test";
import { isLocalBusinessType } from "../shared/local-business-types.js";
import { qualitySchemaFacts } from "../shared/quality-audit.js";
import { structuredDataProblems, urlHygieneProblems } from "../shared/site-audit-rules.js";

test("an author linked by @id to a Person node keeps that person's profile links", () => {
  const id = "https://site.example/#/schema/person/1";
  const { authors } = qualitySchemaFacts([
    { types: ["article"], node: { "@type": "Article", author: { "@id": id } } },
    { types: ["person"], node: { "@type": "Person", "@id": id, name: "Ann", sameAs: ["https://x.example/ann"] } }
  ]);
  assert.equal(authors[0].type, "person");
  assert.equal(authors[0].sameAs, 1);
});

test("rating values outside their scale or zero counts are flagged as values Google rejects", async () => {
  const { structuredDataProblems } = await import("../shared/site-audit-rules.js");
  const rating = (extra) =>
    structuredDataProblems([
      JSON.stringify({ "@type": "Product", name: "Lamp", aggregateRating: { "@type": "AggregateRating", ...extra } })
    ]).find((problem) => problem.type === "AggregateRating");
  assert.equal(rating({ ratingValue: "4.6", reviewCount: 12 }), undefined);
  assert.deepEqual(rating({ ratingValue: 9, reviewCount: 12 }).invalid, [
    "ratingValue 9 outside its 1-5 scale (add bestRating 10)"
  ]);
  assert.equal(rating({ ratingValue: 9, bestRating: 10, reviewCount: 3 }), undefined);
  assert.deepEqual(rating({ ratingValue: 4, ratingCount: 0 }).invalid, ["ratingCount 0, which must be above 0"]);
});

test("LocalBusiness subtypes count as local business markup", () => {
  for (const type of ["plumber", "hairsalon", "attorney", "bookstore", "localbusiness"])
    assert.ok(isLocalBusinessType(type));
  assert.equal(isLocalBusinessType("organization"), false);
});

test("service offers without a price and UTF-8 slugs are fine; forums need datePublished", () => {
  const plumber = structuredDataProblems([
    JSON.stringify({
      "@type": "Plumber",
      name: "Pipes",
      address: "1 Road",
      hasOfferCatalog: {
        "@type": "OfferCatalog",
        itemListElement: [{ "@type": "Offer", itemOffered: { "@type": "Service", name: "Drains" } }]
      }
    })
  ]);
  assert.equal(
    plumber.find((problem) => problem.type === "Offer"),
    undefined
  );
  const product = structuredDataProblems([
    JSON.stringify({ "@type": "Product", name: "Lamp", offers: { "@type": "Offer", priceCurrency: "EUR" } })
  ]);
  assert.ok(product.find((problem) => problem.type === "Offer"));
  assert.deepEqual(urlHygieneProblems("https://site.example/%C3%BCber-uns"), []);
  const forum = structuredDataProblems([
    JSON.stringify({
      "@type": "DiscussionForumPosting",
      author: { name: "A" },
      datePublished: "2026-01-01",
      text: "Hi"
    })
  ]);
  assert.deepEqual(forum, []);
});
