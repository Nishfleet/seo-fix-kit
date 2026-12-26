import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import test from "node:test";
import {
  buildRedirectMap,
  legacyUrls,
  loosePath,
  parseWaybackUrls,
  redirectExport,
  stagingDiff
} from "../shared/migration-kit.js";
import { saveConnection } from "../worker/lib/fix-connections.js";
import { buildSiteMigration, pushShopifyRedirects } from "../worker/routes/site-migration.js";
import { createTestD1 } from "./support/d1.mjs";

const page = (url, extra = {}) => ({
  url,
  status: 200,
  indexable: true,
  title: "",
  h1: "",
  description: "",
  wordCount: 400,
  internalLinks: 10,
  schemaTypes: [],
  score: 90,
  ...extra
});

const oldSite = {
  url: "https://old.example/",
  pageSummaries: [
    page("https://old.example/", { title: "Acme widgets" }),
    page("https://old.example/About.html", { title: "About Acme" }),
    page("https://old.example/blog/blue-widget-guide", { title: "Blue widget guide" }),
    page("https://old.example/products/garden-hose-reel", { title: "Garden hose reel with auto rewind" }),
    page("https://old.example/team/bios", { title: "Our staff" })
  ],
  searchPerformance: {
    pages: [
      { url: "https://www.old.example/old-promo?id=7", clicks: 40 },
      { url: "https://other.example/not-ours", clicks: 99 }
    ]
  },
  backlinkAudit: {
    rows: [{ targetUrl: "https://old.example/blog/blue-widget-guide" }, { targetUrl: "https://old.example/logo.png" }]
  },
  crawlInventory: { sampleUrls: [{ url: "https://old.example/press/kit" }] }
};

const newSite = {
  url: "https://new.example/",
  pageSummaries: [
    page("https://new.example/", { title: "Acme widgets" }),
    page("https://new.example/about", { title: "About Acme" }),
    page("https://new.example/guides/blue-widget-guide", { title: "Blue widget guide" }),
    page("https://new.example/shop/hose-reels", { title: "Garden hose reel, auto rewind", h1: "Garden hose reels" }),
    page("https://new.example/press", { title: "Press" }),
    page("https://new.example/team", { title: "Team" })
  ]
};

test("legacy addresses come from the crawl, Search Console, backlinks, sitemaps, the Wayback Machine and a pasted list", () => {
  const urls = legacyUrls(oldSite, {
    extraUrls: ["/gone-page", "https://elsewhere.example/x"],
    archiveUrls: ["http://old.example/2014/old-news", "https://old.example/app.js"]
  });
  const byPath = Object.fromEntries(urls.map((entry) => [entry.path, entry]));
  assert.equal(urls[0].path, "/old-promo?id=7", "the page with search clicks comes first");
  assert.deepEqual(byPath["/blog/blue-widget-guide"].sources, ["crawl", "links"]);
  assert.equal(byPath["/blog/blue-widget-guide"].backlinks, 1);
  assert.ok(byPath["/press/kit"].sources.includes("sitemap"));
  assert.ok(byPath["/gone-page"].sources.includes("list"));
  assert.deepEqual(byPath["/2014/old-news"].sources, ["archive"]);
  assert.equal(byPath["/logo.png"].file, true, "images stay in the map, as Google's site-move guide asks");
  assert.ok(!urls.some((entry) => /other\.example|elsewhere|\.js$/.test(entry.url)));
});

test("Wayback CDX rows become unique addresses", () => {
  const payload = [
    ["original"],
    ["http://old.example:80/a"],
    ["http://old.example:80/a"],
    ["https://old.example/b"],
    ["junk"]
  ];
  assert.deepEqual(parseWaybackUrls(payload), ["http://old.example/a", "https://old.example/b"]);
  assert.deepEqual(parseWaybackUrls({}), []);
});

test("images and PDFs map one to one, never to a page", () => {
  const before = {
    url: "https://old.example/",
    pageSummaries: [
      page("https://old.example/", { images: ["https://old.example/img/hero.jpg", "https://old.example/img/team.png"] })
    ],
    crawlInventory: { sampleUrls: [{ url: "https://old.example/files/menu.pdf" }] }
  };
  const after = {
    url: "https://new.example/",
    pageSummaries: [page("https://new.example/", { images: ["https://new.example/assets/hero.jpg"] })]
  };
  const map = buildRedirectMap(legacyUrls(before), after);
  const to = Object.fromEntries(map.rows.map((row) => [row.from, row]));
  assert.equal(to["/img/hero.jpg"].to, "/assets/hero.jpg");
  assert.equal(to["/img/hero.jpg"].confidence, "high");
  assert.equal(to["/files/menu.pdf"].toUrl, "https://new.example/files/menu.pdf");
  assert.equal(to["/files/menu.pdf"].confidence, "low");
  assert.equal(map.files, 3);
  const same = buildRedirectMap(
    legacyUrls(before),
    { ...before, pageSummaries: [page("https://old.example/new-home")] },
    { sameSite: true }
  );
  assert.equal(same.rows.find((row) => row.from === "/img/team.png").confidence, "none");
});

