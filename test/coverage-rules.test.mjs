import assert from "node:assert/strict";
import test from "node:test";
import { coverageFindings, detectLanguage, merchantListingGaps, organizationSameAs } from "../shared/coverage-rules.js";
import { pageContentFindings } from "../shared/page-content-rules.js";
import { buildKeywordRankAudit } from "../shared/keyword-rank-audit.js";
import { accessibilityFinding } from "../shared/site-audit-rules.js";

const SPANISH =
  "el sistema de la tienda es para los clientes que buscan productos con una entrega rápida y del mejor precio ".repeat(
    12
  );
const ENGLISH = "the shop sends your order to you in two days and the price is fair for this kind of tool ".repeat(10);
const page = (path, rendered, extra = {}) => ({
  url: `https://shop.example${path}`,
  finalUrl: `https://shop.example${path}`,
  renderMode: "rendered",
  isHtml: true,
  rendered: { scripts: [], accessibility: {}, ...rendered },
  ...extra
});

test("language detection needs enough text and a clear winner", () => {
  assert.equal(detectLanguage(SPANISH), "es");
  assert.equal(detectLanguage(ENGLISH), "en");
  assert.equal(detectLanguage("hello world"), null);
});

test("merchant listing gaps list the missing offer fields, and an org-wide return policy counts", () => {
  const product = {
    "@context": "https://schema.org",
    "@type": "Product",
    name: "Saw",
    offers: { "@type": "Offer", price: "9" }
  };
  assert.deepEqual(merchantListingGaps([JSON.stringify(product)]), [
    "offers.priceCurrency",
    "offers.availability",
    "offers.shippingDetails",
    "offers.hasMerchantReturnPolicy"
  ]);
  const withOrg = {
    "@graph": [product, { "@type": "Organization", hasMerchantReturnPolicy: { "@type": "MerchantReturnPolicy" } }]
  };
  assert.ok(!merchantListingGaps([JSON.stringify(withOrg)]).includes("offers.hasMerchantReturnPolicy"));
  assert.deepEqual(merchantListingGaps(['{"@type":"WebSite"}', "not json"]), []);
});

test("coverage findings: merchant fields, wrong lang, analytics gaps and the EAA statement", () => {
  const ga = [{ src: "https://www.googletagmanager.com/gtag/js?id=G-1" }];
  const titles = coverageFindings({
    pages: [
      page(
        "/",
        { lang: "en", bodyText: ENGLISH, scripts: ga, schemaTypes: ["Product"] },
        { merchantGaps: ["offers.availability"] }
      ),
      page("/es/", { lang: "en", bodyText: SPANISH, scripts: [] })
    ]
  }).map((item) => item.title);
  assert.deepEqual(titles, [
    "Product schema lacks merchant listing details",
    "Page language doesn't match the lang attribute",
    "Analytics tag is missing on some pages",
    "No accessibility statement"
  ]);
  const quiet = coverageFindings({ pages: [page("/", { lang: "en", bodyText: ENGLISH, scripts: ga })] });
  assert.deepEqual(quiet, []);
  assert.deepEqual(
    coverageFindings({ pages: [page("/", { lang: "en", bodyText: ENGLISH })] }).map((item) => item.title),
    ["No analytics tag found"]
  );
});

test("WCAG 2.2 additions: small targets, hidden focus and a missing main landmark", () => {
  const found = accessibilityFinding(
    { smallTargets: { count: 2, examples: ["a.icon"] }, focusOutlineRemoved: true, noMainLandmark: true },
    "home"
  );
  assert.equal(found.severity, "warning");
  assert.match(found.evidence, /2\.5\.8/);
  assert.match(found.evidence, /2\.4\.7/);
  assert.match(found.evidence, /<main>/);
});

