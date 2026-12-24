import assert from "node:assert/strict";
import test from "node:test";
import { helpSearchIndex } from "../worker/routes/help.js";
import { helpKind, loadHelpIndex, matchHelpDocs, POPULAR } from "../src/lib/help-search.js";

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

test("each Help search result names its kind: an issue page, a glossary term or a docs page", () => {
  assert.equal(helpKind("/issues/missing-canonical"), "Issue");
  assert.equal(helpKind("/glossary/canonical-tag"), "Glossary");
  assert.equal(helpKind("/glossary"), "Glossary");
  assert.equal(helpKind("/docs/webhooks"), "Docs");
  assert.equal(helpKind("/methodology"), "Docs");
});

test("a failed Help index load reports the failure instead of passing off the popular articles, and the next load fetches again", async (t) => {
  const answers = [
    new Response("", { status: 500 }),
    Response.json([{ title: "Webhooks", path: "/docs/webhooks", words: "" }])
  ];
  const calls = [];
  t.mock.method(globalThis, "fetch", async (url) => {
    calls.push(String(url));
    return answers.shift();
  });
  assert.equal(await loadHelpIndex(), null);
  assert.deepEqual(await loadHelpIndex(), [{ title: "Webhooks", path: "/docs/webhooks", words: "" }]);
  assert.deepEqual(await loadHelpIndex(), [{ title: "Webhooks", path: "/docs/webhooks", words: "" }]);
  assert.deepEqual(calls, ["/help-index.json", "/help-index.json"]);
});
