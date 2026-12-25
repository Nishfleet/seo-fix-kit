import assert from "node:assert/strict";
import test from "node:test";
import { extractStaticFacts } from "../shared/audit-engine.js";
import { parseSitemap } from "../shared/crawl-inventory.js";
import { buildFixKitFiles } from "../shared/fix-kit-files.js";
import {
  buildVerticalAudit,
  contentFingerprint,
  discoverNewsFindings,
  durationSeconds,
  imageProbeTargets,
  indexingCandidates,
  isIsoDuration,
  preferredSourceUrl,
  readImageMetadata,
  summarizeDiscoverNews,
  verticalFacts,
  verticalFindings
} from "../shared/vertical-rules.js";

const NOW = Date.parse("2026-12-05T12:00:00Z");
const ORIGIN = "https://site.example";
const PROSE =
  "The council voted on Tuesday to rebuild the river footbridge after the spring floods washed away two of its piers and left the old towpath closed to walkers and cyclists for most of the summer. ";

const ld = (value) => `<script type="application/ld+json">${JSON.stringify(value)}</script>`;

function page(path, { schema = [], body = PROSE.repeat(3), head = "", html = "", status = 200 } = {}) {
  const url = `${ORIGIN}${path}`;
  const markup = `<!doctype html><html lang="en"><head><title>Page</title>${head}${schema.map(ld).join("")}</head><body><main><h1>Page</h1><p>${body}</p>${html}</main></body></html>`;
  const facts = extractStaticFacts(markup, url, { status });
  const verticalPageFacts = verticalFacts(facts.schemaJson, { html: markup, bodyText: facts.bodyText });
  return {
    url,
    finalUrl: url,
    status,
    isHtml: true,
    static: facts,
    rendered: facts,
    ...(verticalPageFacts ? { verticalFacts: verticalPageFacts } : {})
  };
}

const titles = (findings) => findings.map((item) => item.title);
const run = (pages, extra = {}) => verticalFindings({ pages, hostname: "site.example", now: NOW, ...extra });

test("a plain page with ordinary schema has no vertical facts and no findings", () => {
  const plain = page("/", {
    schema: [
      { "@context": "https://schema.org", "@type": "Organization", name: "Site", url: ORIGIN },
      { "@type": "WebSite", name: "Site" },
      { "@type": "FAQPage", mainEntity: [] }
    ]
  });
  assert.equal(plain.verticalFacts, undefined);
  assert.deepEqual(run([plain]), []);
  assert.equal(buildVerticalAudit({ url: ORIGIN, pages: [plain], findings: [] }).status, "not_applicable");
});

test("A logo, product or author image probe never counts as an image rights or AI image finding", () => {
  const plain = page("/", {
    schema: [{ "@type": "Organization", name: "Site", url: ORIGIN, logo: `${ORIGIN}/logo.png` }]
  });
  const meta = readImageMetadata(
    new TextEncoder().encode(
      "<x:xmpmeta><dc:rights>(c) Site</dc:rights>http://cv.iptc.org/newscodes/digitalsourcetype/trainedAlgorithmicMedia"
    )
  );
  assert.ok(meta.rights && meta.ai, "the sample file carries rights and an AI source tag");
  const imageProbes = ["logo", "product", "author"].map((kind) => ({
    url: `${ORIGIN}/${kind}.png`,
    kind,
    ok: true,
    meta
  }));
  assert.deepEqual(run([plain], { imageProbes }), []);
  assert.equal(
    buildVerticalAudit({ url: ORIGIN, pages: [plain], findings: [] }, { imageProbes }).status,
    "not_applicable"
  );
});

