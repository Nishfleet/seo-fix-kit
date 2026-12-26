import assert from "node:assert/strict";
import test from "node:test";
import { categoryFromUrl } from "../shared/meta-templates.js";

test("a category from an accented address keeps its letters' case", () => {
  assert.equal(categoryFromUrl("https://shop.example/caf%C3%A9-tables/oak"), "Café Tables");
  assert.equal(categoryFromUrl("https://shop.example/m%C3%B6bel/oak-chair"), "Möbel");
  assert.equal(categoryFromUrl("https://shop.example/kids-shoes/red"), "Kids Shoes");
  assert.equal(categoryFromUrl("https://shop.example/men%27s-boots/red"), "Men's Boots");
});

test("a stray percent sign in an address gives a category instead of an error", () => {
  assert.equal(categoryFromUrl("https://shop.example/50%off-sale/oak"), "50%Off Sale");
  assert.equal(categoryFromUrl("https://shop.example/products/123/oak"), "");
});
