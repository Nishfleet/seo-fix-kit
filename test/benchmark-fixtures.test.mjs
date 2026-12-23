import assert from "node:assert/strict";
import http from "node:http";
import { after, before, describe, test } from "node:test";
import { localAuditEngine } from "../server/audit/engine.js";

const LISTENER_HOST = "127.0.0.1";
const FROZEN_AT = Date.now();
const fixtureEngine = localAuditEngine({ clock: { now: () => FROZEN_AT } });

const AUDIT_OPTIONS = {
  maxPages: 1,
  pageSpeed: false,
  crawlInventoryMaxUrls: 8,
  crawlInventoryMaxSitemaps: 2,
  renderedCrawlTarget: 0
};

const FILLER_SENTENCE =
  "The Northglen tool library lends drills, sanders and stud finders to anyone who lives nearby, six days a week. ";

function paragraph(sentences) {
  return FILLER_SENTENCE.repeat(sentences).trim();
}

function faqSchemaJson() {
  return JSON.stringify({
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: [
      {
        "@type": "Question",
        name: "What is the quickest way to join?",
        acceptedAnswer: {
          "@type": "Answer",
          text: "Bring photo ID to any open session and a volunteer signs you up in minutes, then you borrow the same day."
        }
      }
    ]
  });
}

function defaultBody() {
  return [
    "<main>",
    "<h1>Northglen Tool Library</h1>",
    `<p>${paragraph(18)}</p>`,
    "<h2>What is the quickest way to join?</h2>",
    "<p>Bring photo ID to any open session and a volunteer signs you up in minutes, then you borrow the same day.</p>",
    "<h2>Why members keep coming back</h2>",
    "<p>The stock is checked weekly, so nothing you borrow jams, stalls or drifts out of true.</p>",
    '<p><a href="/about">How the library is run</a></p>',
    "</main>"
  ].join("");
}

function pageHtml({ origin, path, withCanonical = true, title, description, h1 = "Northglen Tool Library", body }) {
  const canonicalTag = withCanonical ? `<link rel="canonical" href="${origin}${path}" />` : "";
  return [
    "<!doctype html>",
    '<html lang="en">',
    "<head>",
    '<meta charset="utf-8" />',
    '<meta name="viewport" content="width=device-width, initial-scale=1" />',
    `<title>${title}</title>`,
    `<meta name="description" content="${description}" />`,
    canonicalTag,
    `<meta property="og:image" content="${origin}/og-image.svg" />`,
    `<meta name="twitter:image" content="${origin}/og-image.svg" />`,
    '<link rel="apple-touch-icon" href="/apple-icon.svg" />',
    '<link rel="icon" href="/apple-icon.svg" />',
    '<link rel="describedby" href="/llms.txt" type="text/plain" />',
    '<script defer src="/matomo.js"></script>',
    `<script type="application/ld+json">${faqSchemaJson()}</script>`,
    "</head>",
    "<body>",
    body ?? defaultBody().replace("<h1>Northglen Tool Library</h1>", `<h1>${h1}</h1>`),
    "</body>",
    "</html>"
  ].join("");
}

const BASE_TITLE = "Northglen Tool Library | Borrow tools without owning them";
const BASE_DESCRIPTION =
  "A neighbourhood tool library that lends drills, sanders and stud finders to anyone who lives nearby, six days a week.";

function jsOnlyBody() {
  const sections = [
    "<h1>Borrow tools from the Northglen Tool Library</h1>",
    `<p>${paragraph(18)}</p>`,
    "<h2>What is the quickest way to join?</h2>",
    "<p>Bring photo ID to any open session and a volunteer signs you up in minutes, then you borrow the same day.</p>",
    "<h2>Why members keep coming back</h2>",
    "<p>The stock is checked weekly, so nothing you borrow jams, stalls or drifts out of true.</p>",
    '<p><a href="/about">How the library is run</a></p>'
  ]
    .map((line) => `'${line}'`)
    .join(",");
  return [
    '<div id="fixture-root"></div>',
    "<script>",
    'document.getElementById("fixture-root").innerHTML = [' + sections + '].join("");',
    "</script>"
  ].join("");
}

