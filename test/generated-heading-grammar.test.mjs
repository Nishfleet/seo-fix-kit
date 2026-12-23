import assert from "node:assert/strict";
import test from "node:test";
import { articleFor, lowerFirst } from "../shared/acquisition-pages.js";

test("generated headings keep names and acronyms intact", () => {
  assert.equal(lowerFirst("Open Graph generator"), "Open Graph generator");
  assert.equal(lowerFirst("H1 heading"), "H1 heading");
  assert.equal(lowerFirst("Missing title"), "missing title");
  assert.equal(articleFor("SE Ranking"), "an");
  assert.equal(articleFor("URL"), "a");
  assert.equal(articleFor("Ahrefs"), "an");
  assert.equal(articleFor("Semrush"), "a");
});