test("organization sameAs: bad entries and profiles that differ between pages", () => {
  const org = (sameAs) => JSON.stringify({ "@context": "https://schema.org", "@type": "Organization", sameAs });
  assert.deepEqual(organizationSameAs([org(["https://www.linkedin.com/company/acme/", "@acme"])]), {
    profiles: ["linkedin.com/company/acme"],
    invalid: ["@acme"]
  });
  assert.equal(organizationSameAs(['{"@type":"WebSite","sameAs":"https://x.com/acme"}']), null);
  const ga = [{ src: "https://www.googletagmanager.com/gtag/js?id=G-1" }];
  const site = (path, json) =>
    page(path, { lang: "en", bodyText: ENGLISH, scripts: ga }, { orgSameAs: organizationSameAs([json]) });
  const titles = coverageFindings({
    pages: [
      site("/", org(["https://x.com/acme", "https://www.linkedin.com/company/acme"])),
      site("/about", org(["https://x.com/acme", "acme on facebook"]))
    ]
  }).map((item) => item.title);
  assert.deepEqual(titles, [
    "Organization sameAs entries are not full URLs",
    "Organization profiles differ between pages"
  ]);
  const same = coverageFindings({
    pages: [site("/", org(["https://x.com/acme"])), site("/about", org("https://www.x.com/acme/"))]
  });
  assert.deepEqual(same, []);
});

test("a video page with little text and no transcript gets a transcript notice", () => {
  const video = (bodyText, wordCount) =>
    pageContentFindings({
      url: "https://shop.example/demo",
      rendered: {
        finalUrl: "https://shop.example/demo",
        title: "Product demo video for the saw",
        h1s: ["Product demo"],
        videoEmbeds: ["https://www.youtube.com/embed/abc"],
        schemaTypes: ["VideoObject"],
        bodyText,
        wordCount
      }
    }).map((item) => item.title);
  assert.ok(video("Watch the demo.", 3).includes("Video has no transcript on page"));
  assert.ok(
    !video("Watch the demo. Transcript: hello", 5).some((title) => title.startsWith("Video has no transcript"))
  );
  assert.ok(!video("words ".repeat(500), 500).some((title) => title.startsWith("Video has no transcript")));
});

test("a target keyword with no search data is checked against its page's title and body", () => {
  const report = {
    url: "https://shop.example/",
    pages: [
      {
        url: "https://shop.example/saws",
        rendered: { title: "Hand tools", h1s: ["Tools"], description: "", bodyText: "We sell tools." }
      },
      {
        url: "https://shop.example/drills",
        rendered: { title: "Cordless drills", h1s: ["Cordless drills"], bodyText: "Our cordless drills last." }
      }
    ]
  };
  const audit = buildKeywordRankAudit(report, [
    { query: "japanese pull saw", pageUrl: "https://shop.example/saws" },
    { query: "cordless drills", pageUrl: "https://shop.example/drills" }
  ]);
  assert.equal(audit.summary.targetKeywordRows, 1);
  const repair = audit.repairOpportunities.find(
    (item) => item.title === "Pages don't use the keyword you're targeting"
  );
  assert.match(
    repair.proof,
    /"japanese pull saw" on \/saws, which is missing from the title, H1 or description and body text/
  );
});