test("news pack: news sitemap rules, NewsArticle gaps, stale publishing, site name, feed and preferred source", () => {
  const xml = `<urlset xmlns:news="http://www.google.com/schemas/sitemap-news/0.9">
    <url><loc>${ORIGIN}/news/old</loc><news:news><news:publication><news:name>Daily</news:name><news:language>en</news:language></news:publication><news:publication_date>2026-10-01T09:00:00Z</news:publication_date><news:title>Old</news:title></news:news></url>
    <url><loc>${ORIGIN}/news/new</loc><news:news><news:publication><news:name>The Daily</news:name></news:publication><news:publication_date>2026-12-05T08:00:00Z</news:publication_date><news:title><![CDATA[New & fresh]]></news:title></news:news></url>
  </urlset>`;
  const parsed = parseSitemap(xml, ORIGIN);
  assert.equal(parsed.urls[1].news.title, "New & fresh");
  assert.equal(parsed.urls[1].news.language, "");
  const inventoryUrls = parsed.urls.map((item) => ({ url: item.loc, news: item.news }));
  const article = (path, extra = {}) =>
    page(path, {
      schema: [
        {
          "@context": "https://schema.org",
          "@type": "NewsArticle",
          headline: "Bridge",
          datePublished: "2026-09-01T08:00:00Z",
          ...extra
        }
      ]
    });
  const home = page("/", {
    head: '<link rel="icon" sizes="16x16" href="/f.ico">',
    schema: [{ "@type": "NewsArticle", headline: "x", datePublished: "2026-09-01" }]
  });
  const findings = run([home, article("/a"), article("/b")], {
    inventoryUrls,
    sitemaps: [{ url: `${ORIGIN}/news.xml`, newsCount: 1200 }]
  });
  const names = titles(findings);
  for (const expected of [
    "Google News sitemap breaks the news rules",
    "News article markup is incomplete",
    "Site name or favicon isn't ready for Google News",
    "No RSS or Atom feed linked",
    "No Add to favorites button for Google"
  ])
    assert.ok(names.includes(expected), expected);
  const sitemapFinding = findings.find((item) => item.title === "Google News sitemap breaks the news rules");
  assert.match(sitemapFinding.evidence, /older than 2 days/);
  assert.match(sitemapFinding.evidence, /over the 1,000 URL limit/);
  assert.match(sitemapFinding.evidence, /more than one publication name/);

  const staleOnly = run([article("/c", { image: "x.jpg" })]);
  assert.ok(titles(staleOnly).includes("No new articles in over a month"));

  const withFeed = page("/", {
    head: '<link rel="alternate" type="application/rss+xml" href="/feed.xml">',
    html: `<a href="${preferredSourceUrl("site.example")}">Prefer us</a>`,
    schema: [
      { "@type": "WebSite", name: "Daily" },
      { "@type": "BlogPosting", headline: "x" }
    ]
  });
  const quiet = titles(run([withFeed, article("/d"), article("/e")]));
  assert.ok(!quiet.includes("No RSS or Atom feed linked"));
  assert.ok(!quiet.includes("No Add to favorites button for Google"));
  assert.equal(preferredSourceUrl("site.example"), "https://www.google.com/preferences/favorites?q=site.example");

  const legacyLink = page("/", {
    html: '<a href="https://www.google.com/preferences/source?q=site.example">Prefer us</a>',
    schema: [{ "@type": "BlogPosting", headline: "x" }]
  });
  const legacy = titles(run([legacyLink, article("/d"), article("/e")]));
  assert.ok(!legacy.includes("No Add to favorites button for Google"));

  const bare = page("/", { schema: [{ "@type": "BlogPosting", headline: "x" }] });
  assert.ok(titles(run([bare, article("/d"), article("/e")])).includes("No Add to favorites button for Google"));
  const lookalike = page("/", {
    html: '<a href="https://notgoogle.com/preferences/favorites?q=site.example">x</a>',
    schema: [{ "@type": "BlogPosting", headline: "x" }]
  });
  assert.ok(titles(run([lookalike, article("/d"), article("/e")])).includes("No Add to favorites button for Google"));
});