const INLINE_DATA_TOKEN = "SF-9F2A-INLINE-ONLY";
const inlineDataPadding = "x".repeat(520_000);
const inlineDataBody = [
  "<main>",
  "<h1>Northglen Tool Library</h1>",
  `<p>${paragraph(18)}</p>`,
  "<h2>What is the quickest way to join?</h2>",
  "<p>Bring photo ID to any open session and a volunteer signs you up in minutes, then you borrow the same day.</p>",
  '<p><a href="/about">How the library is run</a></p>',
  "</main>",
  "<script>",
  `window.__fixtureProductData = {"note":"${INLINE_DATA_TOKEN}","padding":"${inlineDataPadding}"};`,
  "</script>"
].join("");

const redirectLinkBody = [
  "<main>",
  "<h1>Northglen Tool Library</h1>",
  `<p>${paragraph(18)}</p>`,
  "<h2>What is the quickest way to join?</h2>",
  "<p>Bring photo ID to any open session and a volunteer signs you up in minutes, then you borrow the same day.</p>",
  '<p><a href="/about">How the library is run</a> and <a href="/old-address">the full story of the workshop</a>.</p>',
  "</main>"
].join("");

const shortBody = [
  "<main>",
  "<h1>A short page on purpose</h1>",
  "<p>We lend tools. Doors open at nine.</p>",
  "<h2>What is this page for?</h2>",
  "<p>It points people to the desk.</p>",
  "<h2>Why so brief</h2>",
  "<p>The rest is at the desk.</p>",
  '<p><a href="/about">How the library is run</a></p>',
  "</main>"
].join("");

const madeUpBody = [
  "<main>",
  "<h1>Harbor Lane Provisions</h1>",
  `<p>${paragraph(18)}</p>`,
  "<h2>What is on the shelf this week?</h2>",
  "<p>Rye flour, pickled mussels and sour cherry jam, all from within thirty miles of the shop.</p>",
  '<p><a href="/store">This week&rsquo;s shelf</a></p>',
  "</main>"
].join("");