test("store markup: policies, loyalty, variants, expired prices, certifications, self-ratings, pros/cons, Shopify copies and Merchant drift", async () => {
  const { storeMarkupFacts, storeMarkupFindings, buildStoreMarkupAudit, storeFeedFiles, normalizeAvailability } =
    await import("../shared/store-markup.js");
  const product = (extra = {}) => ({
    "@type": "Product",
    name: "Oak table",
    sku: "OAK-1",
    image: "https://shop.example/oak.jpg",
    description: "A solid oak dining table that seats six people and lasts for decades of family dinners.",
    offers: {
      "@type": "Offer",
      price: "499.00",
      priceCurrency: "USD",
      availability: "https://schema.org/InStock",
      priceValidUntil: "2020-01-01"
    },
    hasEnergyConsumptionDetails: { "@type": "EnergyConsumptionDetails" },
    ...extra
  });
  const graph = {
    "@graph": [
      product(),
      { "@type": "Organization", name: "Oak Co", aggregateRating: { ratingValue: 5, ratingCount: 9 } },
      { "@type": "ProductGroup", name: "Chairs", hasVariant: [product({ sku: "CH-1" })] }
    ]
  };
  const facts = storeMarkupFacts([JSON.stringify(graph)]);
  assert.equal(facts.products.length, 2);
  assert.equal(facts.products[1].inGroup, true);
  assert.equal(facts.org.selfRated, "Organization");
  assert.equal(storeMarkupFacts(['{"@type":"WebSite"}']), null);
  assert.equal(normalizeAvailability("IN_STOCK"), "in_stock");
  assert.equal(normalizeAvailability("https://schema.org/OutOfStock"), "out_of_stock");

  const pages = [
    page(
      "/products/oak",
      {
        bodyText: "Join our rewards program and earn points.",
        canonical: "https://shop.example/products/oak",
        links: []
      },
      { storeFacts: facts }
    ),
    page("/collections/all/products/oak", {
      bodyText: "",
      links: [{ href: "https://shop.example/collections/all/products/chair" }]
    })
  ];
  const googleListings = {
    merchant: {
      checked: true,
      products: [
        {
          productAttributes: {
            link: "https://shop.example/products/oak",
            availability: "OUT_OF_STOCK",
            price: { amountMicros: 459000000, currencyCode: "USD" }
          }
        }
      ]
    }
  };
  const titles = storeMarkupFindings({ pages, googleListings, now: Date.parse("2026-12-05") }).map(
    (item) => item.title
  );
  assert.deepEqual(titles, [
    "No shipping policy in your store markup",
    "No return policy in your store markup",
    "Loyalty program is not marked up",
    "Product variants are only partly marked up",
    "Product prices have expired in the markup",
    "Product certification markup is outdated or incomplete",
    "Star ratings about your own business won't show",
    "Collection product URLs duplicate your product pages",
    "Merchant Center price or stock differs from the page"
  ]);

  const audit = buildStoreMarkupAudit({ pages }, { googleListings });
  assert.equal(audit.status, "ready");
  assert.ok(audit.score >= 0 && audit.score <= 100);
  assert.equal(audit.parts.find((part) => part.id === "feed").points, 0);
  assert.equal(buildStoreMarkupAudit({ pages: [page("/", {})] }).status, "skipped");

  const feeds = storeFeedFiles({ url: "https://shop.example/", pages });
  assert.deepEqual(
    feeds.map((file) => file.path),
    ["feeds/chatgpt-products.tsv", "feeds/perplexity-products.tsv"]
  );
  const [header, first] = feeds[0].content
    .trim()
    .split("\n")
    .map((line) => line.split("\t"));
  assert.equal(first[header.indexOf("price")], "499.00 USD");
  assert.equal(first[header.indexOf("seller_name")], "Oak Co");
  assert.equal(first[header.indexOf("target_countries")], "US");
  assert.equal(feeds[1].content.split("\n")[1].split("\t")[5], "in stock");
});

test("store markup: editorial pros and cons and merchant-page pros and cons", async () => {
  const { storeMarkupFacts, storeMarkupFindings } = await import("../shared/store-markup.js");
  const review = {
    "@type": "Review",
    itemReviewed: { "@type": "Product", name: "Blender" },
    author: { "@type": "Person", name: "Sam" }
  };
  const merchant = {
    "@type": "Product",
    name: "Blender",
    offers: {
      "@type": "Offer",
      price: "9",
      priceCurrency: "USD",
      availability: "InStock",
      shippingDetails: {},
      hasMerchantReturnPolicy: {}
    },
    review: { "@type": "Review", positiveNotes: { "@type": "ItemList" } }
  };
  const titles = storeMarkupFindings({
    pages: [
      page(
        "/review",
        { bodyText: "Pros: quiet. Cons: loud lid." },
        { storeFacts: storeMarkupFacts([JSON.stringify(review)]) }
      ),
      page("/products/blender", { bodyText: "" }, { storeFacts: storeMarkupFacts([JSON.stringify(merchant)]) })
    ]
  }).map((item) => item.title);
  assert.deepEqual(titles, [
    "Pros and cons markup on product pages won't show",
    "Review pages list pros and cons without markup"
  ]);
});

