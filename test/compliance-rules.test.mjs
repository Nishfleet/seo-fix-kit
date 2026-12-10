import assert from "node:assert/strict";
import test from "node:test";
import { complianceFacts, complianceFindings } from "../shared/compliance-rules.js";

const words = (count, word = "word") => Array.from({ length: count }, () => word).join(" ");
const page = (url, html, body, extra = {}) => ({
  url,
  finalUrl: extra.finalUrl || url,
  static: {
    wordCount: body.split(/\s+/).filter(Boolean).length,
    robots: extra.robots || "",
    hygiene: { compliance: complianceFacts(html, body) }
  }
});
const titles = (findings) => findings.map((finding) => finding.title);

test("age gates that funnel every URL or blank the page are flagged, and adult pages need the rating tag", () => {
  const gate = "<html><head><title>Adult videos</title></head><body>Are you over 18? Enter</body></html>";
  const funnel = ["/a", "/b", "/c"].map((path) =>
    page(`https://x.example${path}`, gate, "Adult videos. Are you over 18? Enter", {
      finalUrl: "https://x.example/age-check"
    })
  );
  const findings = complianceFindings({ pages: funnel });
  assert.deepEqual(titles(findings), [
    "An age gate redirects every page to one address",
    "Adult pages don't carry the adult rating tag"
  ]);
  assert.match(findings[0].evidence, /3 crawled pages redirected to \/age-check/);

  const overlay = page(
    "https://x.example/d",
    '<html><head><meta name="rating" content="adult"><script src="https://cdn.yoti.com/age.js"></script></head></html>',
    words(300)
  );
  assert.equal(overlay.static.hygiene.compliance.ageGate, true);
  assert.deepEqual(complianceFindings({ pages: [overlay] }), []);

  const thin = page("https://wine.example/shop", "<html></html>", "You must be 21 to enter. Yes No");
  assert.deepEqual(titles(complianceFindings({ pages: [thin] })), [
    "Age-gated pages show search engines only the gate"
  ]);
  const hidden = page("https://wine.example/shop", "<html></html>", "You must be 21 to enter. Yes No", {
    robots: "noindex"
  });
  assert.deepEqual(complianceFindings({ pages: [hidden] }), []);
});

test("right-to-left pages without dir=rtl get a one-line fix", () => {
  const arabic = page(
    "https://x.example/ar/",
    '<html lang="ar"><head><style>body{direction:rtl}</style></head></html>',
    "مرحبا بكم في موقعنا ".repeat(20)
  );
  const [finding] = complianceFindings({ pages: [arabic] });
  assert.equal(finding.title, 'Right-to-left pages don\'t set dir="rtl" on the html element');
  assert.equal(finding.snippet, '<html lang="ar" dir="rtl">');
  assert.match(finding.evidence, /lang=ar, direction set only in CSS/);
  const fixed = page("https://x.example/ar/", '<html lang="ar" dir="rtl"></html>', "مرحبا بكم ".repeat(30));
  const english = page("https://x.example/", '<html lang="en"></html>', words(100));
  assert.deepEqual(complianceFindings({ pages: [fixed, english] }), []);
});

test("drip pricing on lodging and event pages is flagged, other pages are not", () => {
  const hotel = page(
    "https://x.example/rooms/king",
    '<script type="application/ld+json">{"@type":"HotelRoom","offers":{"@type":"Offer","price":"199"}}</script>',
    "King room from $199 per night + fees. Total price: $248.00"
  );
  const [finding] = complianceFindings({ pages: [hotel] });
  assert.equal(finding.title, "Prices may leave out mandatory fees");
  assert.match(finding.evidence, /\$199 per night \+ fees/);
  assert.match(finding.evidence, /markup price 199 but total shown 248/);
  const blog = page("https://x.example/blog/fees", "<html></html>", "Why banks charge a $5 service fee");
  assert.deepEqual(complianceFindings({ pages: [blog] }), []);
});

