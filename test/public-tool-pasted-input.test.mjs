import assert from "node:assert/strict";
import { test } from "node:test";
import {
  disavow,
  hreflang,
  llmsTxt,
  metaTags,
  robotsTest,
  robotsTxt,
  schemaMarkup,
  sitemapXml,
  utmLink,
  wordCount
} from "../shared/free-tools/generators.js";
import { redirects } from "../shared/free-tools/redirects.js";
import { renderOutput } from "../shared/free-tools/render.js";

const status = (result) => /tool-status[^>]*>([^<]*)</.exec(renderOutput(result))[1];
const texts = (result, level = "error") => result.notes.filter((note) => note.level === level).map((note) => note.text);
const markupJson = (code) => JSON.parse(code.slice(code.indexOf(">") + 1, code.lastIndexOf("<")));
const faqResult = (faq) => schemaMarkup({ schemaType: "FAQPage", faq });
const questions = (faq) =>
  (markupJson(faqResult(faq).code).mainEntity ?? []).map((entry) => [entry.name, entry.acceptedAnswer.text]);
const crumbs = (breadcrumbs) =>
  markupJson(schemaMarkup({ schemaType: "BreadcrumbList", breadcrumbs }).code).itemListElement.map(({ name, item }) => [
    name,
    item
  ]);

const SHIP = [
  ["Do you ship?", "Yes, worldwide."],
  ["Do you fit?", "Yes."]
];

test("FAQ questions and answers are read however they were pasted", () => {
  for (const typed of [
    "Do you ship? Yes, worldwide.\nDo you fit? Yes.",
    "Do you ship? | Yes, worldwide.\nDo you fit? | Yes.",
    "- Do you ship? | Yes, worldwide.\n2. Do you fit? | Yes.",
    "1. Do you ship?\nYes, worldwide.\n\n2) Do you fit?\n- Yes.",
    "Q: Do you ship?\r\nA: Yes, worldwide.\r\n\r\nQ: Do you fit?\r\nA: Yes.",
    "**Q:** Do you ship?\n**A:** Yes, worldwide.\n**Q:** Do you fit? **A:** Yes.",
    "### Do you ship?\n\nYes, worldwide.\n\n**Do you fit?**\n\nYes.",
    "Question\tAnswer\nDo you ship?\tYes, worldwide.\nDo you fit?\tYes.",
    'Question,Answer\n"Do you ship?","Yes, worldwide."\nDo you fit?,Yes.',
    "| Question | Answer |\n|---|---|\n| Do you ship? | Yes, worldwide. |\n| Do you fit? | Yes. |",
    "Q:\nDo you ship?\nA:\nYes, worldwide.\nDo\u00a0you fit?\nYes."
  ]) {
    assert.deepEqual(questions(typed), SHIP, typed);
    assert.equal(status(faqResult(typed)), "Ready to use", typed);
  }
  assert.deepEqual(questions("How?\n1. Open it.\n2. Click."), [["How?", "1. Open it. 2. Click."]]);
});

test("an FAQ line that may not be what it was read as is never marked ready", () => {
  const leftover = faqResult("- Q1? | A1\n2. Q2? | A2\nQ3 no answer");
  assert.deepEqual(texts(leftover), ["“Q3 no answer” has no answer and was left out."]);
  assert.doesNotMatch(leftover.code, /Q3/);
  for (const typed of [
    "Opening hours\n9 to 5",
    "Do you ship?\nYes.\nReturns? Within 60 days.",
    "[10:02] Sam: Do you ship?\n[10:03] Me: yes",
    "1 | Do you ship? | Yes"
  ])
    assert.match(status(faqResult(typed)), /to check$/, typed);
});

test("numbered, bulleted, linked and quoted addresses are read by every list of addresses", () => {
  const typed =
    "1. https://a.example/1\n2) <https://a.example/2>\n- [Three](https://a.example/3)\n“https://a.example/4”";
  const expected = [1, 2, 3, 4].map((n) => `https://a.example/${n}`);
  const found = (code) => [...code.matchAll(/https:\/\/a\.example\/\d/g)].map(([url]) => url);
  for (const result of [
    sitemapXml({ urls: typed }),
    robotsTxt({ sitemaps: typed }),
    disavow({ entries: typed, mode: "url" }),
    schemaMarkup({ name: "A", url: "https://a.example/", sameAs: typed })
  ]) {
    assert.deepEqual(found(result.code), expected, result.filename);
    assert.deepEqual(texts(result), [], result.filename);
  }
});

