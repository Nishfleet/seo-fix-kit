import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { Readable } from "node:stream";
import { gunzipSync, gzipSync } from "node:zlib";
import fc from "fast-check";
import {
  crawlOrder,
  isDone,
  markDone,
  mergeBacklinkParts,
  progressJson,
  readProgress,
  shareOf
} from "../server/build-backlinks.js";
import { mergeNewsLinks, newsFilesToScan, scanNewsFiles } from "../server/build-news-links.js";
import { crawlPages, politeFetcher } from "../server/crawl-links.js";
import { BACKLINKS_POINTER_KEY, backlinksKey, backlinksLiveKey, newsLinksKey } from "../shared/backlinks.js";
import { dueForCheck, htmlBacklinks, liveFile } from "../shared/link-check.js";
import { backlinksFor, comparableSamples, resetBacklinksCache } from "../worker/lib/backlinks.js";

test("weekly runs resume a crawl without rescanning a file and end up reading all of it", () => {
  fc.assert(
    fc.property(
      fc.integer({ min: 1, max: 400 }),
      fc.integer({ min: 1, max: 9 }),
      fc.array(fc.double({ min: 0, max: 1, noNaN: true }), { minLength: 1, maxLength: 6 }),
      (total, shards, finished) => {
        const order = crawlOrder(total);
        assert.deepEqual(
          [...order].sort((a, b) => a - b),
          Array.from({ length: total }, (_, index) => index)
        );
        let stored = null;
        const scanned = [];
        for (const share of [...finished, 1]) {
          const progress = readProgress(stored, "CC-MAIN-2026-49", total);
          const left = order.filter((position) => !isDone(progress, position));
          for (let shard = 0; shard < shards; shard += 1) {
            const mine = shareOf(left, `${shard}/${shards}`);
            const done = mine.slice(0, Math.round(mine.length * share));
            scanned.push(...done);
            markDone(progress, done);
          }
          stored = progressJson(progress);
        }
        assert.equal(new Set(scanned).size, scanned.length, "no file is scanned twice");
        assert.equal(readProgress(stored, "CC-MAIN-2026-49", total).files, total);
        assert.equal(readProgress(stored, "CC-MAIN-2026-50", total).files, 0, "a new crawl starts over");
      }
    )
  );
});

