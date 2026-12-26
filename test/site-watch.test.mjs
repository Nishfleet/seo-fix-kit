import assert from "node:assert/strict";
import { test } from "node:test";
import { gzipSync } from "node:zlib";
import { politeFetcher } from "../server/crawl-links.js";
import { watchSite } from "../server/watch-sites.js";
import { feedLinks, mergeWatch, parseFeed, siteWatchKey, watchSummary } from "../shared/site-watch.js";
import { siteActivityFor } from "../worker/lib/site-watch.js";

const RSS = `<rss><channel><item><title><![CDATA[Kitchen <b>costs</b> 2027]]></title><link>https://rival.com/blog/costs</link>
<pubDate>Thu, 03 Dec 2026 10:00:00 GMT</pubDate></item><item><title>No link</title></item></channel></rss>`;
const ATOM = `<feed><entry><title>Atom post</title><link rel="alternate" href="/blog/atom"/><updated>2026-12-04T08:00:00Z</updated></entry></feed>`;

test("RSS and Atom feeds give dated pages, and pages point to their feeds", () => {
  assert.deepEqual(parseFeed(RSS, "https://rival.com/feed"), [
    { url: "https://rival.com/blog/costs", title: "Kitchen costs 2027", date: "2026-12-03" }
  ]);
  assert.deepEqual(parseFeed(ATOM, "https://rival.com/atom.xml"), [
    { url: "https://rival.com/blog/atom", title: "Atom post", date: "2026-12-04" }
  ]);
  assert.deepEqual(
    feedLinks(
      `<link rel="stylesheet" href="/a.css"><link type="application/rss+xml" rel="alternate" href="/feed/">`,
      "https://rival.com/"
    ),
    ["https://rival.com/feed/"]
  );
});

test("the first run learns the site, later runs report only new pages", () => {
  const first = mergeWatch(null, {
    domain: "rival.com",
    today: "2026-12-05",
    pages: [
      { url: "https://rival.com/old", date: "2025-01-01", source: "sitemap" },
      { url: "https://rival.com/recent", date: "2026-12-01", source: "sitemap" },
      { url: "https://rival.com/undated", date: "", source: "sitemap" }
    ]
  });
  assert.deepEqual(
    first.file.recent.map((row) => [row.url, row.firstSeen]),
    [["https://rival.com/recent", "2026-12-01"]],
    "on the first run only pages dated in the last 90 days count as recent"
  );
  const second = mergeWatch(first.file, {
    domain: "rival.com",
    today: "2026-12-06",
    pages: [
      { url: "https://rival.com/old", date: "2025-01-01", source: "sitemap" },
      { url: "https://rival.com/undated", date: "", source: "sitemap" },
      { url: "https://rival.com/brand-new", date: "", source: "feed", title: "New" }
    ]
  });
  assert.equal(second.added, 1);
  assert.equal(second.file.urlCount, 4);
  const summary = watchSummary(second.file, Date.parse("2026-12-06T12:00:00Z"));
  assert.equal(summary.newLast7, 2);
  assert.deepEqual(summary.pages[0], {
    url: "https://rival.com/brand-new",
    title: "New",
    firstSeen: "2026-12-06",
    source: "feed"
  });
  const later = mergeWatch(second.file, { domain: "rival.com", today: "2027-06-01", pages: [] });
  assert.deepEqual(later.file.recent, [], "pages older than 90 days leave the recent list");
});

test("a site's sitemaps and feed are read politely", async () => {
  const web = {
    "https://rival.com/robots.txt": [
      "text/plain",
      "User-agent: *\nDisallow: /private\nSitemap: https://rival.com/index.xml"
    ],
    "https://rival.com/index.xml": [
      "application/xml",
      `<sitemapindex><sitemap><loc>https://rival.com/old.xml</loc><lastmod>2020-01-01</lastmod></sitemap><sitemap><loc>https://rival.com/new.xml</loc><lastmod>2026-12-01</lastmod></sitemap><sitemap><loc>https://rival.com/private/x.xml</loc></sitemap></sitemapindex>`
    ],
    "https://rival.com/new.xml": [
      "text/xml",
      `<urlset><url><loc>https://rival.com/a</loc><lastmod>2026-12-02</lastmod></url></urlset>`
    ],
    "https://rival.com/old.xml": ["text/xml", `<urlset><url><loc>https://rival.com/b</loc></url></urlset>`],
    "https://rival.com/": ["text/html", `<link rel="alternate" type="application/atom+xml" href="/atom.xml">`],
    "https://rival.com/atom.xml": ["application/atom+xml", ATOM]
  };
  const calls = [];
  const get = politeFetcher({
    fetcher: async (url) => {
      calls.push(url);
      const page = web[url];
      return page ? new Response(page[1], { headers: { "content-type": page[0] } }) : new Response("", { status: 404 });
    },
    wait: async () => {}
  });
  const { pages } = await watchSite("rival.com", get);
  assert.deepEqual(
    pages.map((page) => [page.url, page.source]),
    [
      ["https://rival.com/a", "sitemap"],
      ["https://rival.com/b", "sitemap"],
      ["https://rival.com/blog/atom", "feed"]
    ]
  );
  assert.ok(
    calls.indexOf("https://rival.com/new.xml") < calls.indexOf("https://rival.com/old.xml"),
    "newest sitemap first"
  );
  assert.ok(!calls.includes("https://rival.com/private/x.xml"), "robots.txt is obeyed");
});

test("reports read the watch files of the site and its competitors", async () => {
  const { file } = mergeWatch(null, {
    domain: "rival.com",
    today: "2026-12-05",
    pages: [{ url: "https://rival.com/recent", date: "2026-12-04", source: "sitemap" }]
  });
  const bytes = gzipSync(JSON.stringify(file));
  const env = {
    REPORTS: {
      get: async (key) =>
        key === siteWatchKey("rival.com") ? { body: new Blob([new Uint8Array(bytes)]).stream() } : null
    }
  };
  const activity = await siteActivityFor(
    env,
    ["https://www.site.com/", "https://blog.rival.com/x"],
    Date.parse("2026-12-05T12:00:00Z")
  );
  assert.deepEqual(
    activity.map((row) => [row.domain, row.newLast7]),
    [["rival.com", 1]]
  );
});

test("on a site past the known-URL cap, a page already reported stays reported once", () => {
  const pages = Array.from({ length: 50_000 }, (_, index) => ({
    url: `https://big.example/p/${index}`,
    date: "2020-01-01",
    source: "sitemap"
  }));
  const learned = mergeWatch(null, { domain: "big.example", today: "2027-01-01", pages });
  assert.equal(learned.file.urlCount, 50_000);
  const post = { url: "https://big.example/new-post", title: "New", date: "2027-01-02", source: "feed" };
  const day1 = mergeWatch(learned.file, { domain: "big.example", today: "2027-01-02", pages: [...pages, post] });
  assert.equal(day1.added, 1);
  const day2 = mergeWatch(day1.file, { domain: "big.example", today: "2027-01-09", pages: [...pages, post] });
  assert.equal(day2.added, 0);
  assert.equal(day2.file.recent.find((row) => row.url === post.url)?.firstSeen, "2027-01-02");
  assert.equal(watchSummary(day2.file, Date.parse("2027-01-12T12:00:00Z"))?.newLast7, 0);
});