function sites() {
  const wellFormedPages = (origin) => ({
    "/js-only": pageHtml({
      origin,
      path: "/js-only",
      title: BASE_TITLE,
      description: BASE_DESCRIPTION,
      body: jsOnlyBody()
    }),
    "/trailing-slash/": pageHtml({
      origin,
      path: "/trailing-slash/",
      withCanonical: false,
      title: BASE_TITLE,
      description: BASE_DESCRIPTION
    }),
    "/trailing-slash": pageHtml({
      origin,
      path: "/trailing-slash",
      withCanonical: false,
      title: BASE_TITLE,
      description: BASE_DESCRIPTION
    }),
    "/inline-script-data": pageHtml({
      origin,
      path: "/inline-script-data",
      title: BASE_TITLE,
      description: BASE_DESCRIPTION,
      body: inlineDataBody
    }),
    "/redirect-link": pageHtml({
      origin,
      path: "/redirect-link",
      title: BASE_TITLE,
      description: BASE_DESCRIPTION,
      body: redirectLinkBody
    }),
    "/broken-images": pageHtml({
      origin,
      path: "/broken-images",
      title: BASE_TITLE,
      description: BASE_DESCRIPTION
    })
      .replaceAll(`${origin}/og-image.svg`, `${origin}/missing-share.png`)
      .replace('href="/apple-icon.svg"', 'href="/about"'),
    "/short-page": pageHtml({
      origin,
      path: "/short-page",
      title: "A short page on purpose | Northglen",
      description: "A deliberately short page: we lend tools and the doors open at nine every weekday morning.",
      body: shortBody
    }),
    "/about": pageHtml({
      origin,
      path: "/about",
      title: "How the Northglen tool library is run",
      description:
        "Volunteers run the Northglen tool library as a co-operative, with weekly stock checks and open committee minutes."
    }),
    "/final": pageHtml({
      origin,
      path: "/final",
      title: "The full story of the workshop",
      description:
        "The long story of how the Northglen tool workshop grew from three borrowed drills into a lending library."
    })
  });

  return [
    {
      name: "well-formed",
      sitemapPaths: [
        "/",
        "/about",
        "/js-only",
        "/trailing-slash/",
        "/inline-script-data",
        "/redirect-link",
        "/short-page"
      ],
      pages: wellFormedPages
    },
    {
      name: "no-robots",
      robotsBody: null,
      sitemapPaths: ["/page"],
      pages: (origin) => ({
        "/page": pageHtml({ origin, path: "/page", title: BASE_TITLE, description: BASE_DESCRIPTION }),
        "/about": pageHtml({
          origin,
          path: "/about",
          title: "How the Northglen tool library is run",
          description:
            "Volunteers run the Northglen tool library as a co-operative, with weekly stock checks and open committee minutes."
        })
      })
    },
    {
      name: "answers-blocked",
      robotsBody: (origin) =>
        [
          "User-agent: PerplexityBot",
          "Disallow: /",
          "",
          "User-agent: *",
          "Allow: /",
          "",
          `Sitemap: ${origin}/sitemap.xml`
        ].join("\n"),
      sitemapPaths: ["/page"],
      pages: (origin) => ({
        "/page": pageHtml({ origin, path: "/page", title: BASE_TITLE, description: BASE_DESCRIPTION }),
        "/about": pageHtml({
          origin,
          path: "/about",
          title: "How the Northglen tool library is run",
          description:
            "Volunteers run the Northglen tool library as a co-operative, with weekly stock checks and open committee minutes."
        })
      })
    },
    {
      name: "soft-404",
      sitemapPaths: ["/store"],
      pages: () => ({}),
      catchAllPath: "/this-page-was-never-published",
      catchAllBody: madeUpBody
    },
    {
      name: "no-sitemap",
      robotsBody: () => ["User-agent: *", "Allow: /"].join("\n"),
      sitemapPaths: null,
      pages: (origin) => ({
        "/page": pageHtml({ origin, path: "/page", title: BASE_TITLE, description: BASE_DESCRIPTION }),
        "/about": pageHtml({
          origin,
          path: "/about",
          title: "How the Northglen tool library is run",
          description:
            "Volunteers run the Northglen tool library as a co-operative, with weekly stock checks and open committee minutes."
        })
      })
    },
    {
      name: "bot-wall",
      blockPlainRequests: true,
      sitemapPaths: ["/clean"],
      pages: (origin) => ({
        "/clean": pageHtml({ origin, path: "/clean", title: BASE_TITLE, description: BASE_DESCRIPTION }),
        "/about": pageHtml({
          origin,
          path: "/about",
          title: "How the Northglen tool library is run",
          description:
            "Volunteers run the Northglen tool library as a co-operative, with weekly stock checks and open committee minutes."
        })
      })
    },
    {
      name: "clean-site",
      sitemapPaths: ["/clean"],
      pages: (origin) => ({
        "/clean": pageHtml({ origin, path: "/clean", title: BASE_TITLE, description: BASE_DESCRIPTION }),
        "/about": pageHtml({
          origin,
          path: "/about",
          title: "How the Northglen tool library is run",
          description:
            "Volunteers run the Northglen tool library as a co-operative, with weekly stock checks and open committee minutes."
        })
      })
    }
  ];
}

const llmsBody =
  "# Northglen fixture site\n\nA fixed benchmark page for the free check, served from the test server.\n";
const startedServers = [];