test("merging a run into the earlier runs keeps every link counted once", () => {
  const dir = mkdtempSync(join(tmpdir(), "merge-"));
  try {
    const rows = (from, to) =>
      Array.from({ length: to - from }, (_, i) => [`https://s${from + i}.org/p`, "https://site.com/", "a", 0]);
    const first = mergeBacklinkParts({
      parts: [{ targets: ["site.com"], links: { "site.com": rows(0, 6000) } }],
      crawl: "test-1",
      out: join(dir, "a")
    });
    assert.equal(first.compact.links["site.com"].length, 5000);
    assert.equal(first.compact.extra["site.com"], 1000);
    const second = mergeBacklinkParts({
      parts: [first.compact, { targets: ["site.com"], links: { "site.com": rows(5990, 6500) } }],
      crawl: "test-1",
      out: join(dir, "b")
    });
    const file = JSON.parse(gunzipSync(readFileSync(join(dir, "b", "site.com.json.gz"))).toString("utf8"));
    assert.equal(second.pointer.targets, 1);
    assert.ok(file.total >= 6500 && file.total <= 6510, `total ${file.total}`);
    assert.ok(comparableSamples({ files: 900, previousFiles: 1000 }));
    assert.ok(!comparableSamples({ files: 300, previousFiles: 1000 }), "a partial sample is not compared");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

const html = (body, head = "") => `<html><head>${head}</head><body>${body}</body></html>`;

test("the crawler reads links like Common Crawl does, with meta robots and base", () => {
  const targets = new Set(["site.com"]);
  const links = htmlBacklinks(
    "https://blog.net/post",
    html(
      `<a href="https://www.site.com/a?x=1&amp;y=2" rel="sponsored">Best <b>tool</b></a>
       <!-- <a href="https://site.com/hidden">x</a> -->
       <a href='docs'><img src="l.png" alt="Site logo"></a><a href="https://other.org/">o</a>`,
      `<base href="https://site.com/">`
    ),
    targets
  );
  assert.deepEqual(
    links.map((link) => [link.target, link.anchor, link.nofollow]),
    [
      ["https://www.site.com/a?x=1&y=2", "Best tool", true],
      ["https://site.com/docs", "Site logo", false]
    ]
  );
  const blocked = htmlBacklinks(
    "https://blog.net/post",
    html(`<a href="https://site.com/">x</a>`, `<meta content="noindex, nofollow" name="robots">`),
    targets
  );
  assert.equal(blocked[0].nofollow, true, "a nofollow page passes no link");
});

function fakeWeb(pages) {
  const calls = [];
  const fetcher = async (url, init) => {
    calls.push(url);
    assert.match(init.headers["user-agent"], /^SEOFixKitBot\//);
    const page = pages[url];
    if (!page) return new Response("", { status: 404 });
    if (page.location) return new Response("", { status: 301, headers: { location: page.location } });
    return new Response(page.body, {
      status: page.status || 200,
      headers: { "content-type": page.type || "text/html" }
    });
  };
  return { calls, fetcher };
}

test("the crawler obeys robots.txt and spaces requests to a host", async () => {
  const { calls, fetcher } = fakeWeb({
    "https://blog.net/robots.txt": {
      body: "User-agent: SEOFixKitBot\nDisallow: /private\nCrawl-delay: 5",
      type: "text/plain"
    },
    "https://blog.net/a": { body: html(`<a href="https://site.com/">s</a> <a href="/resources">Useful links</a>`) },
    "https://blog.net/resources": { body: html(`<a href="https://site.com/new">new</a>`) },
    "https://blog.net/private": { body: html("") },
    "https://blog.net/old": { location: "/gone" },
    "https://down.org/robots.txt": { status: 503, body: "" },
    "https://down.org/a": { body: html(`<a href="https://site.com/">s</a>`) }
  });
  let clock = 0;
  const waits = [];
  const get = politeFetcher({
    fetcher,
    now: () => clock,
    wait: async (ms) => {
      waits.push(ms);
      clock += ms;
    }
  });
  const { results } = await crawlPages({
    pages: [
      "https://blog.net/a",
      "https://blog.net/private",
      "https://blog.net/old",
      "https://down.org/a",
      "http://10.0.0.1/x"
    ],
    targets: new Set(["site.com"]),
    get
  });
  assert.equal(results.get("https://blog.net/private").status, "blocked");
  assert.equal(results.get("https://down.org/a").status, "blocked", "an unreachable robots.txt means stay out");
  assert.equal(results.get("https://blog.net/old").status, "gone");
  assert.ok(
    !results.has("http://10.0.0.1/x") && !calls.some((url) => url.includes("10.0.0.1")),
    "private addresses are never fetched"
  );
  assert.deepEqual(
    results.get("https://blog.net/resources").links.map((link) => link.target),
    ["https://site.com/new"],
    "links pages one hop away are read too"
  );
  const fetched = new Set(calls);
  assert.ok(!fetched.has("https://blog.net/private") && !fetched.has("https://down.org/a"));
  assert.equal(calls.filter((url) => url.endsWith("/robots.txt")).length, 2, "robots.txt once per site");
  assert.ok(waits.length >= 2 && waits.every((ms) => ms >= 5000), "Crawl-delay is respected");
});

test("re-checked links feed the report: live, removed and newly found", async () => {
  const dir = mkdtempSync(join(tmpdir(), "live-"));
  try {
    const known = [
      { source: "https://a.org/1", target: "https://site.com/", anchor: "a", nofollow: false },
      { source: "https://b.org/1", target: "https://site.com/", anchor: "b", nofollow: false },
      { source: "https://c.org/1", target: "https://site.com/", anchor: "c", nofollow: false },
      { source: "https://d.org/1", target: "https://site.com/", anchor: "d", nofollow: false }
    ];
    const ok = (links) => ({
      status: "ok",
      links: links.map((target) => ({ target, domain: "site.com", anchor: "x", nofollow: false, source: "" }))
    });
    const results = new Map([
      ["https://a.org/1", ok(["https://site.com/pricing"])],
      ["https://b.org/1", ok([])],
      ["https://c.org/1", { status: "gone" }],
      ["https://d.org/1", { status: "blocked" }],
      [
        "https://e.org/links",
        {
          status: "ok",
          links: [
            {
              source: "https://e.org/links",
              target: "https://site.com/",
              domain: "site.com",
              anchor: "e",
              nofollow: false
            }
          ]
        }
      ]
    ]);
    const live = liveFile({
      domain: "site.com",
      crawl: "test-1",
      checkedAt: "2026-12-10T00:00:00Z",
      known,
      previous: null,
      results
    });
    assert.deepEqual(live.counts, { live: 1, removed: 1, "page-gone": 1, unchecked: 1 });
    assert.deepEqual(
      live.discovered.map((link) => link.source),
      ["https://e.org/links"]
    );

    const { pointer } = mergeBacklinkParts({
      parts: [{ targets: ["site.com"], links: { "site.com": known.map((l) => [l.source, l.target, l.anchor, 0]) } }],
      crawl: "test-1",
      out: dir
    });
    const objects = new Map([
      [BACKLINKS_POINTER_KEY, Buffer.from(JSON.stringify(pointer))],
      [backlinksKey("test-1", "site.com"), readFileSync(join(dir, "site.com.json.gz"))],
      [backlinksLiveKey("site.com"), gzipSync(JSON.stringify(live))],
      [
        newsLinksKey("site.com"),
        gzipSync(
          JSON.stringify({
            updatedAt: "2026-12-11",
            links: [
              {
                source: "https://news.com/s",
                target: "https://site.com/",
                anchor: "n",
                nofollow: false,
                seenAt: "2026-12-11"
              },
              {
                source: "https://a.org/1",
                target: "https://site.com/",
                anchor: "a",
                nofollow: false,
                seenAt: "2026-12-11"
              }
            ]
          })
        )
      ]
    ]);
    const env = {
      REPORTS: {
        get: async (key) => {
          const bytes = objects.get(key);
          if (!bytes) return null;
          return { body: new Blob([new Uint8Array(bytes)]).stream(), json: async () => JSON.parse(String(bytes)) };
        }
      }
    };
    resetBacklinksCache();
    const backlinks = await backlinksFor(env, "site.com");
    const bySource = Object.fromEntries(backlinks.links.map((link) => [link.source, link.verified]));
    assert.deepEqual(bySource, {
      "https://a.org/1": "live",
      "https://d.org/1": "unchecked",
      "https://e.org/links": "live",
      "https://news.com/s": null
    });
    assert.deepEqual(
      backlinks.freshLinks.map((link) => link.source),
      ["https://news.com/s"],
      "news links already known are not added twice"
    );
    assert.deepEqual(
      backlinks.lostLinks.map((link) => [link.source, link.status]),
      [
        ["https://b.org/1", "removed"],
        ["https://c.org/1", "page-gone"]
      ]
    );
    assert.equal(backlinks.total, 6);
  } finally {
    rmSync(dir, { recursive: true, force: true });
    resetBacklinksCache();
  }
});

function warc(type, uri, date, http) {
  const body = Buffer.from(http, "utf8");
  return Buffer.concat([
    Buffer.from(
      `WARC/1.0\r\nWARC-Type: ${type}\r\nWARC-Target-URI: ${uri}\r\nWARC-Date: ${date}\r\nContent-Length: ${body.length}\r\n\r\n`
    ),
    body,
    Buffer.from("\r\n\r\n")
  ]);
}

test("news WARC files give dated links, in whatever chunks they arrive", async () => {
  const page = (links) => `HTTP/1.1 200 OK\r\nContent-Type: text/html; charset=utf-8\r\n\r\n${html(links)}`;
  const file = Buffer.concat([
    warc("warcinfo", "", "2026-12-04T01:00:00Z", "software: test"),
    warc("request", "https://news.com/a", "2026-12-04T01:00:00Z", "GET /a HTTP/1.1\r\n\r\n"),
    warc(
      "response",
      "https://news.com/a",
      "2026-12-04T01:00:00Z",
      page(`<a href="https://site.com/x">Site — café</a>`)
    ),
    warc(
      "response",
      "https://news.com/b",
      "2026-12-04T02:00:00Z",
      'HTTP/1.1 404 Not Found\r\nContent-Type: text/html\r\n\r\n<a href="https://site.com/">x</a>'
    ),
    warc("response", "https://news.com/c", "2026-12-05T02:00:00Z", page(`<a href="https://other.org/">o</a>`))
  ]);
  await fc.assert(
    fc.asyncProperty(fc.integer({ min: 1, max: 400 }), async (size) => {
      const chunks = [];
      for (let at = 0; at < file.length; at += size) chunks.push(file.subarray(at, at + size));
      const part = await scanNewsFiles({
        files: ["f1"],
        targets: ["site.com"],
        log: () => {},
        open: async () => Readable.from(chunks)
      });
      assert.deepEqual(part.links, {
        "site.com": [["https://news.com/a", "https://site.com/x", "Site — café", 0, "2026-12-04"]]
      });
      assert.equal(part.pages, 2);
    }),
    { numRuns: 40 }
  );
  assert.deepEqual(
    newsFilesToScan(
      ["crawl-data/CC-NEWS/2026/11/b", "crawl-data/CC-NEWS/2026/12/a", "crawl-data/CC-NEWS/2026/12/c"],
      ["crawl-data/CC-NEWS/2026/12/a"]
    ),
    ["crawl-data/CC-NEWS/2026/12/c", "crawl-data/CC-NEWS/2026/11/b"],
    "newest files first, read ones skipped"
  );
  const merged = mergeNewsLinks(
    {
      links: [
        { source: "https://old.com/", target: "https://site.com/", anchor: "", nofollow: false, seenAt: "2026-01-01" }
      ]
    },
    [
      ["https://n.com/1", "https://site.com/", "a", 0, "2026-12-04"],
      ["https://n.com/1", "https://site.com/", "a", 0, "2026-12-01"],
      ["https://n.com/2", "https://site.com/", "b", 1, "2026-12-05"]
    ],
    "2026-12-05"
  );
  assert.deepEqual(
    merged.file.links.map((link) => [link.source, link.seenAt]),
    [
      ["https://n.com/2", "2026-12-05"],
      ["https://n.com/1", "2026-12-01"]
    ],
    "first sighting kept, links older than 120 days dropped"
  );
});

test("pages that keep the same answer are re-checked less often", () => {
  const known = [{ source: "https://a.org/1", target: "https://site.com/", anchor: "a", nofollow: false }];
  const result = new Map([
    [
      "https://a.org/1",
      { status: "ok", links: [{ target: "https://site.com/", domain: "site.com", anchor: "a", nofollow: false }] }
    ]
  ]);
  let previous = null;
  const day = 86_400_000;
  let at = Date.parse("2026-12-01T00:00:00Z");
  const gaps = [];
  let last = at;
  for (let week = 0; week < 20; week += 1, at += 7 * day) {
    if (!dueForCheck(previous?.pages?.["https://a.org/1"], at)) continue;
    gaps.push((at - last) / day);
    last = at;
    previous = liveFile({
      domain: "site.com",
      crawl: "c",
      checkedAt: new Date(at).toISOString(),
      known,
      previous,
      results: result
    });
  }
  assert.deepEqual(gaps.slice(1, 5), [7, 14, 28, 56]);
  const unchanged = liveFile({
    domain: "site.com",
    crawl: "c",
    checkedAt: "2027-06-01T00:00:00Z",
    known,
    previous,
    results: new Map()
  });
  assert.deepEqual(unchanged.pages, previous.pages, "a page not fetched this run keeps its last answer");
});

test("backlinked pages that now 404 are found and matched to their last archived copy", async () => {
  const { brokenBacklinkTargets } = await import("../worker/lib/broken-link-targets.js");
  const { linkTargets, parseLastCapture, htmlTitle } = await import("../shared/wayback.js");
  const targets = linkTargets(
    [
      { source: "https://a.org/x", target: "https://site.com/old" },
      { source: "https://www.b.org/y", target: "https://site.com/old" },
      { source: "https://a.org/z", target: "https://site.com/" },
      { source: "https://c.org/", target: "mailto:x" }
    ],
    10
  );
  assert.deepEqual(
    targets.map((row) => [row.url, row.links, row.sourceDomains]),
    [
      ["https://site.com/old", 2, ["a.org", "b.org"]],
      ["https://site.com/", 1, ["a.org"]]
    ]
  );
  const asked = [];
  const fetcher = async (url, init = {}) => {
    asked.push(String(url));
    if (String(url).startsWith("https://web.archive.org/cdx/")) {
      assert.match(String(url), /filter=statuscode%3A200/);
      return Response.json([
        ["timestamp", "original"],
        ["20250102030405", "https://site.com/old"]
      ]);
    }
    if (String(url).startsWith("https://web.archive.org/web/20250102030405id_/"))
      return new Response("<title>Old &amp; gold guide</title>");
    assert.equal(init.redirect, "manual");
    return new Response("", { status: String(url).endsWith("/old") ? 404 : 200 });
  };
  const broken = await brokenBacklinkTargets(targets, { fetcher, resolver: async () => false });
  assert.deepEqual(broken, [
    {
      url: "https://site.com/old",
      links: 2,
      sourceDomains: ["a.org", "b.org"],
      status: 404,
      archivedAt: "2025-01-02",
      archiveUrl: "https://web.archive.org/web/20250102030405/https://site.com/old",
      archivedTitle: "Old & gold guide"
    }
  ]);
  assert.equal(parseLastCapture([["timestamp", "original"]]), null);
  assert.equal(
    parseLastCapture([
      ["timestamp", "original"],
      ["bad", "x"]
    ]),
    null
  );
  assert.equal(htmlTitle("<p>none</p>"), "");
  const offline = await brokenBacklinkTargets(targets, {
    fetcher: async () => {
      throw new Error("offline");
    },
    resolver: async () => false
  });
  assert.deepEqual(offline, []);
});

test("link depth: why a link was lost, promised links, contacts, unlinked mentions and journalist requests", async () => {
  const { verifyPage, liveFile: live } = await import("../shared/link-check.js");
  const {
    contactsFromHtml,
    matchJournalistRequests,
    mentionCheck,
    parseGdeltArticles,
    parseHnHits,
    parseMastodonStatuses,
    promisedLinkVerdict,
    topicTerms
  } = await import("../shared/link-outreach.js");
  assert.deepEqual(verifyPage({ status: "gone" }, "site.com"), { status: "page-gone", reason: "page-gone" });
  assert.equal(
    verifyPage({ status: "ok", url: "https://b.org/new", links: [] }, "site.com", "https://b.org/old").reason,
    "redirected"
  );
  assert.equal(
    verifyPage({ status: "ok", url: "https://b.org/old/", noindex: true, links: [] }, "site.com", "https://b.org/old")
      .reason,
    "noindex"
  );
  assert.equal(
    verifyPage({ status: "ok", url: "https://b.org/old", links: [] }, "site.com", "https://b.org/old").reason,
    "link-removed"
  );
  const link = (nofollow) => ({
    source: "https://b.org/p",
    target: "https://site.com/",
    domain: "site.com",
    anchor: "x",
    nofollow
  });
  const before = live({
    domain: "site.com",
    crawl: "c",
    checkedAt: "2026-12-01T00:00:00Z",
    known: [link(false)],
    previous: null,
    results: new Map([["https://b.org/p", { status: "ok", url: "https://b.org/p", links: [link(false)] }]])
  });
  const after = live({
    domain: "site.com",
    crawl: "c",
    checkedAt: "2026-12-08T00:00:00Z",
    known: [link(false)],
    previous: before,
    results: new Map([["https://b.org/p", { status: "ok", url: "https://b.org/p", links: [link(true)] }]])
  });
  assert.equal(after.pages["https://b.org/p"].reason, "now-nofollow");

  const page = (html, status = 200) => ({ ok: status < 400, status, url: "https://blog.org/post", html });
  assert.equal(promisedLinkVerdict(page('<a href="https://www.site.com/x">us</a>'), "site.com").status, "live");
  assert.equal(
    promisedLinkVerdict(page('<a rel="sponsored" href="https://site.com/">us</a>'), "site.com").status,
    "nofollow"
  );
  assert.equal(promisedLinkVerdict(page('<a href="/about">about</a>'), "site.com").status, "missing");
  assert.equal(
    promisedLinkVerdict(page('<meta name="robots" content="noindex"><a href="https://site.com/">us</a>'), "site.com")
      .status,
    "noindex"
  );
  assert.equal(promisedLinkVerdict(page("", 404), "site.com").status, "page-gone");
  assert.equal(promisedLinkVerdict(null, "site.com").status, "unreachable");

  const contacts = contactsFromHtml(
    `<a href="mailto:Editor@Blog.org?subject=hi">mail</a> <a href="/contact">Contact</a> <a href="/write-for-us">Write for us</a>
     <a href="https://x.com/blog">x</a> <img src="logo@2x.png"> write to tips@blog.org or noreply@blog.org`,
    "https://blog.org/"
  );
  assert.deepEqual(contacts.emails, ["editor@blog.org", "tips@blog.org"]);
  assert.deepEqual(contacts.pages, ["https://blog.org/contact", "https://blog.org/write-for-us"]);
  assert.deepEqual(contacts.socials, ["https://x.com/blog"]);
  assert.equal(contacts.writeForUs, true);

  assert.deepEqual(mentionCheck("<p>We tried Bean There last week.</p>", "Bean There", "beanthere.com"), {
    mentioned: true,
    linked: false,
    snippet: "We tried Bean There last week."
  });
  assert.equal(
    mentionCheck('<a href="https://beanthere.com">Bean There</a>', "Bean There", "beanthere.com").linked,
    true
  );
  assert.equal(mentionCheck("<p>Bean Therapy</p>", "Bean There", "beanthere.com").mentioned, false);
  assert.deepEqual(
    parseGdeltArticles({
      articles: [{ url: "https://news.org/a", title: "A", seendate: "20261201T101500Z" }, { url: "x" }]
    }),
    [{ url: "https://news.org/a", title: "A", seenAt: "2026-12-01", source: "news" }]
  );
  assert.equal(
    parseHnHits({ hits: [{ url: "https://h.org/", title: "H", created_at: "2026-12-02T00:00:00Z" }] })[0].seenAt,
    "2026-12-02"
  );

  const requests = parseMastodonStatuses(
    [
      {
        id: "1",
        url: "https://m.s/1",
        created_at: "2026-12-04T00:00:00Z",
        content: "<p>#journorequest Looking for <b>coffee</b> roasters</p>",
        account: { display_name: "Jo" }
      },
      {
        id: "2",
        url: "https://m.s/2",
        created_at: "2026-10-01T00:00:00Z",
        content: "<p>coffee experts wanted</p>",
        account: { acct: "old" }
      },
      {
        id: "3",
        url: "https://m.s/3",
        created_at: "2026-12-04T00:00:00Z",
        content: "<p>tax advisers</p>",
        account: { acct: "tax" }
      }
    ],
    "m.s"
  );
  const terms = topicTerms({ pages: [{ title: "Coffee roasters in Leeds", rendered: { h1s: ["Fresh coffee"] } }] });
  assert.deepEqual(terms.slice(0, 1), ["coffee"]);
  const matched = matchJournalistRequests(requests, terms, Date.parse("2026-12-05T00:00:00Z"));
  assert.deepEqual(
    matched.map((row) => [row.author, row.matched]),
    [["Jo", ["coffee", "roasters"]]]
  );
});

test("backlink audit explains why each lost link went and never pushes disavow without a manual action", async () => {
  const { buildBacklinkAudit } = await import("../shared/backlink-audit.js");
  const pages = {
    "https://gone.org/p": new Response("gone", { status: 404, headers: { "content-type": "text/html" } }),
    "https://moved.org/p": new Response(null, { status: 301, headers: { location: "https://moved.org/q" } }),
    "https://moved.org/q": new Response("<p>no link</p>", { headers: { "content-type": "text/html" } }),
    "https://noidx.org/p": new Response('<meta name="robots" content="noindex"><p>x</p>', {
      headers: { "content-type": "text/html" }
    }),
    "https://spam-casino.xyz/p": new Response('<a href="https://site.com/">x</a>', {
      headers: { "content-type": "text/html" }
    })
  };
  const fetcher = async (url, init) =>
    init?.method === "HEAD"
      ? new Response(null, { status: 200 })
      : pages[url]?.clone() || new Response("", { status: 500 });
  const audit = await buildBacklinkAudit(
    { url: "https://site.com/", pages: [] },
    Object.keys(pages)
      .filter((url) => !url.endsWith("/q"))
      .map((sourceUrl) => ({ sourceUrl, targetUrl: "https://site.com/" })),
    { fetcher, privateAddressResolver: () => false }
  );
  assert.deepEqual(
    audit.rows.map((row) => row.lostReason),
    ["page-gone", "redirected", "noindex", ""]
  );
  const titles = audit.repairOpportunities.map((item) => item.title);
  assert.ok(titles.includes("Spammy-looking backlinks: usually nothing to do"));
  assert.match(audit.repairOpportunities.find((item) => item.title.startsWith("Spammy")).fix, /Manual actions/);
  assert.match(
    audit.repairOpportunities[0].proof,
    /1 linking page deleted, 1 linking page redirects elsewhere, 1 linking page noindexed/
  );
});