test("paywall: missing hasPart, selector not in HTML, empty gate and unmarked walls", () => {
  const noPart = page("/p1", { schema: [{ "@type": "NewsArticle", headline: "x", isAccessibleForFree: false }] });
  const wrongSelector = page("/p2", {
    schema: [
      {
        "@type": "NewsArticle",
        headline: "x",
        isAccessibleForFree: false,
        hasPart: { "@type": "WebPageElement", isAccessibleForFree: false, cssSelector: ".paywall" }
      }
    ]
  });
  const emptyGate = page("/p3", {
    html: '<div class="story paywall"></div>',
    schema: [
      {
        "@type": "NewsArticle",
        headline: "x",
        isAccessibleForFree: "False",
        hasPart: { "@type": "WebPageElement", isAccessibleForFree: "false", cssSelector: ".paywall" }
      }
    ]
  });
  const unmarked = page("/p4", {
    body: `${PROSE} Subscribe to continue reading.`,
    schema: [{ "@type": "NewsArticle", headline: "x" }]
  });
  const good = page("/p5", {
    html: `<section class="paywall">${PROSE.repeat(3)}</section>`,
    schema: [
      {
        "@type": "NewsArticle",
        headline: "x",
        isAccessibleForFree: false,
        hasPart: { "@type": "WebPageElement", isAccessibleForFree: false, cssSelector: ".paywall" }
      }
    ]
  });
  const findings = run([noPart, wrongSelector, emptyGate, unmarked, good]);
  const markup = findings.find((item) => item.title === "Paywall markup doesn't point at the gated text");
  assert.match(markup.evidence, /\/p1/);
  assert.match(markup.evidence, /\/p2 \(\.paywall\)/);
  assert.doesNotMatch(markup.evidence, /\/p5/);
  assert.match(findings.find((item) => item.title === "Gated article text isn't in the HTML").evidence, /\/p3/);
  assert.match(findings.find((item) => item.title === "Paywall has no paywall markup").evidence, /\/p4/);
});

test("fake freshness: a bumped date with the same text is flagged, a real edit is not", () => {
  const schema = (modified) => [
    { "@type": "BlogPosting", headline: "x", datePublished: "2026-01-01", dateModified: modified }
  ];
  const bumped = page("/same", { schema: schema("2026-12-01"), body: `${PROSE.repeat(3)} Updated December 1, 2026.` });
  const edited = page("/edit", {
    schema: schema("2026-12-01"),
    body: `${PROSE.repeat(3)} A new section about the ferry.`
  });
  const before = (path, body) => page(path, { schema: schema("2026-06-01"), body }).verticalFacts;
  const previousPages = [
    { url: `${ORIGIN}/same`, ...before("/same", `${PROSE.repeat(3)} Updated June 1, 2026.`) },
    { url: `${ORIGIN}/edit`, ...before("/edit", PROSE.repeat(3)) }
  ];
  const finding = run([bumped, edited], { previousPages }).find(
    (item) => item.title === "Updated date changed but the content didn't"
  );
  assert.match(finding.evidence, /\/same/);
  assert.doesNotMatch(finding.evidence, /\/edit/);
  const reversed = page("/rev", {
    schema: [{ "@type": "Article", datePublished: "2026-05-01", dateModified: "2026-01-01" }]
  });
  assert.ok(titles(run([reversed])).includes("Article dates don't add up"));
});

test("jobs: expired, list pages, remote, directApply, fees and salary; Indexing API candidates", () => {
  const job = (extra = {}) => ({
    "@type": "JobPosting",
    title: "Baker",
    datePosted: "2026-11-01",
    validThrough: "2027-01-01",
    baseSalary: { value: 1 },
    ...extra
  });
  const expired = page("/jobs/1", { schema: [job({ validThrough: "2026-11-30" })] });
  const list = page("/jobs", { schema: [job(), job()] });
  const remote = page("/jobs/2", { schema: [job({ jobLocationType: "TELECOMMUTE", baseSalary: undefined })] });
  const ats = page("/jobs/3", {
    schema: [job({ directApply: true })],
    html: '<a href="https://boards.greenhouse.io/acme/jobs/1">Apply</a>'
  });
  const fee = page("/jobs/4", { schema: [job()], body: `${PROSE} There is a small application fee.` });
  const names = titles(run([expired, list, remote, ats, fee]));
  for (const expected of [
    "Expired jobs are still live",
    "Job markup on job list pages",
    "Remote jobs don't say where applicants can live",
    "directApply is set but applying leaves the page",
    "Job pages ask applicants to pay",
    "Jobs have no salary in the markup"
  ])
    assert.ok(names.includes(expected), expected);
  const candidates = indexingCandidates([expired, list, remote], NOW);
  assert.deepEqual(
    candidates.map((item) => [item.url.replace(ORIGIN, ""), item.expired]),
    [
      ["/jobs/1", true],
      ["/jobs/2", false]
    ]
  );
});