test("store markup round 2: expired item plan, locale currency, leftover app code", async () => {
  const {
    storeMarkupFacts,
    storeMarkupFindings,
    expiredItemPlan,
    expiredItemsCsvRows,
    leftoverAppCode,
    visibleCurrencies
  } = await import("../shared/store-markup.js");
  const product = (name, availability, currency = "USD") =>
    storeMarkupFacts([
      JSON.stringify({
        "@type": "Product",
        name,
        offers: {
          "@type": "Offer",
          price: "10",
          priceCurrency: currency,
          availability: `https://schema.org/${availability}`,
          shippingDetails: {},
          hasMerchantReturnPolicy: {}
        }
      })
    ]);
  const pages = [
    page("/shop/tables/oak-table", { bodyText: "Oak table $10" }, { storeFacts: product("Oak table", "Discontinued") }),
    page("/shop/tables/pine-table", { bodyText: "Pine table $10" }, { storeFacts: product("Pine table", "InStock") }),
    page("/shop/lamps/red-lamp", { bodyText: "Red lamp £10" }, { storeFacts: product("Red lamp", "OutOfStock") }),
    page("/uk/blue-lamp", { bodyText: "Blue lamp £10 £12 £15" }, { storeFacts: product("Blue lamp", "InStock") })
  ];
  const plan = expiredItemPlan(
    pages.flatMap((item) => item.storeFacts.products.map((row) => ({ ...row, page: item.url, label: item.url })))
  );
  assert.deepEqual(
    plan.map((row) => [row.name, row.state, row.action]),
    [
      ["Oak table", "discontinued", "301 redirect"],
      ["Red lamp", "out_of_stock", "Keep live with alternatives"]
    ]
  );
  assert.equal(plan[0].redirectTo, "https://shop.example/shop/tables/pine-table");
  assert.deepEqual(plan[1].alternatives, ["https://shop.example/uk/blue-lamp"]);
  assert.equal(expiredItemsCsvRows({ pages }).length, 3);
  assert.deepEqual(visibleCurrencies("Now €12,00 was €15"), ["EUR"]);
  assert.ok(visibleCurrencies("only $5").includes("CAD"));
  assert.deepEqual(visibleCurrencies("no prices"), []);

  const leftover = leftoverAppCode({
    bodyText: "Liquid error (sections/header line 4): Could not find asset snippets/old-reviews.liquid",
    assetHeaders: [
      { url: "https://shop.example/wp-content/plugins/gone/app.js", type: "script", status: 404 },
      { url: "https://cdn.example/lib.js", type: "script", status: 404 },
      { url: "https://shop.example/wp-content/plugins/live/app.js", type: "script", status: 200 }
    ]
  });
  assert.deepEqual(leftover, {
    missingAssets: ["https://shop.example/wp-content/plugins/gone/app.js"],
    liquidErrors: ["old-reviews.liquid"]
  });
  assert.equal(leftoverAppCode({ bodyText: "fine", assetHeaders: [] }), null);

  const titles = storeMarkupFindings({
    pages: [...pages, page("/x", { bodyText: "" }, { leftoverCode: leftover })]
  }).map((item) => item.title);
  assert.deepEqual(titles, [
    "Out-of-stock, sold and discontinued items need a plan",
    "Furniture and shoes have no 3D model to show in Google",
    "Product markup currency doesn't match the price shown",
    "Leftover code from removed apps or plugins"
  ]);
});

