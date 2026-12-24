import assert from "node:assert/strict";
import test from "node:test";
import { rankRepairPlanByBuyingPages, touchesBuyingPage } from "../shared/search-data.js";

const item = (title, severity, url) => ({ title, severity, affectedPages: [url] });

test("pricing, checkout, sign-up, demo and product pages count as close to a sale", () => {
  for (const path of ["/pricing", "/plans/", "/checkout", "/sign-up", "/book-a-demo", "/products/shoe", "/contact"])
    assert.equal(touchesBuyingPage(item("x", "warning", `https://shop.example${path}`)), true, path);
  for (const path of ["/blog/how-to", "/about", "/"])
    assert.equal(touchesBuyingPage(item("x", "warning", `https://shop.example${path}`)), false, path);
});

test("without search data, fixes on buying pages lead within each severity", () => {
  const plan = [
    item("Blog title too long", "warning", "https://shop.example/blog/a"),
    item("Pricing title too long", "warning", "https://shop.example/pricing"),
    item("Blog noindex", "critical", "https://shop.example/blog/b"),
    item("About alt text", "notice", "https://shop.example/about"),
    item("Checkout alt text", "notice", "https://shop.example/checkout")
  ];
  assert.deepEqual(
    rankRepairPlanByBuyingPages(plan, null).map((row) => row.title),
    ["Blog noindex", "Pricing title too long", "Blog title too long", "Checkout alt text", "About alt text"]
  );
});

test("with Search Console data the traffic ranking stands", () => {
  const plan = [
    item("Blog", "warning", "https://shop.example/blog/a"),
    item("Pricing", "warning", "https://shop.example/pricing")
  ];
  assert.equal(rankRepairPlanByBuyingPages(plan, { status: "ready" }), plan);
});