test("events: past, rescheduled, mode clash, offers, time zone and many per page", () => {
  const event = (extra = {}) => ({
    "@type": "MusicEvent",
    name: "Gig",
    startDate: "2027-02-01T19:00:00-05:00",
    eventStatus: "https://schema.org/EventScheduled",
    eventAttendanceMode: "https://schema.org/OfflineEventAttendanceMode",
    location: { "@type": "Place", name: "Hall" },
    offers: { price: 10, priceCurrency: "USD", availability: "InStock", url: "u", validFrom: "2026-01-01" },
    ...extra
  });
  const names = titles(
    run([
      page("/e1", { schema: [event({ startDate: "2026-01-01" })] }),
      page("/e2", { schema: [event({ eventStatus: "EventRescheduled" })] }),
      page("/e3", { schema: [event({ eventAttendanceMode: "OnlineEventAttendanceMode" })] }),
      page("/e4", { schema: [event({ offers: { price: 1 }, startDate: "2027-02-01T19:00" })] }),
      page("/e5", { schema: [event(), event()] })
    ])
  );
  for (const expected of [
    "Past events are still marked as upcoming",
    "Event status or attendance mode doesn't match the event",
    "Event tickets or times are incomplete",
    "Several events share one page"
  ])
    assert.ok(names.includes(expected), expected);
  assert.deepEqual(run([page("/ok", { schema: [event()] })]), []);
});

test("recipes, video, lodging, YMYL and image rights", () => {
  const recipe = (extra = {}) => ({
    "@type": "Recipe",
    name: "Soup",
    recipeInstructions: "Boil it.",
    totalTime: "30 min",
    ...extra
  });
  const recipeNames = titles(
    run([
      page("/r1", { schema: [recipe({ review: [1, 2, 3].map(() => ({ author: "Admin", reviewBody: "Great" })) })] }),
      page("/r2", { schema: [recipe(), recipe()] })
    ])
  );
  for (const expected of [
    "Full recipe markup on collection pages",
    "Recipe steps or times aren't machine readable",
    "Recipe markup misses recommended fields",
    "Recipe reviews look made up"
  ])
    assert.ok(recipeNames.includes(expected), expected);

  const videoNames = titles(
    run([
      page("/v1", { html: '<lite-youtube videoid="abc123"></lite-youtube>' }),
      page("/v2", {
        head: '<meta name="robots" content="max-video-preview:0">',
        schema: [
          {
            "@type": "VideoObject",
            name: "v",
            duration: "PT12M",
            publication: { "@type": "BroadcastEvent", isLiveBroadcast: true }
          }
        ]
      }),
      page("/v3", {
        body: PROSE.repeat(30),
        schema: [{ "@type": "Article" }, { "@type": "VideoObject", name: "v", duration: "PT1M" }]
      })
    ])
  );
  for (const expected of [
    "Click-to-load videos are invisible to Google",
    "Long videos have no key moments",
    "Video previews are blocked",
    "Livestream markup is missing times or has ended",
    "Video isn't the main content of the page"
  ])
    assert.ok(videoNames.includes(expected), expected);

  const lodgingNames = titles(
    run([page("/stay", { schema: [{ "@type": "VacationRental", name: "Cabin", image: ["a.jpg"] }] })])
  );
  assert.ok(lodgingNames.includes("Vacation rental or hotel markup misses required fields"));
  assert.ok(lodgingNames.includes("Lodging markup is thin"));

  const ymyl = run([
    page("/health", {
      schema: [
        { "@type": "MedicalWebPage", lastReviewed: "2024-01-01" },
        { "@type": "Article", headline: "Flu" }
      ]
    }),
    page("/reviewed", {
      schema: [{ "@type": "MedicalWebPage", reviewedBy: { "@type": "Person", name: "Dr Jane Roe" } }]
    }),
    page("/loans", {
      body: `${PROSE} Personal loans with rates as low as 6.99% APR for good credit.`,
      schema: [{ "@type": "LoanOrCredit", name: "Loan" }]
    }),
    page("/gear", {
      html: '<a href="https://www.amazon.com/dp/B000?tag=site-20">Buy</a>',
      schema: [{ "@type": "Article" }]
    }),
    page("/firm", { schema: [{ "@type": "LegalService", name: "Firm" }] }),
    page("/book-appointment", {
      schema: [{ "@type": "MedicalClinic" }],
      html: '<script src="https://connect.facebook.net/en_US/fbevents.js"></script>'
    })
  ]);
  for (const expected of [
    "Health pages have no medical reviewer",
    "Medical review isn't shown or is out of date",
    'Rates are shown without an "as of" date',
    "Affiliate links without a disclosure",
    "Law firm pages have no attorney advertising notice",
    "Ad pixels run on health appointment pages"
  ])
    assert.ok(titles(ymyl).includes(expected), expected);

  const licensed = page("/photo", {
    schema: [{ "@type": "ImageObject", contentUrl: `${ORIGIN}/a.jpg`, license: `${ORIGIN}/license` }],
    head: `<meta property="og:image" content="${ORIGIN}/og.jpg">`
  });
  const targets = imageProbeTargets([licensed]);
  assert.deepEqual(
    targets.map((item) => item.kind),
    ["licensed"]
  );
  const imageNames = titles(
    run([licensed], {
      imageProbes: [
        { ...targets[0], ok: true, meta: readImageMetadata(new TextEncoder().encode("JFIF no metadata")) },
        {
          url: `${ORIGIN}/ai.png`,
          kind: "article",
          ok: true,
          meta: readImageMetadata(
            new TextEncoder().encode(
              "<x:xmpmeta>http://cv.iptc.org/newscodes/digitalsourcetype/trainedAlgorithmicMedia"
            )
          )
        }
      ]
    })
  );
  assert.ok(imageNames.includes("Licensable image markup is incomplete"));
  assert.ok(imageNames.includes("Image rights metadata is stripped from the files"));
  assert.ok(imageNames.includes("AI-generated images carry no Content Credentials"));
});

