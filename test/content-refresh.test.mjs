import assert from "node:assert/strict";
import test from "node:test";
import { buildContentRefresh, contentRefreshRepairs, pageTypeOf } from "../shared/content-refresh.js";
import { brandSplitFromQueries, brandSplitFromSearchConsole } from "../worker/lib/google.js";

const NOW = Date.parse("2026-12-05T00:00:00Z");
const DAY = 24 * 60 * 60 * 1000;

test("page types come from schema first, then the URL", () => {
  assert.equal(pageTypeOf("https://shop.example/"), "home");
  assert.equal(pageTypeOf("https://shop.example/en/"), "home");
  assert.equal(pageTypeOf("https://shop.example/products/red-shoe"), "product");
  assert.equal(pageTypeOf("https://shop.example/collections/shoes"), "category");
  assert.equal(pageTypeOf("https://shop.example/blog/how-to-lace"), "article");
  assert.equal(pageTypeOf("https://shop.example/2024/05/launch"), "article");
  assert.equal(pageTypeOf("https://shop.example/docs/api"), "docs");
  assert.equal(pageTypeOf("https://shop.example/pricing"), "pricing");
  assert.equal(pageTypeOf("https://shop.example/privacy-policy"), "legal");
  assert.equal(pageTypeOf("https://shop.example/red-shoe", ["Product"]), "product");
  assert.equal(pageTypeOf("https://shop.example/whatever"), "other");
});

const page = (path, { schema = [], updated = null } = {}) => ({
  url: `https://shop.example${path}`,
  finalUrl: `https://shop.example${path}`,
  isHtml: true,
  static: { schemaTypes: schema, wordCount: 800 },
  schemaArticle: { newestDate: updated }
});

test("the refresh queue ranks pages losing clicks, then valuable stale pages, and page types roll up traffic", () => {
  const pages = [
    page("/"),
    page("/blog/old-guide", { schema: ["Article"], updated: NOW - 800 * DAY }),
    page("/blog/fresh", { schema: ["Article"], updated: NOW - 10 * DAY }),
    page("/blog/steady-old", { schema: ["Article"], updated: NOW - 400 * DAY }),
    page("/products/a", { schema: ["Product"] })
  ];
  const searchPerformance = {
    status: "ready",
    pages: [
      { url: "https://shop.example/blog/old-guide", clicks: 40, previousClicks: 100, impressions: 900 },
      { url: "https://shop.example/blog/fresh", clicks: 60, previousClicks: 80, impressions: 500 },
      { url: "https://shop.example/blog/steady-old", clicks: 50, previousClicks: 52, impressions: 700 },
      { url: "https://shop.example/products/a", clicks: 5, previousClicks: 9, impressions: 100 },
      { url: "https://shop.example/", clicks: 300, previousClicks: 290, impressions: 4000 }
    ]
  };
  const findings = [{ pageUrl: "https://shop.example/blog/old-guide", severity: "warning" }];
  const refresh = buildContentRefresh({ pages, searchPerformance, findings, now: NOW });
  assert.deepEqual(
    refresh.refreshQueue.map((item) => [item.url.replace("https://shop.example", ""), item.reason]),
    [
      ["/blog/old-guide", "losing-clicks"],
      ["/blog/steady-old", "stale"]
    ]
  );
  assert.equal(refresh.refreshQueue[0].lastUpdated, "2024-09-26");
  const article = refresh.pageTypes.find((type) => type.type === "article");
  assert.deepEqual([article.pages, article.clicks, article.previousClicks, article.problems], [3, 150, 232, 1]);
  assert.equal(refresh.pageTypes[0].type, "home");
  const repairs = contentRefreshRepairs(refresh);
  assert.deepEqual(
    repairs.map((item) => item.issueId),
    ["content-refresh-declining", "content-refresh-stale"]
  );
  assert.match(repairs[0].proof, /lost 60 clicks/);

  const noSearch = buildContentRefresh({ pages, now: NOW });
  assert.equal(noSearch.hasSearchData, false);
  assert.equal(noSearch.refreshQueue.length, 0);
  assert.equal(contentRefreshRepairs(noSearch).length, 0);
});

test("Google's branded split wins; without it, the site name decides", () => {
  const google = brandSplitFromSearchConsole(
    [
      { keys: ["BRANDED"], clicks: 120, impressions: 400 },
      { keys: ["NON_BRANDED"], clicks: 80, impressions: 3000 }
    ],
    [{ keys: ["NON_BRANDED"], clicks: 100, impressions: 2800 }]
  );
  assert.equal(google.source, "search-console-branded-filter");
  assert.deepEqual(google.nonBranded, { clicks: 80, impressions: 3000, previousClicks: 100 });
  assert.equal(brandSplitFromSearchConsole([], []), null);
  const guess = brandSplitFromQueries(
    [
      { keys: ["acmeshoes login", "https://acmeshoes.com/"], clicks: 10, impressions: 20 },
      { keys: ["best running shoes", "https://acmeshoes.com/blog"], clicks: 3, impressions: 90 }
    ],
    [],
    "www.acmeshoes.com"
  );
  assert.equal(guess.source, "brand-name-match");
  assert.equal(guess.branded.clicks, 10);
  assert.equal(guess.nonBranded.impressions, 90);
});