test("loose paths ignore case, trailing slashes, index files and extensions", () => {
  assert.equal(loosePath("/About.html"), "/about");
  assert.equal(loosePath("/blog/index.php"), "/blog");
  assert.equal(loosePath("/blog/"), "/blog");
  assert.equal(loosePath("/"), "/");
});

test("old addresses map to the right new page, never to the homepage", () => {
  const map = buildRedirectMap(legacyUrls(oldSite, { extraUrls: ["/zzz-unrelated-qqq"] }), newSite);
  const to = Object.fromEntries(map.rows.map((row) => [row.from, row]));
  assert.equal(to["/"].to, "/");
  assert.equal(to["/About.html"].to, "/about");
  assert.equal(to["/About.html"].confidence, "high");
  assert.equal(to["/blog/blue-widget-guide"].to, "/guides/blue-widget-guide");
  assert.equal(to["/products/garden-hose-reel"].to, "/shop/hose-reels");
  assert.ok(["medium", "low"].includes(to["/products/garden-hose-reel"].confidence));
  assert.equal(to["/press/kit"].to, "/press", "falls back to the parent section");
  assert.equal(to["/press/kit"].confidence, "low");
  assert.equal(to["/zzz-unrelated-qqq"].confidence, "none");
  assert.equal(to["/zzz-unrelated-qqq"].to, "");
  assert.ok(!map.rows.some((row) => row.from !== "/" && row.to === "/"));
});

test("on the same site, pages that kept their address need no redirect", () => {
  const before = { ...oldSite, url: "https://old.example/" };
  const after = {
    url: "https://old.example/",
    pageSummaries: [page("https://old.example/"), page("https://old.example/about-us", { title: "About Acme" })]
  };
  const map = buildRedirectMap(legacyUrls(before), after, { sameSite: true });
  assert.equal(map.counts.keep, 1);
  assert.ok(!map.rows.some((row) => row.from === "/"));
});

test("redirect rules export for nginx, Apache, Netlify, Cloudflare and CSV", () => {
  const map = buildRedirectMap(legacyUrls(oldSite), newSite);
  assert.match(
    redirectExport(map, "nginx"),
    /location = \/About\.html \{ return 301 https:\/\/new\.example\/about; \}/
  );
  assert.match(
    redirectExport(map, "apache"),
    /RewriteRule \^About\\\.html\$ https:\/\/new\.example\/about \[R=301,L\]/
  );
  const promo = buildRedirectMap(legacyUrls(oldSite), {
    url: newSite.url,
    pageSummaries: [page("https://new.example/old-promo/")]
  });
  assert.match(
    redirectExport(promo, "apache"),
    /RewriteCond %\{QUERY_STRING\} \^id=7\$\nRewriteRule \^old-promo\$ https:\/\/new\.example\/old-promo\/\? \[R=301,L\]/
  );
  assert.match(redirectExport(map, "netlify"), /^\/About\.html https:\/\/new\.example\/about 301$/m);
  assert.match(redirectExport(map, "cloudflare"), /^https:\/\/old\.example\/[^,]*,https:\/\/new\.example\/[^,]*,301$/m);
  assert.match(
    redirectExport(map, "shopify"),
    /^Redirect from,Redirect to\n[\s\S]*^\/About\.html,https:\/\/new\.example\/about$/m
  );
  const vercel = JSON.parse(redirectExport(map, "vercel"));
  assert.deepEqual(
    vercel.redirects.find((rule) => rule.source === "/About.html"),
    {
      source: "/About.html",
      destination: "https://new.example/about",
      permanent: true
    }
  );
  assert.ok(!vercel.redirects.some((rule) => rule.source.includes("?")));
  assert.match(redirectExport(map, "next"), /async redirects\(\)[\s\S]*source: "\/About\.html"/);
  const csv = redirectExport(map, "csv");
  assert.match(csv, /^old_url,new_url,confidence,reason,clicks,backlinks/);
  assert.equal(csv.split("\n").length, map.rows.length + 1);
});