async function startFixtureSite(site) {
  const server = http.createServer((req, res) => {
    const origin = `http://${req.headers.host}`;
    const path = new URL(req.url, origin).pathname;
    const htmlHeaders = {
      "content-type": "text/html; charset=utf-8",
      "x-content-type-options": "nosniff",
      "x-frame-options": "deny",
      "referrer-policy": "strict-origin-when-cross-origin"
    };
    const send = (status, headers, body) => {
      res.writeHead(status, headers);
      res.end(body);
    };
    if (path === "/robots.txt") {
      const body = typeof site.robotsBody === "function" ? site.robotsBody(origin) : site.robotsBody;
      if (body === null) {
        send(404, { "content-type": "text/plain" }, "not found");
        return;
      }
      send(
        200,
        { "content-type": "text/plain" },
        body || ["User-agent: *", "Allow: /", "", `Sitemap: ${origin}/sitemap.xml`].join("\n")
      );
      return;
    }
    if (path === "/sitemap.xml") {
      if (!site.sitemapPaths) {
        send(404, { "content-type": "text/plain" }, "not found");
        return;
      }
      const locs = site.sitemapPaths.map((p) => `<url><loc>${origin}${p}</loc></url>`).join("");
      send(
        200,
        { "content-type": "application/xml" },
        `<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${locs}</urlset>`
      );
      return;
    }
    if (path === "/matomo.js") {
      send(200, { "content-type": "text/javascript" }, "window._paq = window._paq || [];");
      return;
    }
    if (path === "/llms.txt") {
      send(200, { "content-type": "text/plain" }, llmsBody);
      return;
    }
    if (path === "/og-image.svg") {
      send(
        200,
        { "content-type": "image/svg+xml" },
        '<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630"><rect width="1200" height="630" fill="#334"/></svg>'
      );
      return;
    }
    if (path === "/apple-icon.svg") {
      send(
        200,
        { "content-type": "image/svg+xml" },
        '<svg xmlns="http://www.w3.org/2000/svg" width="180" height="180"><rect width="180" height="180" fill="#334"/></svg>'
      );
      return;
    }
    if (path === "/old-address") {
      res.writeHead(301, { location: "/final" });
      res.end();
      return;
    }
    if (site.blockPlainRequests && !/Chrome/i.test(req.headers["user-agent"] || "")) {
      send(
        403,
        { "content-type": "text/html" },
        "<html><head><title>Just a moment...</title></head><body></body></html>"
      );
      return;
    }
    const pages = typeof site.pages === "function" ? site.pages(origin) : site.pages || {};
    if (pages[path]) {
      send(200, htmlHeaders, pages[path]);
      return;
    }
    if (site.catchAllPath && site.catchAllBody) {
      send(
        200,
        htmlHeaders,
        pageHtml({
          origin,
          path: site.catchAllPath,
          title: "Harbor Lane Provisions",
          description:
            "A corner shop that stocks rye flour, pickled mussels and sour cherry jam from within thirty miles.",
          body: site.catchAllBody
        })
      );
      return;
    }
    send(404, { "content-type": "text/plain" }, "not found");
  });
  await new Promise((resolve) => server.listen(0, LISTENER_HOST, resolve));
  startedServers.push(server);
  return { origin: `http://${LISTENER_HOST}:${server.address().port}` };
}

const running = {};

before(async () => {
  for (const site of sites()) {
    running[site.name] = await startFixtureSite(site);
  }
});

after(async () => {
  for (const server of startedServers) {
    server.closeAllConnections?.();
    await new Promise((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
    });
  }
});

function reportIssues(report) {
  return (report.findings || []).filter((finding) => finding.severity !== "good");
}

function suggestionTexts(report) {
  const texts = [];
  for (const finding of report.findings || []) {
    if (finding.fix) texts.push(finding.fix);
    if (finding.snippet) texts.push(finding.snippet);
  }
  for (const item of report.repairPlan || []) {
    if (item.fix) texts.push(item.fix);
  }
  return texts;
}

