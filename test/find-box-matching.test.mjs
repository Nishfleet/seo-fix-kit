import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

import { CHECK_AREAS } from "../shared/check-catalogue.js";
import { finder } from "../shared/find-match.js";
import { searchTries } from "../shared/quoted-value.js";
import { matchHelpDocs, searchHelpDocs } from "../src/lib/help-search.js";
import { areaTopics } from "../worker/lib/find-keywords.js";
import { apiReferenceHtml } from "../worker/routes/api-reference.js";
import { checksIndexHtml } from "../worker/routes/checks.js";
import { glossaryIndexHtml, integrationsIndexHtml } from "../worker/routes/growth-pages.js";
import { helpIndexHtml } from "../worker/routes/help.js";
import { toolsIndexHtml } from "../worker/routes/tools.js";
import { FIRST_THREE, TABLES } from "./find-box-queries.mjs";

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

const SEVERITY = /(?:<span class="check-sev[^>]*>|<em>)([\s\S]*?)<\/(?:span|em)>/;

const shownName = (inner) =>
  (/<strong>([\s\S]*?)<\/strong>/.exec(inner) ||
    /<a\b[^>]*>([\s\S]*?)<\/a>/.exec(inner) ||
    /<span>([\s\S]*?)<\/span>\s*$/.exec(inner))[1];

const topicsBefore = (before) => [...before.matchAll(/data-filter-topics="([^"]*)"/g)].at(-1)?.[1] || "";

const items = (html, name, groupOf = () => "") =>
  [...html.matchAll(/<li\b[^>]*\sdata-filter-item(?:="([^"]*)")?[^>]*>([\s\S]*?)<\/li>/g)].map((match) => {
    const [, words = "", inner] = match;
    const tag = SEVERITY.exec(inner)?.[1] || "";
    return {
      name: name(inner),
      list: groupOf(html.slice(0, match.index)),
      entry: {
        title: plain(shownName(inner).replace(/<span>(?:GET|POST|PUT|PATCH|DELETE)<\/span>/, "")).toLowerCase(),
        name: `${plain(shownName(inner))} , ${plain(words)}`.toLowerCase(),
        text: `${plain(inner.replace(SEVERITY, ""))} , ${plain(words)}`.toLowerCase(),
        group: `${tag} ${plain(groupOf(html.slice(0, match.index)))}`.toLowerCase(),
        topics: plain(topicsBefore(html.slice(0, match.index))).toLowerCase()
      }
    };
  });

const areaHeading = (before) => [...before.matchAll(/<summary><h2>([\s\S]*?)<\/h2>/g)].at(-1)?.[1] || "";

const lastHeading = (before) => [...before.matchAll(/<(?:h2|summary)\b[^>]*>([^<]*)/g)].at(-1)?.[1] || "";

const slugIn = (folder) => (inner) => new RegExp(`/${folder}/([\\w-]+)"`).exec(inner)?.[1] || "";

const PAGES = {
  tools: items(toolsIndexHtml(ORIGIN, { newLook: true }), slugIn("tools"), lastHeading),
  integrations: items(integrationsIndexHtml(ORIGIN, {}, { newLook: true }), slugIn("integrations"), lastHeading),
  glossary: items(glossaryIndexHtml(ORIGIN, { newLook: true }), slugIn("glossary"), lastHeading),
  checks: items(checksIndexHtml(ORIGIN, { newLook: true }), (inner) => plain(inner.replace(SEVERITY, "")), areaHeading),
  api: items(
    apiReferenceHtml(ORIGIN, { newLook: true }),
    (inner) => /href="#(\w+)"/.exec(inner)?.[1] || "",
    lastHeading
  )
};

const listHits = (page) => (query) => {
  const tries = searchTries(query.toLowerCase());
  const entries = PAGES[page].map((item) => item.entry);
  const term = tries.find((one) => matches.pick(entries, one).some(Boolean)) ?? tries[0];
  const hits = term ? matches.pick(entries, term) : [];
  const best = new Map();
  PAGES[page].forEach((item, at) => best.set(item.list, Math.max(best.get(item.list) || 0, hits[at] || 0)));
  const lists = [...best.keys()].sort((a, b) => best.get(b) - best.get(a));
  return PAGES[page]
    .map((item, at) => ({ item, score: term ? hits[at] : 1 }))
    .filter(({ score }) => score)
    .sort((a, b) => lists.indexOf(a.item.list) - lists.indexOf(b.item.list) || b.score - a.score)
    .map(({ item }) => item.name);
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
  api: listHits("api"),
  docs: docHits
};