test("staging diff flags missing pages, lost titles, noindex, less text and removed markup", () => {
  const live = {
    url: "https://example.com/",
    pageSummaries: [
      page("https://example.com/", { title: "Home", schemaTypes: ["Organization"] }),
      page("https://example.com/pricing", { title: "Pricing", wordCount: 900 }),
      page("https://example.com/contact", { title: "Contact" })
    ]
  };
  const staging = {
    url: "https://staging.example.com/",
    pageSummaries: [
      page("https://staging.example.com/", { title: "Home" }),
      page("https://staging.example.com/pricing/", {
        title: "",
        wordCount: 300,
        indexable: false,
        indexabilityReasons: ["noindex"]
      }),
      page("https://staging.example.com/new-thing", { title: "New" })
    ]
  };
  const diff = stagingDiff(live, staging);
  assert.deepEqual(
    diff.missing.map((item) => item.path),
    ["/contact"]
  );
  assert.deepEqual(diff.added, ["/new-thing"]);
  assert.equal(diff.matched, 2);
  const pricing = diff.pages.find((item) => item.path === "/pricing/");
  assert.deepEqual(pricing.changes.map((change) => change.field).sort(), ["indexable", "title", "wordCount"]);
  assert.equal(diff.pages[0].path, "/pricing/", "the page with a critical change comes first");
  const home = diff.pages.find((item) => item.path === "/");
  assert.equal(home.changes[0].field, "schemaTypes");
});

test("the page comparison follows pages to their new address", () => {
  const map = buildRedirectMap(legacyUrls(oldSite), newSite);
  const diff = stagingDiff(oldSite, newSite, map.rows);
  assert.equal(diff.moved, 2);
  assert.deepEqual(diff.missing.map((item) => item.path).sort(), ["/team/bios"]);
  assert.ok(!diff.added.includes("/guides/blue-widget-guide"));
  const reel = diff.pages.find((item) => item.from === "/products/garden-hose-reel");
  assert.equal(reel.path, "/shop/hose-reels");
});

test("a staging site that blocks search everywhere is reported once, not on every page", () => {
  const live = {
    url: "https://example.com/",
    pageSummaries: [page("https://example.com/a", { title: "A" }), page("https://example.com/b", { title: "B" })]
  };
  const staging = {
    url: "https://staging.example.com/",
    pageSummaries: [
      page("https://staging.example.com/a", { title: "A", indexable: false }),
      page("https://staging.example.com/b", { title: "B", indexable: false })
    ]
  };
  const diff = stagingDiff(live, staging);
  assert.equal(diff.stagingBlocked, true);
  assert.equal(diff.pages.length, 0);
});

function world() {
  const db = createTestD1();
  return {
    db,
    env: {
      WAITLIST_DB: db,
      REPORTS: {
        async get() {
          return null;
        },
        async put() {}
      }
    }
  };
}

function signIn({ db }, ownerEmail) {
  const token = randomBytes(32).toString("hex");
  const now = new Date().toISOString();
  db.insert("beta_sessions", {
    token_hash: createHash("sha256").update(token).digest("hex"),
    owner_email: ownerEmail,
    created_at: now,
    expires_at: new Date(Date.now() + 86_400_000).toISOString(),
    last_seen_at: now,
    access_mode: "self-serve"
  });
  return token;
}

function seed({ db }, id, ownerEmail, report) {
  const now = new Date().toISOString();
  db.insert("audit_reports", {
    id,
    url: report.url,
    origin: report.url.slice(0, -1),
    score: 80,
    summary_json: "{}",
    report_json: JSON.stringify({ id, score: 80, summary: {}, findings: [], ...report }),
    created_at: now,
    updated_at: now,
    owner_email: ownerEmail,
    owner_session_hash: "seeded",
    target_host: new URL(report.url).hostname,
    expires_at: new Date(Date.now() + 30 * 86_400_000).toISOString()
  });
}

const migrationRequest = (id, session, body) =>
  new Request(`https://seofixkit.com/api/reports/${id}/migration`, {
    method: "POST",
    headers: {
      cookie: `sfk_beta_session=${session}`,
      "cf-connecting-ip": "203.0.113.7",
      "content-type": "application/json"
    },
    body: JSON.stringify(body)
  });

