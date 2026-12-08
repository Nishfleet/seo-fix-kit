import assert from "node:assert/strict";
import test from "node:test";
import { buildCrawlInventory } from "../shared/crawl-inventory.js";
import { withMedia } from "../shared/fix-kit-files.js";
import { robotsRules } from "../shared/site-audit-rules.js";
import { robotsSyntaxProblems, sitemapFindings } from "../shared/sitemap-rules.js";
import { technicalFindings } from "../shared/technical-rules.js";
import { fetchPublicUrl } from "../shared/url-safety.js";

const SITE = "https://shop.example";
const page = (path, rendered = {}, extra = {}) => ({
  url: `${SITE}${path}`,
  finalUrl: `${SITE}${path}`,
  status: 200,
  isHtml: true,
  renderMode: "rendered",
  headers: {},
  rendered: { canonical: `${SITE}${path}`, robots: "", scripts: [], stylesheets: [], videoEmbeds: [], ...rendered },
  static: {},
  ...extra
});

test("the sitemap parser keeps hreflang, image and video entries and spots URLs listed twice", async () => {
  const bodies = {
    "/sitemap.xml": `<sitemapindex><sitemap><loc>${SITE}/a.xml</loc></sitemap><sitemap><loc>${SITE}/b.xml</loc></sitemap></sitemapindex>`,
    "/a.xml": `<urlset><url><loc>${SITE}/en</loc><xhtml:link rel="alternate" hreflang="de" href="${SITE}/de"/><image:image><image:loc>${SITE}/x.jpg</image:loc></image:image></url></urlset>`,
    "/b.xml": `<urlset><url><loc>${SITE}/en</loc></url><url><loc>${SITE}/de</loc><video:video></video:video></url></urlset>`
  };
  const fetcher = async (url) => {
    const body = bodies[new URL(url).pathname];
    return new Response(body || "", { status: body ? 200 : 404, headers: { "content-type": "application/xml" } });
  };
  const inventory = await buildCrawlInventory(`${SITE}/`, { fetcher, includeUrls: true, robots: {} });
  assert.deepEqual(inventory.duplicateUrls, [`${SITE}/en`]);
  assert.equal(inventory.summary.imageEntries, 1);
  assert.equal(inventory.summary.videoEntries, 1);
  assert.deepEqual(inventory.urls[0].alternates, [{ hreflang: "de", href: `${SITE}/de` }]);

  const titles = sitemapFindings({
    pages: [page("/en"), page("/de"), page("/new")],
    inventory,
    inventoryUrls: inventory.urls
  }).map((item) => item.title);
  assert.ok(titles.includes("Indexable pages are missing from the sitemap"));
  assert.ok(titles.includes("Sitemap hreflang annotations are incomplete"));
  assert.ok(titles.includes("URLs are listed in more than one sitemap"));
});

test("robots.txt syntax, blocked assets, pagination, the 404 page and trailing slashes", () => {
  assert.deepEqual(robotsSyntaxProblems("User-agent: *\nDisallow: /admin\nSitemap: https://x/s.xml\n# ok"), []);
  assert.equal(robotsSyntaxProblems("Disallow: /a\nUser-agnet: *\nfoo\nUser-agent: *\nDisallow: admin").length, 4);
  const encoded = robotsSyntaxProblems(
    "User-agent: *\nDisallow: /café/\nDisallow: /my page\nDisallow: /caf%C3%A9/\nAllow: /a$"
  );
  assert.equal(encoded.length, 2);
  assert.match(encoded[0], /caf%C3%A9/);

  const robots = { ok: true, url: `${SITE}/robots.txt`, body: "User-agent: *\nDisallow: /assets/\n" };
  const titles = sitemapFindings({
    pages: [
      page("/", { scripts: [{ src: `${SITE}/assets/app.js` }] }),
      page("/shoes?page=3", { canonical: `${SITE}/shoes` }),
      page("/blog/page/2/", { robots: "noindex, follow" })
    ],
    robots,
    rules: robotsRules(robots),
    notFoundProbe: { status: 404, contentType: "text/html", url: `${SITE}/missing`, body: "<h1>Not found</h1>" },
    slashProbe: { url: `${SITE}/shoes`, variant: `${SITE}/shoes/`, status: 200, redirected: false, canonical: "" }
  }).map((item) => item.title);
  for (const expected of [
    "robots.txt blocks CSS or JavaScript",
    "Paginated pages are noindexed",
    "The 404 page has no links back into the site",
    "URLs work with and without a trailing slash"
  ])
    assert.ok(titles.includes(expected), expected);
  assert.ok(!titles.includes("Paginated pages point their canonical at page 1"));
  assert.ok(
    technicalFindings({ pages: [page("/shoes?page=3", { canonical: `${SITE}/shoes` })] }).some(
      (item) => item.title === "Paginated pages point their canonical at page 1"
    )
  );

  assert.deepEqual(
    sitemapFindings({
      pages: [page("/shoes?page=3")],
      notFoundProbe: { status: 404, contentType: "text/html", body: '<a href="/">Home</a>' },
      slashProbe: { url: `${SITE}/a`, variant: `${SITE}/a/`, status: 301, redirected: true }
    }),
    []
  );
});

test("redirect loops are reported instead of followed, and the Fix Pack sitemap carries media", async () => {
  const fetcher = async (url) =>
    new Response("", { status: 301, headers: { location: url.endsWith("/a") ? `${SITE}/b` : `${SITE}/a` } });
  await assert.rejects(fetchPublicUrl(fetcher, `${SITE}/a`, {}), /Redirect loop/);

  const sitemap = withMedia(`<urlset xmlns="x">\n  <url>\n    <loc>${SITE}/</loc>\n  </url>\n</urlset>`, [
    { url: `${SITE}/`, title: "Home", description: "Shop", images: [`${SITE}/a.jpg`], videos: [] }
  ]);
  assert.match(sitemap, /xmlns:image=/);
  assert.match(sitemap, /<image:loc>https:\/\/shop\.example\/a\.jpg<\/image:loc>/);
  assert.doesNotMatch(sitemap, /xmlns:video/);
});