test("reviews shown far above the overall rating get a needs-review notice", () => {
  const reviews = Array.from({ length: 6 }, () => ({ "@type": "Review", reviewRating: { ratingValue: 5 } }));
  const json = JSON.stringify({
    "@type": "Product",
    name: "P",
    aggregateRating: { "@type": "AggregateRating", ratingValue: 3.6, reviewCount: 400 },
    review: reviews
  });
  const product = page("https://x.example/p", `<script type="application/ld+json">${json}</script>`, words(200));
  const [finding] = complianceFindings({ pages: [product] });
  assert.equal(finding.title, "The reviews shown look more positive than the overall rating");
  assert.equal(finding.confidence, "needs-review");
  assert.match(finding.evidence, /6 reviews shown average 5\.0, the overall rating is 3\.6/);
  const honest = JSON.stringify({
    "@type": "Product",
    aggregateRating: { "@type": "AggregateRating", ratingValue: 4.7, reviewCount: 400 },
    review: reviews
  });
  assert.deepEqual(
    complianceFindings({
      pages: [page("https://x.example/p", `<script type="application/ld+json">${honest}</script>`, words(200))]
    }),
    []
  );
});

test("ad pixels on health condition and product pages are flagged on health sites only", () => {
  const pixel = '<script src="https://connect.facebook.net/en_US/fbevents.js"></script>';
  const clinic = page(
    "https://x.example/",
    `<script type="application/ld+json">{"@type":"MedicalClinic","name":"C"}</script>${pixel}`,
    words(200)
  );
  const condition = page("https://x.example/conditions/eczema", pixel, words(200));
  const booking = page("https://x.example/book-appointment", pixel, words(200));
  const [finding] = complianceFindings({ pages: [clinic, condition, booking] });
  assert.equal(finding.title, "Ad pixels run on health treatment, condition or product pages");
  assert.match(finding.evidence, /\/conditions\/eczema \(Meta Pixel\)/);
  assert.doesNotMatch(finding.evidence, /book-appointment/);
  const shop = page("https://shoes.example/products/boot", pixel, words(200));
  assert.deepEqual(complianceFindings({ pages: [shop] }), []);
});

test("review skew compares a product's reviews with that product's own rating, on its own scale", () => {
  const ld = (value) => `<script type="application/ld+json">${JSON.stringify(value)}</script>`;
  const store = {
    "@type": "Organization",
    name: "S",
    aggregateRating: { "@type": "AggregateRating", ratingValue: 3.2, reviewCount: 900 }
  };
  const product = {
    "@type": "Product",
    name: "P",
    aggregateRating: { "@type": "AggregateRating", ratingValue: 4.9, reviewCount: 40 },
    review: Array.from({ length: 6 }, () => ({ "@type": "Review", reviewRating: { ratingValue: 5 } }))
  };
  assert.deepEqual(
    complianceFindings({ pages: [page("https://x.example/p", ld(store) + ld(product), words(200))] }),
    []
  );
  const outOfTen = {
    "@type": "Product",
    name: "Q",
    aggregateRating: { "@type": "AggregateRating", ratingValue: 8.6, bestRating: 10, reviewCount: 50 },
    review: Array.from({ length: 6 }, () => ({ "@type": "Review", reviewRating: { ratingValue: 9 } }))
  };
  assert.deepEqual(complianceFindings({ pages: [page("https://x.example/q", ld(outOfTen), words(200))] }), []);
  const storeOnly =
    ld(store) + ld(Array.from({ length: 6 }, () => ({ "@type": "Review", reviewRating: { ratingValue: 5 } })));
  assert.deepEqual(complianceFindings({ pages: [page("https://x.example/r", storeOnly, words(200))] }), []);
});

test("review skew checks every item with its own rating and reviews, not just the first", () => {
  const ld = (value) => `<script type="application/ld+json">${JSON.stringify(value)}</script>`;
  const item = (name, ratingValue, stars) => ({
    "@type": "Product",
    name,
    aggregateRating: { "@type": "AggregateRating", ratingValue, reviewCount: 300 },
    review: Array.from({ length: 6 }, () => ({ "@type": "Review", reviewRating: { ratingValue: stars } }))
  });
  const [finding] = complianceFindings({
    pages: [page("https://x.example/list", ld(item("A", 4.8, 5)) + ld(item("B", 3.2, 5)), words(200))]
  });
  assert.match(finding.evidence, /average 5\.0, the overall rating is 3\.2/);
});