test("the migration route maps the owner's old site to their new one and refuses other people's reports", async () => {
  const w = world();
  const owner = signIn(w, "owner@example.com");
  const other = signIn(w, "rival@example.org");
  seed(w, "old-example-migration-report-1", "owner@example.com", oldSite);
  seed(w, "new-example-migration-report-1", "owner@example.com", newSite);
  seed(w, "new-example-migration-report-2", "rival@example.org", newSite);
  const options = {
    archiveFetcher: async (url) => {
      assert.match(String(url), /^https:\/\/web\.archive\.org\/cdx\/search\/cdx\?url=old\.example%2F\*/);
      return Response.json([["original"], ["http://old.example/2012/launch-party"]]);
    },
    privateAddressResolver: () => false,
    fetcher: async (url) =>
      String(url).endsWith("robots.txt")
        ? new Response("", { status: 404 })
        : new Response("<urlset><url><loc>https://old.example/faq.html</loc></url></urlset>", {
            headers: { "content-type": "application/xml" }
          })
  };
  const response = await buildSiteMigration(
    migrationRequest("old-example-migration-report-1", owner, {
      compareReportId: "new-example-migration-report-1",
      extraUrls: "/about.html\n/pasted-only"
    }),
    w.env,
    options
  );
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.ok(body.sources.sitemap >= 2);
  assert.equal(body.sources.list, 2);
  assert.equal(body.sources.archive, 1);
  assert.ok(body.redirects.rows.some((row) => row.from === "/faq.html"));
  assert.equal(body.redirects.rows.find((row) => row.from === "/About.html").to, "/about");
  assert.equal(body.diff.livePages, 5);
  const theirs = await buildSiteMigration(
    migrationRequest("old-example-migration-report-1", owner, { compareReportId: "new-example-migration-report-2" }),
    w.env,
    options
  );
  assert.equal(theirs.status, 404);
  const stranger = await buildSiteMigration(
    migrationRequest("old-example-migration-report-1", other, { compareReportId: "new-example-migration-report-1" }),
    w.env,
    options
  );
  assert.equal(stranger.status, 404);
  const same = await buildSiteMigration(
    migrationRequest("old-example-migration-report-1", owner, { compareReportId: "old-example-migration-report-1" }),
    w.env,
    options
  );
  assert.equal(same.status, 400);
});

test("sure redirects go straight into the Shopify store that serves the old site", async () => {
  const w = world();
  w.env.FIX_APPLY_ENCRYPTION_KEY = randomBytes(32).toString("base64url");
  const owner = signIn(w, "owner@example.com");
  seed(w, "old-example-migration-report-9", "owner@example.com", oldSite);
  await saveConnection(w.env, {
    ownerEmail: "owner@example.com",
    provider: "shopify",
    siteHost: "old.example",
    accountLabel: "Old Example store",
    meta: { shop: "old-example.myshopify.com" },
    credentials: { accessToken: "shpat_test", refreshToken: "r", expiresAt: Date.now() + 86_400_000 }
  });
  const { connectionId } = await w.db
    .prepare("SELECT id AS connectionId FROM fix_connections WHERE owner_email = ?")
    .bind("owner@example.com")
    .first();
  const sent = [];
  const shopifyRequest = async (url, init) => {
    const { variables } = JSON.parse(init.body);
    sent.push(variables.redirect);
    assert.equal(init.headers["x-shopify-access-token"], "shpat_test");
    const taken = variables.redirect.path === "/taken";
    return Response.json({
      data: {
        urlRedirectCreate: {
          urlRedirect: taken ? null : { id: "gid://1" },
          userErrors: taken ? [{ message: "Path has already been taken" }] : []
        }
      }
    });
  };
  const push = (body) =>
    pushShopifyRedirects(
      new Request("https://seofixkit.com/api/reports/old-example-migration-report-9/migration/shopify", {
        method: "POST",
        headers: {
          cookie: `sfk_beta_session=${owner}`,
          "cf-connecting-ip": "203.0.113.7",
          "content-type": "application/json"
        },
        body: JSON.stringify(body)
      }),
      w.env,
      { shopifyRequest }
    );
  const response = await push({
    connectionId,
    redirects: [
      { from: "/About.html", to: "/about" },
      { from: "/taken", to: "/new" },
      { from: "javascript:x", to: "/x" },
      { from: "/About.html", to: "/again" }
    ]
  });
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.created, 1);
  assert.equal(body.failedCount, 1);
  assert.match(body.failed[0].error, /already been taken/);
  assert.equal(sent.length, 2);
  assert.equal((await push({ connectionId: "nope", redirects: [{ from: "/a", to: "/b" }] })).status, 404);
});