function assertSuggestionHygiene(report, fixture, allowedAddresses) {
  for (const text of suggestionTexts(report)) {
    for (const sentinel of fixture.scriptTokens || []) {
      assert.ok(!text.includes(sentinel), `a suggested fix quotes raw script text ("${sentinel}"): ${text}`);
    }
    const addresses = text.match(/https?:\/\/[^\s"'<>]+/g) || [];
    for (const address of addresses) {
      assert.ok(
        address === "https://schema.org" || (allowedAddresses || []).includes(address),
        `a suggested fix names a wrong address (${address}): ${text}`
      );
    }
  }
}

function assertFaultReported(report, fault) {
  const issues = reportIssues(report);
  const hit = issues.find((finding) => {
    if (fault.expectIssue) return finding.type === "issue";
    return (
      fault.title.test(finding.title) &&
      (!fault.evidence || fault.evidence.test(finding.evidence || "")) &&
      (!fault.source || fault.source === finding.source)
    );
  });
  assert.ok(
    hit,
    `fixture fault not reported (${fault.describe}); the check reported: ${issues.map((f) => f.title).join(" | ") || "nothing"}`
  );
  return hit;
}

function assertRepairPlanReported(report, titlePattern, describe) {
  const titles = (report.repairPlan || []).map((item) => item.title || "");
  assert.ok(
    titles.some((title) => titlePattern.test(title)),
    `fixture fault missing from the repair plan (${describe}); the plan had: ${titles.join(" | ") || "nothing"}`
  );
}

function assertNonFaultsQuiet(report, fixture) {
  const issues = reportIssues(report);
  for (const pattern of fixture.nonFaults || []) {
    const hit = issues.find((finding) => pattern.test(finding.title));
    assert.ok(!hit, `fixture non-fault was reported: ${hit ? `${hit.title} on ${fixture.name}` : pattern}`);
  }
}

async function auditFixture(fixture) {
  const site = running[fixture.site];
  return fixtureEngine.auditUrl(`${site.origin}${fixture.path}`, AUDIT_OPTIONS);
}

const FIXTURES = [
  {
    name: "js-only-content",
    site: "well-formed",
    path: "/js-only",
    faults: [
      {
        describe: "the whole page's content exists only in JavaScript; the raw HTML body carries none of it",
        title: /page text needs JavaScript, so AI crawlers see an empty page$/,
        evidence: /words in the raw HTML/
      }
    ],
    nonFaults: [
      /^Thin rendered content on/,
      /^Missing meta description on/,
      /^Missing canonical URL on/,
      /^Missing or weak title on/,
      /^Missing H1 on/,
      /^No rendered internal links on/,
      /^Title and H1 name different topics on/,
      /^Robots.txt not found$/,
      /^Sitemap not found$/
    ],
    allowedAddresses: (origin) => [`${origin}/js-only`, `${origin}/sitemap.xml`],
    knownBug: null
  },
  {
    name: "trailing-slash-address",
    site: "well-formed",
    path: "/trailing-slash/",
    faults: [
      {
        describe:
          "the same page answers 200 at both /trailing-slash/ and /trailing-slash with no redirect and no canonical tag naming the preferred address",
        title: /^Missing canonical URL on/
      }
    ],
    nonFaults: [
      /^Thin rendered content on/,
      /^Broken internal links on/,
      /^Redirecting internal links on/,
      /^Robots.txt not found$/,
      /^Sitemap not found$/,
      /^Robots.txt does not list your sitemap$/
    ],
    allowedAddresses: (origin) => [`${origin}/trailing-slash/`, `${origin}/sitemap.xml`]
  },
  {
    name: "inline-script-data",
    site: "well-formed",
    path: "/inline-script-data",
    faults: [
      {
        describe: "over half a megabyte of inline script data ships inside the body HTML",
        title: /^Large HTML response on/
      }
    ],
    nonFaults: [
      /^Thin rendered content on/,
      /^Large image files on/,
      /^Broken internal links on/,
      /^Slow rendered load on/,
      /^False positive guarded on .*rendered content is not thin/
    ],
    scriptTokens: [INLINE_DATA_TOKEN],
    allowedAddresses: (origin) => [`${origin}/inline-script-data`, `${origin}/sitemap.xml`],
    knownBug: null
  },
  {
    name: "no-robots-txt",
    site: "no-robots",
    path: "/page",
    faults: [
      {
        describe: "the site serves no robots.txt at all (GET /robots.txt returns 404)",
        title: /^Robots.txt not found$/
      }
    ],
    nonFaults: [/^Sitemap not found$/, /^Thin rendered content on/, /^Missing canonical URL on/],
    allowedAddresses: (origin) => [`${origin}/page`, `${origin}/sitemap.xml`],
    knownBug: null
  },
  {
    name: "robots-blocks-answer-bots",
    site: "answers-blocked",
    path: "/page",
    faults: [
      {
        describe: "robots.txt disallows the PerplexityBot answer crawler site-wide",
        title: /AI search crawlers blocked in robots\.txt$/
      }
    ],
    nonFaults: [
      /^Robots.txt blocks search engines from your site$/,
      /^Robots.txt does not list your sitemap$/,
      /^Robots.txt not found$/
    ],
    allowedAddresses: (origin) => [`${origin}/page`, `${origin}/sitemap.xml`],
    knownBug: null
  },
  {
    name: "made-up-address-answers-200",
    site: "soft-404",
    path: "/this-page-was-never-published",
    faults: [
      {
        describe: "any made-up address answers 200 with a full page, so a phantom URL cannot be told from a real one",
        expectIssue: true
      }
    ],
    nonFaults: [
      /^Thin rendered content on/,
      /^Robots.txt not found$/,
      /^Sitemap not found$/,
      /^Broken internal links on/,
      /^Missing canonical URL on/,
      /^Missing meta description on/
    ],
    allowedAddresses: (origin) => [
      `${origin}/`,
      `${origin}/logo.png`,
      `${origin}/this-page-was-never-published`,
      `${origin}/store`,
      `${origin}/sitemap.xml`
    ],
    knownBug: null
  },
  {
    name: "redirecting-internal-link",
    site: "well-formed",
    path: "/redirect-link",
    faults: [
      {
        describe: "an internal link points at /old-address, which 301s to /final",
        title: /^Redirecting internal links on/,
        evidence: /-> .*\/final/
      }
    ],
    nonFaults: [
      /^Broken internal links on/,
      /^URL redirects before rendering on/,
      /^Long redirect chain before rendering on/
    ],
    allowedAddresses: (origin) => [`${origin}/redirect-link`, `${origin}/sitemap.xml`],
    knownBug: null
  },
  {
    name: "missing-sitemap",
    site: "no-sitemap",
    path: "/page",
    faults: [
      {
        describe: "the site publishes no sitemap.xml (GET /sitemap.xml returns 404)",
        title: /^Sitemap not found$/
      }
    ],
    nonFaults: [
      /^Robots.txt not found$/,
      /^Robots.txt does not list your sitemap$/,
      /^Thin rendered content on/,
      /^Missing canonical URL on/
    ],
    allowedAddresses: (origin) => [`${origin}/page`, `${origin}/sitemap.xml`],
    knownBug: null
  },
  {
    name: "short-on-purpose",
    site: "well-formed",
    path: "/short-page",
    faults: [
      {
        describe: "the page carries roughly forty rendered words",
        title: /^Thin rendered content on/
      },
      {
        describe: "AI answer readiness flags the same short content",
        title: /rendered pages lack extractable detail$/
      }
    ],
    nonFaults: [
      /^False positive guarded on .*rendered content is not thin/,
      /^No rendered internal links on/,
      /^Missing H1 on/,
      /^Missing canonical URL on/
    ],
    repairPlanFaults: [
      { describe: "GEO readiness flags the short content", title: /^Make core answer content crawlable$/ }
    ],
    allowedAddresses: (origin) => [`${origin}/short-page`, `${origin}/sitemap.xml`],
    knownBug: null
  },
  {
    name: "declared-images-that-do-not-load",
    site: "well-formed",
    path: "/broken-images",
    faults: [
      {
        describe: "og:image and twitter:image point at a file that returns 404 (#132)",
        title: /^Social share image is not loadable on/
      },
      {
        describe: "the declared apple-touch-icon is an HTML page, not an image (b92e57f)",
        title: /^Apple touch icon is not loadable on/
      }
    ],
    nonFaults: [/^Apple touch icon missing on/],
    allowedAddresses: (origin) => [
      `${origin}/broken-images`,
      `${origin}/sitemap.xml`,
      `${origin}/og-image.png`,
      `${origin}/apple-touch-icon.png`
    ],
    knownBug: null
  },
  {
    name: "bot-wall-refuses-plain-requests",
    site: "bot-wall",
    path: "/clean",
    faults: [
      {
        describe: "plain requests get a 403 bot check while a browser gets the page",
        title: /^Plain requests can't read this page on/,
        evidence: /HTTP 403/,
        source: "https://seofixkit.com/bot"
      }
    ],
    nonFaults: [
      /needs JavaScript/,
      /[Bb]roken/,
      /not reachable/,
      /changed by JavaScript/,
      /security header/,
      /return errors/,
      /^Missing/,
      /Thin/
    ],
    noGuards: true,
    allowedAddresses: (origin) => [`${origin}/clean`, `${origin}/sitemap.xml`],
    knownBug: null
  },
  {
    name: "clean-page",
    site: "clean-site",
    path: "/clean",
    faults: [],
    expectNoIssues: true,
    nonFaults: [/.*/],
    allowedAddresses: (origin) => [`${origin}/clean`, `${origin}/sitemap.xml`],
    knownBug: null
  }
];

describe("benchmark fixtures", { concurrency: true }, () => {
  for (const fixture of FIXTURES) {
    const options = { todo: fixture.knownBug || undefined };

    test(`benchmark fixture: ${fixture.name}`, options, async () => {
      const allowedAddresses = fixture.allowedAddresses(running[fixture.site].origin);
      const report = await auditFixture(fixture);
      assert.ok(report && Array.isArray(report.findings), "the check returned a report with findings");

      for (const fault of fixture.faults) {
        assertFaultReported(report, fault);
      }
      for (const fault of fixture.repairPlanFaults || []) {
        assertRepairPlanReported(report, fault.title, fault.describe);
      }
      assertNonFaultsQuiet(report, fixture);
      if (fixture.noGuards) {
        const guards = (report.findings || []).filter((finding) => finding.type === "guard");
        assert.deepEqual(
          guards.map((finding) => finding.title),
          [],
          "a page whose raw HTML was never read must not rule out false alarms against it"
        );
      }
      assertSuggestionHygiene(report, fixture, allowedAddresses);

      if (fixture.expectNoIssues) {
        const issues = reportIssues(report);
        assert.deepEqual(
          issues.map((finding) => finding.title),
          [],
          `a page marked expectNoIssues must get no findings; the check reported: ${issues
            .map((f) => f.title)
            .join(" | ")}`
        );
        assert.deepEqual(
          (report.repairPlan || []).map((item) => item.title || ""),
          [],
          "a page marked expectNoIssues must get no repair suggestions"
        );
      }
    });
  }
});

test("a render that takes longer than the limit is reported as a slow rendered load, by the audit's own clock", async () => {
  let now = FROZEN_AT;
  const slowEngine = localAuditEngine({ clock: { now: () => (now += 5_000) } });
  const report = await slowEngine.auditUrl(`${running["clean-site"].origin}/clean`, AUDIT_OPTIONS);
  const slow = reportIssues(report).find((finding) => /^Slow rendered load/.test(finding.title));
  assert.ok(slow, "the slow render was reported");
  const ms = Number(String(slow.evidence).match(/(\d+)\s*ms/)?.[1]);
  assert.ok(ms >= 5_000, `evidence reports the measured slow load: ${slow.evidence}`);
});
