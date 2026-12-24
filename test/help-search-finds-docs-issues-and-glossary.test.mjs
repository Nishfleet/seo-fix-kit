import assert from "node:assert/strict";
import test from "node:test";
import { helpSearchIndex } from "../worker/routes/help.js";
import { matchHelpDocs, POPULAR } from "../src/lib/help-search.js";

test("the Help search index lists docs articles, issue explanations, glossary terms and the docs pages", () => {
  const index = helpSearchIndex();
  const paths = new Set(index.map((entry) => entry.path));
  for (const path of [
    "/docs/webhooks",
    "/docs/api",
    "/issues/missing-canonical",
    "/glossary/canonical-tag",
    "/glossary"
  ])
    assert.ok(paths.has(path), path);
  assert.equal(paths.size, index.length, "each page is listed once");
  for (const entry of index) {
    assert.equal(typeof entry.title, "string");
    assert.ok(entry.title.length > 0);
    assert.match(entry.path, /^\/[a-z0-9/-]*$/);
  }
});

test("the Help search index leaves out the article of a feature that is switched off", () => {
  const on = helpSearchIndex().map((entry) => entry.path);
  const off = helpSearchIndex({ features: { referrals: false } }).map((entry) => entry.path);
  assert.ok(on.includes("/docs/referrals"));
  assert.ok(!off.includes("/docs/referrals"));
});

test("Help search finds a glossary term and an issue by a word in their titles, title matches first", () => {
  const found = matchHelpDocs("canonical", helpSearchIndex());
  const paths = found.map((entry) => entry.path);
  assert.ok(paths.includes("/glossary/canonical-tag"));
  assert.ok(paths.includes("/issues/missing-canonical"));
  assert.ok(
    paths.indexOf("/glossary/canonical-tag") < paths.indexOf("/docs/key-page-watch") ||
      !paths.includes("/docs/key-page-watch")
  );
  assert.ok(found.length <= 6);
});

test("Help search returns nothing for words no page holds, and the popular articles for an empty query", () => {
  assert.deepEqual(matchHelpDocs("canonicalzzzqx", helpSearchIndex()), []);
  assert.deepEqual(matchHelpDocs("   ", helpSearchIndex()), POPULAR);
});
