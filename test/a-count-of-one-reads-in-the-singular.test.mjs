import assert from "node:assert/strict";
import test from "node:test";
import { sectionSummary } from "../src/lib/crawl-map.js";

test("a site section with one page says 1 page", () => {
  const section = { label: "/blog", pages: [{ tone: "clean" }] };
  assert.match(sectionSummary(/** @type {any} */ (section)), /^\/blog: 1 page, /);
});