test("store legal checks: EU sale prices, review verification, e-book accessibility", async () => {
  const { storeLegalFacts, storeMarkupFacts, storeMarkupFindings, isEuLocale, REVIEW_POLICY_DRAFT } =
    await import("../shared/store-markup.js");
  const { storePriceHistoryForAudit } = await import("../worker/lib/verticals.js");
  const { createTestD1 } = await import("./support/d1.mjs");
  const now = Date.parse("2026-12-01T00:00:00Z");
  assert.equal(isEuLocale("de-DE"), true);
  assert.equal(isEuLocale("de-CH"), false);
  assert.equal(isEuLocale("en-US", "EUR"), false);
  assert.equal(isEuLocale("fr"), true);
  assert.equal(isEuLocale("en", "EUR"), true);

  const sale = storeLegalFacts({
    html: '<p><s class="price">€100,00</s> €60,00</p><div id="judgeme_product_reviews" class="jdgm-widget"></div>',
    bodyText: "€100,00 €60,00 -40%",
    lang: "de-DE"
  });
  assert.deepEqual(sale.sale, { struck: [100], percentOff: true, lowestPriceText: false });
  assert.deepEqual(sale.reviewWidgets, ["Judge.me"]);
  assert.equal(
    storeLegalFacts({ html: "<del>€100</del>", bodyText: "Niedrigster Preis der letzten 30 Tage: €80", lang: "de" })
      .sale.lowestPriceText,
    true
  );
  assert.equal(storeLegalFacts({ html: "<p>hello</p>", bodyText: "hello", lang: "en" }), null);
  assert.equal(storeLegalFacts({ links: [{ href: "https://shop.example/book.epub" }], lang: "en" }).epubLinks, 1);

  const product = (extra = {}) =>
    storeMarkupFacts([
      JSON.stringify({
        "@type": "Product",
        name: "Lamp",
        offers: { "@type": "Offer", price: "60", priceCurrency: "EUR", availability: "https://schema.org/InStock" },
        ...extra
      })
    ]);
  const ebook = (extra = {}) =>
    storeMarkupFacts([
      JSON.stringify({ "@type": "Book", name: "Deep Sea", bookFormat: "https://schema.org/EBook", ...extra })
    ]);
  assert.deepEqual(ebook().ebooks[0].missingA11y, [
    "accessibilityFeature",
    "accessMode",
    "accessibilitySummary",
    "accessibilityHazard"
  ]);
  const page = (path, extra) => ({
    url: `https://shop.example${path}`,
    finalUrl: `https://shop.example${path}`,
    isHtml: true,
    rendered: { bodyText: "", title: "Deep Sea | Shop" },
    ...extra
  });
  const pages = [
    page("/lamp", {
      storeFacts: product({ aggregateRating: { ratingValue: 4.5, ratingCount: 12 } }),
      storeLegal: sale
    }),
    page("/book", { storeFacts: ebook() }),
    page("/download", { storeLegal: { lang: "en", epubLinks: 1 } }),
    page("/labelled", {
      storeFacts: ebook({
        accessibilityFeature: ["tableOfContents"],
        accessMode: ["textual"],
        accessibilitySummary: "ok",
        accessibilityHazard: ["none"]
      })
    })
  ];

  const db = createTestD1();
  const saved = (id, at, price) =>
    db.insert("audit_reports", {
      id,
      url: "https://shop.example/",
      origin: "https://shop.example",
      score: 80,
      summary_json: "{}",
      report_json: JSON.stringify({ pages: [page("/lamp", { storeFacts: product({ offers: { price } }) })] }),
      created_at: at,
      updated_at: at,
      owner_email: "owner@example.com",
      owner_session_hash: "s",
      target_host: "shop.example"
    });
  saved("r1", "2026-11-20T00:00:00Z", "80");
  saved("r2", "2026-10-01T00:00:00Z", "50");
  const priceHistory = await storePriceHistoryForAudit(
    { WAITLIST_DB: db },
    { owner_email: "owner@example.com", target_url: "https://shop.example/" },
    now
  );
  assert.deepEqual(priceHistory, [{ url: "https://shop.example/lamp", price: 80, at: "2026-11-20T00:00:00Z" }]);

  const findings = storeMarkupFindings({ pages, priceHistory, now });
  const byTitle = Object.fromEntries(findings.map((item) => [item.title, item]));
  assert.match(byTitle["Sale prices don't show the lowest price of the last 30 days"].evidence, /\/lamp/);
  assert.match(
    byTitle["Struck-through prices are higher than your recent prices"].evidence,
    /was EUR 100 shown, EUR 80 seen/
  );
  const reviews = byTitle["Reviews don't say how they are verified"];
  assert.match(reviews.evidence, /Judge\.me/);
  assert.equal(reviews.snippet, REVIEW_POLICY_DRAFT);
  const books = findings.filter((item) => item.title === "E-book has no accessibility information");
  assert.deepEqual(
    books.map((item) => item.pageUrl),
    ["https://shop.example/book", "https://shop.example/download"]
  );
  const { opsFromRepairItems } = await import("../shared/fix-apply/ops.js");
  const [op] = opsFromRepairItems([{ pageUrl: books[0].pageUrl, snippet: books[0].snippet, issueId: "x" }]);
  assert.equal(op.key, "jsonLd");
  assert.equal(JSON.parse(op.value).bookFormat, "https://schema.org/EBook");

  const verified = storeMarkupFindings({
    pages: [...pages, page("/reviews", { storeLegal: { lang: "en", reviewVerification: true } })],
    now
  }).map((item) => item.title);
  assert.ok(!verified.includes("Reviews don't say how they are verified"));
});

