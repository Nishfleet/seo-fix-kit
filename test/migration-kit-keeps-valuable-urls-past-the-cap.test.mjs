import assert from "node:assert/strict";
import test from "node:test";
import { MIGRATION_URL_LIMIT, legacyUrls } from "../shared/migration-kit.js";

const bigStore = () => ({
  url: "https://old.example/",
  pageSummaries: Array.from({ length: 1000 }, (_, index) => ({
    url: `https://old.example/products/item-${index}`,
    title: `Item ${index}`,
    status: 200,
    images: Array.from({ length: 5 }, (_, n) => `https://old.example/images/item-${index}-${n}.jpg`)
  })),
  searchPerformance: { pages: [{ url: "https://old.example/old-best-seller", clicks: 420 }] },
  backlinkAudit: { rows: [{ targetUrl: "https://old.example/press/2019-award" }] }
});

test("on a big site, old pages with search clicks, backlinks or a pasted address still make the list once crawl images reach the cap", () => {
  const urls = legacyUrls(bigStore(), { extraUrls: ["/spring-sale"] });
  const paths = new Set(urls.map((entry) => entry.path));
  assert.equal(urls.length, MIGRATION_URL_LIMIT);
  assert.ok(paths.has("/old-best-seller"), "the page with 420 search clicks is kept");
  assert.equal(urls[0].path, "/old-best-seller", "and it is listed first");
  assert.ok(paths.has("/press/2019-award"), "the backlinked page is kept");
  assert.ok(paths.has("/spring-sale"), "the address the user pasted is kept");
  assert.ok(paths.has("/products/item-999"), "every crawled page is kept");
});
