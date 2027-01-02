import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

import { holdsTerm } from "../shared/quoted-value.js";
import { visibleIssueList } from "../shared/issue-list.js";
import { matchHelpDocs } from "../src/lib/help-search.js";
import { filterJumpItems } from "../src/lib/shortcuts.js";
import { helpRank, queryTries } from "../worker/routes/help.js";

const FOUND = [
  ["redirects", "a redirect map"],
  ["meta tags", "meta tag generator"],
  ["broken links", "broken link"],
  ["canonical tags", "canonical tag"],
  ["title-tags", "title-tag"],
  ["classes", "one class"],
  ["boxes", "search box"],
  ["caches", "browser cache"],
  ["pages", "one page"],
  ["queries", "a query"],
  ["cookies", "cookie banner"],
  ["indices", "search index"],
  ["statuses", "status code"],
  ["apis", "the api"],
  ["redirect", "redirects"]
];

const NOT_FOUND = [
  ["news", "what is new"],
  ["https", "http headers"],
  ["tags", "staging"],
  ["ads", "add a header"],
  ["apis", "rapid checks"],
  ["images", "imagery"],
  ["status", "statute"],
  ["analysis", "analytics"],
  ["broken links", "broken linking"],
  ["sitemaps", "site map"]
];

test("a plural search term finds the singular word and nothing that only looks like it", () => {
  for (const [term, text] of FOUND) assert.equal(holdsTerm(text, term), true, `${term} in ${text}`);
  for (const [term, text] of NOT_FOUND) assert.equal(holdsTerm(text, term), false, `${term} in ${text}`);
});

test("every find box reads a plural the same way", () => {
  assert.equal(matchHelpDocs("redirects", [{ title: "Add a redirect", words: "", path: "/docs/r" }]).length, 1);
  assert.equal(filterJumpItems([{ label: "Report" }], "reports").length, 1);
  assert.equal(visibleIssueList([{ title: "Broken link" }], { query: "broken links" }).length, 1);
  const entry = { title: "add a passkey", summary: "", text: "" };
  assert.ok(helpRank(entry, queryTries("passkeys")[0]) > 0);
});

test("the find box script on server pages reads plurals as the shared helpers do", async () => {
  const script = await readFile(new URL("../public/new-look-site.js", import.meta.url), "utf8");
  const source = script.slice(script.indexOf("const holdsSingular"), script.indexOf("const make = "));
  const copy = new Function(`${source}; return holdsTerm;`)();
  for (const [term, text] of [...FOUND, ...NOT_FOUND]) assert.equal(copy(text, term), holdsTerm(text, term), term);
});