const rows = (table) =>
  table
    .trim()
    .split("\n")
    .map((line) => {
      const [query, wanted = "", unwanted = "", most = ""] = line.split("|").map((part) => part.trim());
      const list = (part) => (part ? part.split(/\s*;\s*/) : []);
      return { query, wanted: list(wanted), unwanted: list(unwanted), most: most ? Number(most) : NaN };
    });

for (const [page, table] of Object.entries(TABLES)) {
  test(`the ${page} find box shows what each typed query names and nothing it does not`, () => {
    const all = rows(table);
    assert.ok(all.length >= (page === "api" ? 40 : 150), `${page} has ${all.length} queries`);
    const wrong = [];
    for (const { query, wanted, unwanted, most } of all) {
      const hits = HITS[page](query);
      const has = page === "checks" ? (name) => hits.some((hit) => hit.includes(name)) : (name) => hits.includes(name);
      const missing = wanted.filter((name) => !has(name));
      const extra = unwanted.filter((name) => has(name));
      if (!Number.isInteger(most)) wrong.push(`${query}: has no upper bound`);
      else if (hits.length > most) wrong.push(`${query}: ${hits.length} hits, at most ${most}`);
      if (missing.length || extra.length) wrong.push(`${query}: missing [${missing}] extra [${extra}]`);
    }
    assert.deepEqual(wrong, []);
  });
}

for (const [page, table] of Object.entries(FIRST_THREE)) {
  test(`the ${page} find box lists what a visitor's question names among the first three`, () => {
    const all = rows(table);
    assert.ok(all.length >= 90, `${page} has ${all.length} queries`);
    const wrong = [];
    for (const { query, wanted } of all) {
      if (!wanted.length) continue;
      const first = HITS[page](query).slice(0, 3);
      const named = (hit) =>
        wanted.some((name) => (page === "checks" ? hit.toLowerCase().includes(name.toLowerCase()) : hit === name));
      if (!first.some(named)) wrong.push(`${query}: first are [${first}], wanted one of [${wanted}]`);
    }
    assert.deepEqual(wrong, []);
  });
}

test("a query that matches nothing still names the nearest entries", () => {
  const entries = PAGES.tools.map((item) => item.entry);
  for (const [query, named] of [
    ["keyword research", "keyword-density"],
    ["hreflnag", "hreflang"],
    ["sitemap compressor", "sitemap-generator"]
  ]) {
    assert.equal(matches.pick(entries, query).some(Boolean), false, query);
    const near = matches.closest(entries, query).map((at) => PAGES.tools[at].name);
    if (named) assert.ok(near.includes(named), `${query}: ${near}`);
    assert.ok(near.length <= 3, query);
  }
});

test("a help search that no article answers in full lists the closest articles as such", () => {
  const html = helpIndexHtml(ORIGIN, "refund zzqq", {}, { newLook: true });
  assert.match(html, /<strong>Closest matches\.<\/strong>/);
  assert.equal(docHits("refund zzqq")[0], "refunds");
  assert.match(html, /\d+ closest match(es)?<\/p>/);
  const none = helpIndexHtml(ORIGIN, "zzqq vvxx", {}, { newLook: true });
  assert.match(none, /<strong>Nothing matches\.<\/strong>/);
  assert.equal(docHits("zzqq vvxx").length, 0);
});

const shownFor = (page, query) => {
  const hits = HITS[page](query);
  if (hits.length || page === "docs") return hits;
  const entries = PAGES[page].map((item) => item.entry);
  return matches.closest(entries, searchTries(query)[0]).map((at) => PAGES[page][at].name);
};

test("everyday phrases put the obvious entry among the first three on every find box", () => {
  const wrong = [];
  for (const [page, query, wanted] of [
    ["integrations", "send alerts", "slack"],
    ["integrations", "send alerts to my team", "slack"],
    ["integrations", "send notifications", "slack"],
    ["integrations", "post to slack", "slack"],
    ["tools", "can google see my page", "indexability-checker"],
    ["tools", "check if google can see my page", "indexability-checker"],
    ["tools", "why is my page not on google", "indexability-checker"],
    ["tools", "is my page on google", "indexability-checker"],
    ["tools", "what does my title look like", "serp-preview"],
    ["tools", "check broken links", "redirect-checker"],
    ["tools", "broken links", "redirect-checker"],
    ["tools", "checking links", "redirect-checker"],
    ["glossary", "is my page on google", "indexability"],
    ["docs", "invite a colleague", "teammates"],
    ["docs", "add my coworker", "teammates"],
    ["docs", "stop emails", "monitoring-and-alerts"],
    ["docs", "send alerts", "monitoring-and-alerts"],
    ["docs", "post to slack", "monitoring-and-alerts"],
    ["docs", "is my page on google", "google-search-console"],
    ["checks", "is my page on google", "out of google"]
  ]) {
    const first = shownFor(page, query).slice(0, 3);
    if (!first.some((hit) => (page === "checks" ? hit.toLowerCase().includes(wanted) : hit === wanted)))
      wrong.push(`${page} "${query}": [${first}], wanted ${wanted}`);
  }
  assert.deepEqual(wrong, []);
});

