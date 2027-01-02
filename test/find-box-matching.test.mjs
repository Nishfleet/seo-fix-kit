import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

import { finder } from "../shared/find-match.js";
import { searchTries } from "../shared/quoted-value.js";
import { matchHelpDocs } from "../src/lib/help-search.js";
import { checksIndexHtml } from "../worker/routes/checks.js";
import { glossaryIndexHtml, integrationsIndexHtml } from "../worker/routes/growth-pages.js";
import { helpIndexHtml } from "../worker/routes/help.js";
import { toolsIndexHtml } from "../worker/routes/tools.js";
import { TABLES } from "./find-box-queries.mjs";

const ORIGIN = "https://seofixkit.com";
const matches = finder();

const plain = (html) =>
  html
    .replace(/<[^>]*>/g, " ")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ")
    .trim();

const items = (html, name) =>
  [...html.matchAll(/<li\b[^>]*\sdata-filter-item(?:="([^"]*)")?[^>]*>([\s\S]*?)<\/li>/g)].map(([, words, inner]) => ({
    name: name(inner),
    text: `${plain(inner)} , ${plain(words || "")}`.toLowerCase()
  }));

const slugIn = (folder) => (inner) => new RegExp(`/${folder}/([\\w-]+)"`).exec(inner)?.[1] || "";

const PAGES = {
  tools: items(toolsIndexHtml(ORIGIN, { newLook: true }), slugIn("tools")),
  integrations: items(integrationsIndexHtml(ORIGIN, {}, { newLook: true }), slugIn("integrations")),
  glossary: items(glossaryIndexHtml(ORIGIN, { newLook: true }), slugIn("glossary")),
  checks: items(checksIndexHtml(ORIGIN, { newLook: true }), (inner) =>
    plain(inner.replace(/^<span class="check-sev[\s\S]*?<\/span>/, ""))
  )
};

const listHits = (page) => (query) => {
  const tries = searchTries(query.toLowerCase());
  const term = tries.find((one) => PAGES[page].some((item) => matches(item.text, one))) ?? tries[0];
  return PAGES[page].filter((item) => !term || matches(item.text, term)).map((item) => item.name);
};

const docHits = (query) =>
  [...helpIndexHtml(ORIGIN, query, {}, { newLook: true }).matchAll(/data-help-card data-slug="([\w-]+)"/g)].map(
    (match) => match[1]
  );

const HITS = {
  tools: listHits("tools"),
  integrations: listHits("integrations"),
  glossary: listHits("glossary"),
  checks: listHits("checks"),
  docs: docHits
};

const rows = (table) =>
  table
    .trim()
    .split("\n")
    .map((line) => {
      const [query, wanted = "", unwanted = ""] = line.split("|").map((part) => part.trim());
      const list = (part) => (part ? part.split(/\s*;\s*/) : []);
      return { query, wanted: list(wanted), unwanted: list(unwanted) };
    });

for (const [page, table] of Object.entries(TABLES)) {
  test(`the ${page} find box shows what each typed query names and nothing it does not`, () => {
    const all = rows(table);
    assert.ok(all.length >= 150, `${page} has ${all.length} queries`);
    const wrong = [];
    for (const { query, wanted, unwanted } of all) {
      const hits = HITS[page](query);
      const has = page === "checks" ? (name) => hits.some((hit) => hit.includes(name)) : (name) => hits.includes(name);
      const missing = wanted.filter((name) => !has(name));
      const extra = unwanted.filter((name) => has(name));
      if (!wanted.length && !unwanted.length && hits.length) extra.push(...hits.slice(0, 4));
      if (missing.length || extra.length) wrong.push(`${query}: missing [${missing}] extra [${extra}]`);
    }
    assert.deepEqual(wrong, []);
  });
}

test("the find box script on server pages matches as the shared matcher does", async () => {
  const script = await readFile(new URL("../public/new-look-site.js", import.meta.url), "utf8");
  const source = script.slice(script.indexOf("function finder()"), script.indexOf("const matches = finder();"));
  const copy = new Function(`${source}; return finder();`)();
  for (const [page, table] of Object.entries(TABLES)) {
    if (!PAGES[page]) continue;
    for (const { query } of rows(table))
      for (const item of PAGES[page])
        assert.equal(copy(item.text, query), matches(item.text, query), `${query} in ${item.name}`);
  }
});

test("a partly typed last word keeps narrowing the list", () => {
  const text = "manage billing, cancel or pause your plan, download invoices, open graph, json-ld, soft 404";
  for (const word of ["cancellation", "invoicing", "opengraph", "jsonld", "soft 404s", "open-graph"])
    for (let length = 1; length <= word.length; length++)
      assert.equal(matches(text, word.slice(0, length)), true, word.slice(0, length));
});

test("a typed word never matches from inside another word", () => {
  for (const [word, text] of [
    ["og", "google"],
    ["ads", "leads"],
    ["ads", "add a header"],
    ["map", "sitemap"],
    ["them", "the meta tag"],
    ["tags", "staging"],
    ["news", "what is new"],
    ["https", "http headers"]
  ])
    assert.equal(matches(text, word), false, `${word} in ${text}`);
});

test("symbols alone are searched for as typed", () => {
  assert.equal(matches("the <title> element", "<"), true);
  assert.equal(matches("the title element", "<"), false);
});

test("the in-app help search reads endings the same way", () => {
  const entries = [{ title: "Manage billing, cancel or pause", words: "invoices", path: "/docs/billing" }];
  for (const query of ["cancellation", "invoicing", "cancel billing", "billing cancel"])
    assert.equal(matchHelpDocs(query, entries).length, 1, query);
});

test("filler words in a typed question do not empty the list", () => {
  assert.equal(matches("open graph generator share tags for x", "how do i add a generator for my tags"), false);
  assert.equal(matches("word counter", "free word counter tool"), true);
  assert.equal(matches("open graph generator share tags for x", "a generator for my share tags"), true);
});