test("store markup: adult products without hasAdultConsideration", async () => {
  const { storeMarkupFacts, storeMarkupFindings, looksAdultProduct } = await import("../shared/store-markup.js");
  const facts = (name, extra = {}, offerExtra = {}) =>
    storeMarkupFacts([
      JSON.stringify({
        "@type": "Product",
        name,
        url: `https://shop.example/p/${name.toLowerCase().replace(/\W+/g, "-")}`,
        ...extra,
        offers: {
          "@type": "Offer",
          price: "10",
          priceCurrency: "USD",
          availability: "https://schema.org/InStock",
          shippingDetails: {},
          hasMerchantReturnPolicy: {},
          ...offerExtra
        }
      })
    ]);
  const page = (path, storeFacts) => ({
    url: `https://shop.example${path}`,
    finalUrl: `https://shop.example${path}`,
    isHtml: true,
    rendered: { bodyText: "$10" },
    storeFacts
  });
  assert.equal(looksAdultProduct({ name: "Rabbit vibrator" }), true);
  assert.equal(looksAdultProduct({ name: "Plain mug", category: "Home > Kitchen" }), false);
  assert.equal(looksAdultProduct({ name: "Gift box", category: "Adult > Novelties" }), true);
  const pages = [
    page("/p/rabbit-vibrator", facts("Rabbit vibrator")),
    page(
      "/p/labelled",
      facts("Bondage kit", {}, { hasAdultConsideration: "https://schema.org/SexualContentConsideration" })
    ),
    page("/p/mug", facts("Mug")),
    page("/p/gift", facts("Gift"))
  ];
  const googleListings = {
    merchant: { checked: true, products: [{ productAttributes: { link: "https://shop.example/p/gift", adult: true } }] }
  };
  const adult = storeMarkupFindings({ pages, googleListings }).find(
    (item) => item.title === "Adult products aren't labelled in markup"
  );
  assert.ok(adult);
  assert.match(adult.evidence, /rabbit-vibrator/);
  assert.match(adult.evidence, /\/p\/gift/);
  assert.match(adult.evidence, /1 marked adult/);
  assert.doesNotMatch(adult.evidence, /labelled|mug/);
});

test("store markup: free Shopping listing clicks per product", async () => {
  const { freeListingSummary, storeMarkupFindings, buildStoreMarkupAudit } = await import("../shared/store-markup.js");
  const googleListings = {
    merchant: {
      checked: true,
      products: [
        { offerId: "SKU-1", productAttributes: { link: "https://shop.example/p/lamp" } },
        { offerId: "sku-2", productAttributes: { link: "https://shop.example/p/chair" } }
      ],
      freeListings: {
        checked: true,
        days: 28,
        products: [
          { offerId: "sku-1", title: "Lamp", clicks: 30, impressions: 600 },
          { offerId: "SKU-2", title: "Chair", clicks: 0, impressions: 450 },
          { offerId: "SKU-3", title: "Stool", clicks: 0, impressions: 20 }
        ]
      }
    }
  };
  const summary = freeListingSummary(googleListings);
  assert.equal(summary.clicks, 30);
  assert.equal(summary.impressions, 1070);
  assert.equal(summary.ctr, 2.8);
  assert.deepEqual(
    summary.top.map((row) => [row.title, row.label, row.ctr]),
    [["Lamp", "/p/lamp", 5]]
  );
  assert.deepEqual(
    summary.unclicked.map((row) => row.title),
    ["Chair"]
  );
  assert.equal(freeListingSummary({ merchant: { checked: true, products: [] } }), null);
  const found = storeMarkupFindings({ pages: [], googleListings }).find(
    (item) => item.title === "Free Shopping listings are seen but never clicked"
  );
  assert.match(found.evidence, /Chair \(450 impressions, 0 clicks\)/);
  assert.equal(found.pageUrl, "https://shop.example/p/chair");
  const audit = buildStoreMarkupAudit({ pages: [] }, { googleListings });
  assert.equal(audit.status, "listings");
  assert.equal(audit.freeListings.products, 3);
});
