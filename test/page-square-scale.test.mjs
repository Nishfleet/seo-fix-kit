import assert from "node:assert/strict";
import test from "node:test";
import { PAGE_MAP_PER_SQUARE, perSquareLabel, sitePagesPerSquare } from "../src/lib/crawl-band.js";

test("every page grid names its scale in the same words: the page map is one page a square", () => {
  assert.equal(perSquareLabel(PAGE_MAP_PER_SQUARE), "1 page a square");
  assert.equal(perSquareLabel(sitePagesPerSquare(1248)), "8 pages a square");
});