test("numbered lines, tables and links are read by the other list boxes", () => {
  const robots = robotsTxt({
    disallow: "1. /a\n2) /b\n`/c`\n| /d |\n[Cart](/cart)",
    customBlocked: "1. BazBot\n2. FooBot",
    aiTraining: "allow"
  });
  assert.equal(
    robots.code,
    "User-agent: *\nDisallow: /a\nDisallow: /b\nDisallow: /c\nDisallow: /d\nDisallow: /cart\n\nUser-agent: BazBot\nUser-agent: FooBot\nDisallow: /\n"
  );
  for (const rules of [
    "1. /a /b\n2) /c -> /d",
    "| Old | New |\n|---|---|\n| /a | /b |\n| /c | /d |",
    '"/a","/b"\n/c\t/d\t301'
  ])
    assert.equal(
      redirects({ rules }).code,
      "RewriteEngine On\nRewriteRule ^a$ /b [R=301,L]\nRewriteRule ^c$ /d [R=301,L]",
      rules
    );
  for (const entries of [
    "1. en | https://a.example/\n2) de | https://a.example/de/",
    "en\thttps://a.example/\r\nde\thttps://a.example/de/",
    '"en","https://a.example/"\n[de](https://a.example/de/)',
    "| Lang | URL |\n|---|---|\n| en | https://a.example/ |\n| de | https://a.example/de/ |"
  ]) {
    const result = hreflang({ entries });
    assert.equal(status(result), "Ready to use", entries);
    assert.equal(result.code.match(/hreflang="(en|de)"/g).length, 2, entries);
  }
  for (const typed of [
    "1. Home | https://a.example/\n2. Shoes",
    "[Home](https://a.example/)\n• Shoes",
    '"Home","https://a.example/"\nShoes'
  ])
    assert.deepEqual(
      crumbs(typed),
      [
        ["Home", "https://a.example/"],
        ["Shoes", undefined]
      ],
      typed
    );
  assert.equal(texts(schemaMarkup({ schemaType: "BreadcrumbList", breadcrumbs: "Home > Shoes" })).length, 1);
  const llms = llmsTxt({
    siteName: "# Acme",
    summary: "> We **sell** [shoes](https://a.example/s).\r\nAll kinds.",
    links:
      "| Title | URL | Note |\n|---|---|---|\n| Docs | https://a.example/d | good |\n2) [API](https://a.example/api) - the api"
  });
  assert.equal(
    llms.code,
    "# Acme\n\n> We sell shoes. All kinds.\n\n## Docs\n\n- [Docs](https://a.example/d): good\n- [API](https://a.example/api): the api\n"
  );
});

test("a spreadsheet row with a second column is refused or flagged, not written into the address", () => {
  for (const line of ["https://a.example/p\t200", "| https://a.example/p | Home |", '"https://a.example/p","Home"'])
    for (const result of [
      sitemapXml({ urls: line }),
      robotsTxt({ sitemaps: line }),
      disavow({ entries: line }),
      schemaMarkup({ name: "A", sameAs: line })
    ]) {
      assert.ok(texts(result)[0]?.includes("has extra text"), `${result.filename} ${line}`);
      assert.doesNotMatch(result.code, /a\.example/, `${result.filename} ${line}`);
    }
  assert.deepEqual(texts(disavow({ entries: "https://a.example/p spam link" })).length, 1);
  for (const urls of ["https://a.example/p - Home", "https://a.example/p 200", "https://a.example/p,Home"])
    assert.match(status(sitemapXml({ urls })), /to check$/, urls);
  assert.match(status(robotsTxt({ disallow: "| /cart | basket |" })), /to fix$/);
  assert.match(status(robotsTxt({ customBlocked: "| GPTBot | OpenAI |" })), /to check$/);
});

test("the robots.txt tester says which pasted lines it ignored and reads a quoted or linked path", () => {
  for (const robots of ["- User-agent: *\n- Disallow: /x", "User-agent: *\n1. Disallow: /x"]) {
    const result = robotsTest({ robots, path: "/x" });
    assert.match(texts(result, "warn")[0], /is not a robots\.txt rule, so it was ignored/, robots);
    assert.equal(status(result), "1 thing to check", robots);
  }
  const robots = "User-agent:\u00a0*\r\nDisallow: /x\r\n# c\r\n";
  for (const path of ['"/x"', "“/x”", "[x](https://a.example/x)", "<https://a.example/x>"]) {
    const result = robotsTest({ robots, path });
    assert.equal(result.preview.ok, false, path);
    assert.deepEqual(result.notes, [], path);
  }
});

test("line breaks, markdown and tabs in a single field never reach the tags unmarked", () => {
  const tags = {
    title: "## **Trail** shoes for wet ground, the lot",
    description:
      "Grippy shoes.\r\n\r\nFree [returns](https://a.example/r) for 60 days and free delivery over $50 today.",
    url: "https://a.example/x",
    image: "https://a.example/i.png"
  };
  const result = metaTags(tags);
  assert.match(result.code, /<title>Trail shoes for wet ground, the lot<\/title>/);
  assert.match(result.code, /content="Grippy shoes\. Free returns for 60 days/);
  assert.equal(status(result), "Ready to use");
  assert.match(status(metaTags({ ...tags, title: "Trail shoes for wet ground\tRidgeline shoes" })), /to check$/);
});

test("UTM values drop pasted labels and quotes, and a two-column paste is flagged", () => {
  const base = { url: "https://a.example/x", medium: "“cpc”", campaign: "Campaign: spring sale" };
  assert.equal(
    utmLink({ ...base, source: "utm_source=Google" }).code,
    "https://a.example/x?utm_source=google&utm_medium=cpc&utm_campaign=spring-sale"
  );
  assert.equal(status(utmLink({ ...base, source: "google\tcpc" })), "1 thing to check");
});

test("list numbers and link addresses in pasted text are not counted as words or sentences", () => {
  const rows = wordCount({ text: "1. One two.\r\n2. [Three](https://a.example/very/long) four." }).preview.rows;
  const value = (label) => rows.find((row) => row.label === label).value;
  assert.equal(value("Words"), "4");
  assert.equal(value("Sentences"), "2");
});
