import assert from "node:assert/strict";
import test from "node:test";
import { pageType, pageTypeTakeaway, serpPageTypes } from "../shared/serp-page-types.js";

test("each kind of result is read from its address and title", () => {
  const cases = [
    [{ url: "https://acme.example/" }, "home"],
    [{ url: "https://acme.example/en-gb/" }, "home"],
    [{ url: "https://www.youtube.com/watch?v=abc" }, "video"],
    [{ url: "https://www.reddit.com/r/running/comments/1/best_shoes/" }, "forum"],
    [{ url: "https://community.acme.example/t/how-to-fix-it/42" }, "forum"],
    [{ url: "https://www.yelp.com/biz/joes-pizza-austin" }, "directory"],
    [{ url: "https://www.g2.com/categories/crm" }, "directory"],
    [{ url: "https://acme.example/tools/mortgage-calculator" }, "tool"],
    [{ url: "https://acme.example/bmi", title: "BMI Calculator for Adults" }, "tool"],
    [{ url: "https://www.amazon.com/Trail-Shoe/dp/B0123" }, "product"],
    [{ url: "https://shop.example/products/blue-trail-shoe" }, "product"],
    [{ url: "https://shop.example/collections/trail-shoes" }, "category"],
    [{ url: "https://acme.example/category/running/" }, "category"],
    [{ url: "https://acme.example/blog/choose-trail-shoes" }, "guide"],
    [{ url: "https://acme.example/2026/11/new-trail-shoes/" }, "guide"],
    [{ url: "https://acme.example/trail", title: "How to choose trail running shoes" }, "guide"],
    [{ url: "https://acme.example/shoes", title: "Best 10 trail shoes for 2026" }, "guide"],
    [{ url: "https://en.wikipedia.org/wiki/Trail_running" }, "guide"],
    [{ url: "https://acme.example/about-us" }, "other"],
    [{ url: "not a url" }, "other"]
  ];
  for (const [result, type] of cases) assert.equal(pageType(result), type, result.url);
});

test("the takeaway names the winning kind and compares the site's own page", () => {
  const counts = [
    { type: "guide", count: 7 },
    { type: "product", count: 2 },
    { type: "forum", count: 1 }
  ];
  assert.equal(
    pageTypeTakeaway(counts, 10, "product"),
    "7 of 10 are blog posts or guides; your page is a product page."
  );
  assert.equal(pageTypeTakeaway(counts, 10, "guide"), "7 of 10 are blog posts or guides, like yours.");
  assert.equal(pageTypeTakeaway(counts, 10, null), "7 of 10 are blog posts or guides.");
  assert.equal(
    pageTypeTakeaway(
      [
        { type: "guide", count: 4 },
        { type: "product", count: 3 },
        { type: "other", count: 2 },
        { type: "video", count: 1 }
      ],
      10,
      "other"
    ),
    "The top 10 is mixed: 4 blog posts or guides, 3 product pages, 1 video; your page is a general page."
  );
  assert.equal(pageTypeTakeaway([], 0, null), "");
});

test("tracked keywords get a page-type row, with mismatches first and the site's own type from its result title", () => {
  const guides = Array.from({ length: 7 }, (_, index) => ({
    position: index + 1,
    url: `https://site${index}.example/blog/trail-shoe-guide`,
    title: "Trail shoe guide"
  }));
  const summary = serpPageTypes([
    {
      keyword: "trail shoes guide",
      position: 8,
      url: "https://shop.example/products/trail-shoe",
      top: [
        ...guides,
        { position: 8, url: "https://shop.example/products/trail-shoe", title: "Trail Shoe" },
        { position: 9, url: "https://www.reddit.com/r/trailrunning/comments/9/x/" },
        { position: 10, url: "https://www.youtube.com/watch?v=1" }
      ]
    },
    {
      keyword: "buy trail shoes",
      position: 0,
      url: "",
      top: Array.from({ length: 10 }, (_, index) => ({
        position: index + 1,
        url: `https://store${index}.example/collections/trail`
      }))
    },
    { keyword: "no results yet", position: 0, top: [] }
  ]);
  assert.equal(summary.keywords, 2);
  assert.equal(summary.mismatches, 1);
  const [first, second] = summary.rows;
  assert.equal(first.keyword, "trail shoes guide");
  assert.equal(first.ownType, "product");
  assert.equal(first.mismatch, true);
  assert.equal(first.takeaway, "7 of 10 are blog posts or guides; your page is a product page.");
  assert.deepEqual(
    first.counts.map((row) => [row.type, row.count]),
    [
      ["guide", 7],
      ["product", 1],
      ["forum", 1],
      ["video", 1]
    ]
  );
  assert.equal(second.ownType, null);
  assert.equal(second.takeaway, "10 of 10 are category pages.");
  assert.equal(summary.overall[0].type, "category");
});

test("the site's crawled page title is preferred over the result title for its own page", () => {
  const summary = serpPageTypes(
    [
      {
        keyword: "mortgage",
        position: 2,
        url: "https://acme.example/mortgage",
        top: [
          { position: 1, url: "https://bank.example/mortgage-calculator" },
          { position: 2, url: "https://acme.example/mortgage", title: "Mortgages" }
        ]
      }
    ],
    [{ url: "https://acme.example/mortgage", title: "Mortgage calculator" }]
  );
  assert.equal(summary.rows[0].ownType, "tool");
  assert.equal(summary.rows[0].takeaway, "2 of 2 are tools, like yours.");
});