test("Discover and News summary splits by section and author and flags a sharp drop", () => {
  const author = page("/politics/vote", {
    schema: [{ "@type": "NewsArticle", author: { "@type": "Person", name: "Ana" } }]
  });
  const feed = {
    discover: {
      current: [
        { keys: [`${ORIGIN}/politics/vote`], clicks: 40, impressions: 900 },
        { keys: [`${ORIGIN}/sport/match`], clicks: 10, impressions: 100 }
      ],
      previous: [{ keys: [`${ORIGIN}/politics/vote`], clicks: 300, impressions: 4000 }]
    },
    googleNews: { current: [], previous: [] }
  };
  const summary = summarizeDiscoverNews(feed, [author]);
  assert.equal(summary.googleNews, null);
  assert.equal(summary.discover.clicks, 50);
  assert.equal(summary.discover.change, -83);
  assert.deepEqual(
    summary.discover.sections.map((row) => row.key),
    ["/politics", "/sport"]
  );
  assert.equal(summary.discover.authors[0].key, "Ana");
  assert.equal(discoverNewsFindings(summary)[0].title, "Discover traffic fell sharply");
  assert.deepEqual(discoverNewsFindings(null), []);

  const report = { url: ORIGIN, pages: [author], findings: run([author]) };
  const audit = buildVerticalAudit(report, { discoverNews: feed, now: NOW });
  report.verticalAudit = audit;
  assert.equal(audit.status, "ready");
  assert.equal(audit.verticals[0].id, "news");
  assert.ok(audit.preferredSource.snippet.includes(preferredSourceUrl("site.example")));
  assert.ok(buildFixKitFiles(report).some((file) => file.path === "preferred-source-button.html"));
});

test("property: ISO 8601 durations round-trip and junk is rejected", () => {
  for (let index = 0; index < 500; index += 1) {
    const hours = index % 7;
    const minutes = (index * 13) % 60;
    const seconds = (index * 7) % 60;
    const value = `PT${hours ? `${hours}H` : ""}${minutes ? `${minutes}M` : ""}${seconds || (!hours && !minutes) ? `${seconds}S` : ""}`;
    assert.ok(isIsoDuration(value), value);
    assert.equal(durationSeconds(value), hours * 3600 + minutes * 60 + seconds);
  }
  for (const junk of ["", "P", "PT", "30 min", "1h", "PT1H30", "T30M", "P1DT"]) {
    assert.equal(isIsoDuration(junk), false, junk);
    assert.ok(Number.isNaN(durationSeconds(junk)));
  }
});

test("property: the content fingerprint ignores dates and numbers but not words", () => {
  const months = ["January", "March", "Sep", "December", "today", "3 days ago"];
  for (let index = 0; index < 200; index += 1) {
    const stamp = `Updated ${months[index % months.length]} ${index % 28}, ${2000 + index}. ${index} min read.`;
    assert.equal(
      contentFingerprint(`${PROSE.repeat(2)} ${stamp}`),
      contentFingerprint(`${PROSE.repeat(2)} Updated May 1, 1999.`)
    );
  }
  assert.notEqual(contentFingerprint(PROSE.repeat(2)), contentFingerprint(`${PROSE.repeat(2)} ferry`));
  assert.equal(contentFingerprint("short"), "");
});