test("a phrase that only partly matches lists the entries holding the most of its words", () => {
  const entries = [
    { title: "billing", name: "billing", text: "billing" },
    { title: "invite teammates", name: "invite teammates", text: "invite teammates" },
    { title: "invite clients", name: "invite clients , portal", text: "invite clients portal" }
  ];
  assert.deepEqual(matches.closest(entries, "invite a portal gremlin"), [2]);
  assert.deepEqual(matches.closest(entries, "invite a gremlin"), [1, 2]);
  assert.deepEqual(matches.closest(entries, "gremlin not on a page"), []);
  const help = searchHelpDocs("invite gremlin", [
    { title: "Invite teammates", words: "seats", path: "/docs/teammates" }
  ]);
  assert.equal(help.near, true);
  assert.equal(help.docs.length, 1);
  assert.deepEqual(searchHelpDocs("gremlin", [{ title: "Invite teammates", words: "", path: "/docs/t" }]), {
    docs: [],
    near: false
  });
});

test("the find box script on server pages matches as the shared matcher does", async () => {
  const script = await readFile(new URL("../public/new-look-site.js", import.meta.url), "utf8");
  const source = script.slice(script.indexOf("function finder()"), script.indexOf("const matches = finder();"));
  const copy = new Function(`${source}; return finder();`)();
  for (const [page, table] of [...Object.entries(TABLES), ...Object.entries(FIRST_THREE)]) {
    if (!PAGES[page]) continue;
    const entries = PAGES[page].map((item) => item.entry);
    for (const { query } of rows(table)) {
      assert.deepEqual(copy.pick(entries, query), matches.pick(entries, query), query);
      assert.deepEqual(copy.closest(entries, query), matches.closest(entries, query), query);
      for (const item of entries)
        for (const whole of [false, true])
          assert.equal(copy(item.text, query, whole), matches(item.text, query, whole), `${query} in ${item.text}`);
    }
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

const IDLE_WORDS = (
  "am any are be been being can could did do does had has have how if is may might must should was were will would " +
  "what when where whether which who why while unless because although though then than also just really actually " +
  "still even ever please anyway so but or that this these those they them their there it its my i me we our you your " +
  "the a an to of for and get happens"
).split(" ");

test("question, condition and filler words never change what a find box shows", () => {
  const asked = {
    tools: ["page blocked", "google index page"],
    integrations: ["notify team", "shopify"],
    glossary: ["canonical wrong", "block bot"],
    checks: ["no h1", "images too big"],
    docs: ["audit fails", "cancel", "low score"]
  };
  const wrong = [];
  for (const [page, queries] of Object.entries(asked))
    for (const query of queries) {
      const plainly = [...HITS[page](query)].sort();
      assert.ok(plainly.length, `${page} ${query}`);
      for (const word of IDLE_WORDS) {
        const padded = [...HITS[page](`${word} ${query}`)].sort();
        if (String(padded) !== String(plainly)) wrong.push(`${page} "${word} ${query}": [${padded}]`);
      }
    }
  assert.deepEqual(wrong, []);
});

test("every tool is found by create, make, generate or build and its name", () => {
  const short = {
    "meta-tags": "meta tags",
    "open-graph": "open graph tags",
    schema: "schema",
    "robots-txt": "robots.txt",
    "robots-txt-tester": "robots.txt test",
    "llms-txt": "llms.txt",
    hreflang: "hreflang",
    redirects: "redirect",
    "sitemap-generator": "sitemap",
    "utm-builder": "utm link",
    "word-counter": "word count",
    "keyword-density": "keyword density",
    disavow: "disavow file",
    "serp-preview": "serp preview",
    "seo-checklist": "seo checklist",
    "redirect-checker": "redirect check",
    "http-header-checker": "header check",
    "indexability-checker": "indexability check",
    "ai-crawler-checker": "ai crawler check",
    "structured-data-validator": "structured data validation",
    "core-web-vitals": "core web vitals"
  };
  const tools = PAGES.tools.map((item) => [item.name, item.entry.title]);
  assert.deepEqual(tools.map(([slug]) => slug).sort(), Object.keys(short).sort());
  const wrong = [];
  for (const [slug, title] of tools)
    for (const verb of ["create", "make", "generate", "build", "how do i create a"])
      for (const name of [title, short[slug]]) {
        const first = HITS.tools(`${verb} ${name}`).slice(0, 3);
        if (!first.includes(slug)) wrong.push(`${verb} ${name}: [${first}]`);
      }
  assert.deepEqual(wrong, []);
});

test('a "no" query lists the check for the missing thing first', () => {
  const wrong = [];
  for (const [query, check] of [
    ["no h1", "Missing H1"],
    ["i have no h1", "Missing H1"],
    ["my page has no h1", "Missing H1"],
    ["what if there is no h1", "Missing H1"],
    ["no meta description", "Missing meta description"],
    ["no canonical", "Missing canonical URL"],
    ["no canonical url", "Missing canonical URL"],
    ["no alt text", "Images missing alt attributes"],
    ["no favicon", "No favicon"],
    ["no viewport", "Viewport meta tag missing"],
    ["no doctype", "HTML doctype missing"],
    ["no character encoding", "Character encoding missing"],
    ["no hsts", "HSTS security header missing"],
    ["no sitemap", "Sitemap not found"],
    ["no robots.txt", "robots.txt not found"],
    ["no security headers", "Basic security headers missing"]
  ]) {
    const first = HITS.checks(query)[0];
    if (first !== check) wrong.push(`${query}: ${first}`);
  }
  assert.deepEqual(wrong, []);
});

test('"no index" and "no follow" are still read as the single words', () => {
  for (const [query, joined] of [
    ["no index", "noindex"],
    ["no follow", "nofollow"]
  ]) {
    const page = joined === "nofollow" ? "glossary" : "checks";
    assert.ok(HITS[page](query)[0].toLowerCase().includes(joined), `${query}: ${HITS[page](query)[0]}`);
  }
});

test("slow-site wording finds the Core Web Vitals checker", () => {
  for (const query of [
    "slow site",
    "my site is slow",
    "why is my site slow",
    "why is my website so slow",
    "my website is too slow",
    "slow loading",
    "pages load slowly",
    "make my site faster",
    "speed up my site"
  ])
    assert.equal(HITS.tools(query)[0], "core-web-vitals", query);
});

test("wording about the same text on several pages finds duplicate content", () => {
  for (const query of [
    "duplicate pages",
    "same content on two pages",
    "same text on two pages",
    "two pages with the same content",
    "copied content",
    "copied pages",
    "identical pages",
    "repeated content",
    "scraped content"
  ])
    assert.equal(HITS.glossary(query)[0], "duplicate-content", query);
});

test("asking for a missing title lists the missing title check first", () => {
  for (const query of ["missing title", "no title", "no title tag", "missing page title", "title too short"])
    assert.equal(HITS.checks(query)[0], "Missing or weak title", query);
});

test("an area's name and its everyday synonyms list every check in that area", () => {
  const wrong = [];
  const all = (area) => PAGES.checks.filter((item) => item.list === area).map((item) => item.name);
  for (const { id, title } of CHECK_AREAS) {
    const heading = title.replace(/&/g, "&amp;");
    for (const query of [title.replace(/,/g, ""), ...areaTopics(id).split(", ")]) {
      const hits = new Set(HITS.checks(query));
      const missing = all(heading).filter((name) => !hits.has(name));
      if (!all(heading).length || missing.length) wrong.push(`${query}: ${missing.length} of ${heading} missing`);
    }
  }
  assert.deepEqual(wrong, []);
});

test("everyday speed and 404 phrases find the checks they name", () => {
  for (const [query, wanted] of [
    ["slow site", ["Slow rendered load", "Slow server response (TTFB)", "Slow Largest Contentful Paint"]],
    ["404 errors", ["Unknown URLs return 200 instead of 404 (soft 404)", "Broken internal links"]],
    ["gdpr", ["Trackers load before the visitor answers the cookie banner"]]
  ]) {
    const hits = HITS.checks(query);
    assert.deepEqual(
      wanted.filter((name) => !hits.includes(name)),
      [],
      query
    );
  }
});
