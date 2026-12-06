import assert from "node:assert/strict";
import test from "node:test";
import {
  cacheFindings,
  cacheState,
  previousCacheStates,
  scrollFacts,
  scrollPaginationFindings,
  shopifyThinPageFindings
} from "../shared/cache-scroll-rules.js";

const NOW = "2026-12-05T12:00:00Z";
const page = (url, headers = {}, extra = {}) => ({ url, finalUrl: url, status: 200, isHtml: true, headers, ...extra });

test("cache check flags pages stale twice and copies behind the sitemap", () => {
  assert.equal(cacheState({ "x-nextjs-cache": "stale", age: "30" }).stale, true);
  const stale = page("https://a.com/pricing", { "x-nextjs-cache": "STALE" });
  const old = page("https://a.com/blog/post", { "cf-cache-status": "HIT", age: String(6 * 86400) });
  const fresh = page("https://a.com/about", { "x-vercel-cache": "HIT", age: "60" });
  const once = page("https://a.com/docs", { "x-vercel-cache": "STALE" });
  const inventoryUrls = [
    { url: "https://a.com/blog/post", lastmod: "2026-12-04" },
    { url: "https://a.com/about", lastmod: "2026-12-01" }
  ];
  const previousCache = previousCacheStates([stale]);
  const [finding] = cacheFindings({ pages: [stale, old, fresh, once], inventoryUrls, previousCache, now: NOW });
  assert.equal(finding.confidence, "needs-review");
  assert.match(finding.evidence, /\/pricing/);
  assert.match(finding.evidence, /\/blog\/post \(5 days behind/);
  assert.doesNotMatch(finding.evidence, /\/about|\/docs/);
  assert.deepEqual(cacheFindings({ pages: [fresh, once], inventoryUrls, previousCache, now: NOW }), []);
});

test("infinite scroll without page links is flagged, with page links it is not", () => {
  const scroll = '<div data-infinite-scroll></div><button class="x"><span>Load more products</span></button>';
  assert.deepEqual(scrollFacts(scroll), { loadMore: true, infinite: true, pageLinks: 0, shopify: false });
  const withLinks = `${scroll}<a href="/shop?page=2">2</a>`;
  const hit = page("https://a.com/shop", {}, { static: { hygiene: { scroll: scrollFacts(scroll) } } });
  const ok = page("https://a.com/blog", {}, { static: { hygiene: { scroll: scrollFacts(withLinks) } } });
  const rendered = page(
    "https://a.com/news",
    {},
    {
      static: { hygiene: { scroll: scrollFacts(scroll) } },
      rendered: { internalLinks: [{ href: "https://a.com/news/page/2/" }] }
    }
  );
  const [finding] = scrollPaginationFindings({ pages: [hit, ok, rendered] });
  assert.match(finding.evidence, /1 page load.*\/shop\./);
  assert.deepEqual(scrollPaginationFindings({ pages: [ok, rendered] }), []);
});

test("indexable Shopify tag, vendor, type and blog tag pages are flagged", () => {
  const shop = { static: { hygiene: { scroll: scrollFacts('<script src="https://cdn.shopify.com/x.js">') } } };
  const indexable = { indexability: { indexable: true, reasons: [] } };
  const pages = [
    page("https://s.com/", {}, { ...shop, ...indexable }),
    page("https://s.com/collections/shirts/red", {}, indexable),
    page("https://s.com/collections/vendors?q=Acme", {}, indexable),
    page("https://s.com/collections/types?q=Shirt", {}, indexable),
    page("https://s.com/blogs/news/tagged/sale", {}, indexable),
    page("https://s.com/collections/shirts/products/tee", {}, indexable),
    page("https://s.com/collections/shirts/blue", {}, { indexability: { indexable: false, reasons: [] } })
  ];
  const [finding] = shopifyThinPageFindings({ pages });
  assert.match(finding.evidence, /^4 indexable/);
  assert.doesNotMatch(finding.evidence, /products\/tee|blue/);
  assert.deepEqual(shopifyThinPageFindings({ pages: pages.slice(1) }), []);
});