test("property: random schema never throws, and findings only fire when a vertical is present", () => {
  let seed = 7;
  const random = () => {
    seed = (seed * 1103515245 + 12345) % 2147483648;
    return seed / 2147483648;
  };
  const pick = (items) => items[Math.floor(random() * items.length)];
  const neutral = ["Organization", "WebSite", "BreadcrumbList", "FAQPage", "Person", "Product", "Thing"];
  const values = [null, "", "x", 0, 1, true, false, [], {}, ["a"], { "@type": "Place" }, "2026-01-01", "PT5M"];
  const fields = [
    "name",
    "headline",
    "startDate",
    "validThrough",
    "duration",
    "offers",
    "author",
    "hasPart",
    "image",
    "location"
  ];
  for (let round = 0; round < 300; round += 1) {
    const node = { "@type": pick(neutral) };
    for (const field of fields) if (random() < 0.5) node[field] = pick(values);
    const facts = verticalFacts([JSON.stringify(node), "{broken", "[]"], { html: "<p>plain</p>", bodyText: "plain" });
    assert.equal(facts, null);
    const vertical = {
      ...node,
      "@type": pick(["NewsArticle", "JobPosting", "Event", "Recipe", "VideoObject", "VacationRental", "MedicalWebPage"])
    };
    const pages = [page(`/r${round}`, { schema: [vertical] })];
    const findings = run(pages, { inventoryUrls: [{ url: `${ORIGIN}/x`, news: { date: pick(values) || "" } }] });
    for (const item of findings) {
      assert.ok(["critical", "warning", "notice"].includes(item.severity));
      assert.ok(item.title && item.why && item.evidence && item.fix);
      assert.equal(item.category, "verticals");
    }
    assert.ok(indexingCandidates(pages, NOW).length <= 200);
  }
});

test("restaurants: menu link, PDF menus, Menu markup and thin restaurant markup", () => {
  const cafe = { "@type": "CafeOrCoffeeShop", name: "Bean There", address: "1 High St" };
  const noMenu = run([page("/", { schema: [cafe], html: '<a href="/our-menu">Menu</a>' })]);
  const missing = noMenu.find((item) => item.title === "Restaurant markup doesn't point to your menu");
  assert.ok(missing);
  assert.match(missing.evidence, /CafeOrCoffeeShop, links to \/our-menu but the markup doesn't/);
  assert.ok(titles(noMenu).includes("Restaurant markup is thin"));

  const pdf = titles(run([page("/", { schema: [{ ...cafe, hasMenu: "https://site.example/menu.pdf" }] })]));
  assert.ok(pdf.includes("Your menu is only a PDF"));
  assert.ok(!pdf.includes("Restaurant markup doesn't point to your menu"));

  const menu = {
    "@type": "Menu",
    hasMenuSection: [
      {
        "@type": "MenuSection",
        name: "Coffee",
        hasMenuItem: [
          { "@type": "MenuItem", name: "Flat white" },
          { "@type": "MenuItem", description: "Strong" }
        ]
      }
    ]
  };
  const inline = titles(run([page("/menu", { schema: [{ ...cafe, hasMenu: menu }] })]));
  assert.ok(inline.includes("Menu markup has no dishes or unnamed dishes"));
  assert.ok(inline.includes("Menu items have no prices"));

  const good = {
    ...cafe,
    servesCuisine: "Coffee",
    acceptsReservations: false,
    priceRange: "££",
    openingHours: "Mo-Fr 07:00-17:00",
    telephone: "+44 113 496 0000",
    hasMenu: {
      "@type": "Menu",
      hasMenuItem: [{ "@type": "MenuItem", name: "Latte", offers: { "@type": "Offer", price: "3.20" } }]
    }
  };
  const clean = run([page("/menu", { schema: [good] })]);
  assert.deepEqual(
    clean.filter((item) => /[Rr]estaurant|[Mm]enu/.test(item.title)).map((item) => item.title),
    []
  );
  const audit = buildVerticalAudit({ url: ORIGIN, pages: [page("/menu", { schema: [good] })], findings: [] });
  assert.equal(audit.verticals.find((item) => item.id === "restaurants")?.pages, 1);
});
