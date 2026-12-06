import assert from "node:assert/strict";
import test from "node:test";
import { siteSignalFacts } from "../shared/site-signal-rules.js";
import { scrollFacts } from "../shared/cache-scroll-rules.js";
import { hasSpeculationRules } from "../shared/framework-rules.js";
import { INCENTIVE } from "../shared/local-depth.js";
import { isLocalBusinessType } from "../shared/local-business-types.js";
import { verticalFacts } from "../shared/vertical-rules.js";
import { structuredDataProblems, urlHygieneProblems } from "../shared/site-audit-rules.js";
import { technicalFacts } from "../shared/technical-rules.js";

test("tag manager and hidden iframes are not main content", () => {
  const html =
    '<noscript><iframe src="https://www.googletagmanager.com/ns.html?id=GTM-1" height="0" width="0"></iframe></noscript><iframe src="https://forms.example/x" width="0" height="0"></iframe>';
  assert.deepEqual(siteSignalFacts(html, html, "https://site.example/").iframes, []);
  const booking = '<iframe src="https://book.example/widget"></iframe>';
  assert.equal(siteSignalFacts(booking, booking, "https://site.example/").iframes.length, 1);
});

test("theme animation scripts and expander buttons are not infinite scroll", () => {
  assert.equal(
    scrollFacts('<script src="/wp-content/plugins/js_composer/vc-waypoints.min.js"></script>').infinite,
    false
  );
  assert.equal(scrollFacts("<button>Show more</button>").loadMore, false);
  assert.equal(scrollFacts("<button>Load more</button>").loadMore, true);
  assert.equal(scrollFacts("<a href='#'>See more products</a>").loadMore, true);
});

test("framework link prefetching counts as preloading", () => {
  assert.equal(hasSpeculationRules('<script id="__NEXT_DATA__" type="application/json">{}</script>'), true);
  assert.equal(hasSpeculationRules("<html><body>plain</body></html>"), false);
});

test("a free estimate next to a review ask is not a review reward", () => {
  const hit = (text) => INCENTIVE.some((pattern) => pattern.test(text));
  assert.equal(hit("Leave a Review  Request a Free Estimate"), false);
  assert.equal(hit("Leave us a review and get 10% off your next visit"), true);
});

test("LocalBusiness subtypes count as local business markup", () => {
  for (const type of ["plumber", "hairsalon", "attorney", "bookstore", "localbusiness"])
    assert.ok(isLocalBusinessType(type));
  assert.equal(isLocalBusinessType("organization"), false);
});

test("lazy-loaded video iframes are not click-to-load facades", () => {
  const lazy = verticalFacts([JSON.stringify({ "@type": "Article", headline: "Hi" })], {
    html: '<iframe data-lazy-src="https://www.youtube.com/embed/abc123def" src="about:blank"></iframe>',
    bodyText: ""
  });
  assert.equal(lazy.signals.facade, false);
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

test("unquoted ids from minified HTML satisfy #anchor links", () => {
  const html = '<h2 id=install>Install</h2><a href="#install">Install</a>';
  const facts = technicalFacts(html, html, "https://site.example/docs/");
  assert.ok(facts.ids.includes("install"));
});
