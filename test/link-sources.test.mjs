import assert from "node:assert/strict";
import { test } from "node:test";
import fc from "fast-check";
import { BING_LINKS_SHOWN, LINK_SOURCES, withLinkSources } from "../shared/backlinks.js";

const crawled = (source, extra = {}) => ({
  source,
  target: "https://acme.com/",
  anchor: "acme",
  authority: 40,
  ...extra
});
const base = (links) => ({ crawl: "CC-2026", links, total: links.length, sourceDomains: links.length, topTargets: [] });

test("each link lists every source that found it, and Bing adds the links others missed", () => {
  const merged = withLinkSources(
    base([
      crawled("https://blog.example/post"),
      crawled("https://news.example/a", { news: true }),
      crawled("https://found.example/x", { discovered: true, verified: "live" }),
      crawled("https://paid.example/y", { vendor: true, authority: null, vendorRank: 300 })
    ]),
    {
      vendorLinks: [{ source: "https://blog.example/post/" }],
      bingRows: [
        { sourceUrl: "https://www.blog.example/post", targetUrl: "https://acme.com/", anchorText: "acme" },
        { sourceUrl: "https://only-bing.example/page", targetUrl: "https://acme.com/pricing", anchorText: "pricing" },
        { sourceUrl: "javascript:alert(1)", targetUrl: "https://acme.com/" }
      ],
      authority: new Map([["only-bing.example", 12]])
    }
  );
  assert.deepEqual(
    merged.links.map((link) => [link.source, link.sources]),
    [
      ["https://blog.example/post", ["common-crawl", "dataforseo", "bing"]],
      ["https://news.example/a", ["news"]],
      ["https://found.example/x", ["crawler"]],
      ["https://paid.example/y", ["dataforseo"]],
      ["https://only-bing.example/page", ["bing"]]
    ]
  );
  assert.equal(merged.links[4].authority, 12);
  assert.deepEqual(merged.bing, { links: 2, added: 1 });
  assert.deepEqual(merged.sourceCounts, { "common-crawl": 1, crawler: 1, news: 1, dataforseo: 2, bing: 2 });
});

test("Bing links still show when no other source has data, and nothing is invented without any", () => {
  assert.equal(withLinkSources(null), null);
  const onlyBing = withLinkSources(null, {
    bingRows: [{ sourceUrl: "https://a.example/", targetUrl: "https://acme.com/" }]
  });
  assert.deepEqual(
    onlyBing.links.map((link) => link.sources),
    [["bing"]]
  );
  assert.equal(onlyBing.vendor, undefined);
});

test("merging never drops a link, never repeats a source, and caps Bing-only additions", () => {
  const url = fc.constantFrom("a", "b", "c", "d", "e").map((host) => `https://${host}.example/p`);
  fc.assert(
    fc.property(fc.uniqueArray(url, { maxLength: 5 }), fc.array(url, { maxLength: 80 }), (crawledUrls, bingUrls) => {
      const merged = withLinkSources(base(crawledUrls.map((source) => crawled(source))), {
        bingRows: bingUrls.map((sourceUrl) => ({ sourceUrl, targetUrl: "https://acme.com/" }))
      });
      for (const source of crawledUrls) assert.ok(merged.links.some((link) => link.source === source));
      for (const link of merged.links) {
        assert.equal(new Set(link.sources).size, link.sources.length);
        assert.ok(link.sources.every((source) => source in LINK_SOURCES));
      }
      assert.ok(merged.links.filter((link) => link.bing).length <= BING_LINKS_SHOWN);
    })
  );
});
