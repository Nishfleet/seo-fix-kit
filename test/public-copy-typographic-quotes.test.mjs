import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { parse } from "espree";
import { app } from "../worker/index.js";
import { hreflang } from "../shared/free-tools/generators.js";
import { redirects } from "../shared/free-tools/redirects.js";
import { renderOutput } from "../shared/free-tools/render.js";
import { typographic } from "../shared/typographic.js";
import { createTestD1 } from "./support/d1.mjs";

const COPY_SOURCES = [
  "shared/free-tools/generators.js",
  "shared/free-tools/live.js",
  "shared/free-tools/redirects.js",
  "shared/free-tools/render.js",
  "shared/free-tools/client.js",
  "shared/free-tools/columns.js",
  "shared/free-tools/column-picker.js",
  "shared/free-tools/checklist-client.js",
  "shared/public-check/client.js",
  "shared/public-check/url.js",
  "shared/support-answers.js",
  "shared/api-reference/client.js",
  "public/site.js",
  "public/chat.js",
  "public/new-look-site.js",
  "src/lib/passkeys.js",
  "src/pages/LandingPage.jsx",
  "src/pages/home/NewHomePage.jsx",
  "src/pages/home/home-demos.jsx",
  "worker/routes/live-tools.js",
  "worker/routes/agency-leads.js",
  "worker/routes/free-fix-requests.js",
  "worker/routes/access/sign-in-links.js"
];

const STRAIGHT_APOSTROPHE = /[A-Za-z}]'(s|t|re|ve|ll|d|m)\b/;
const STRAIGHT_QUOTED_VALUE = /(^|[\s(])"(?=[^"=<>]*\u0000)[^"=<>]*"/;
const PROSE = /[a-z]{2} [a-z]/;
const WORD_LIST = /^a about above /;

function copyIn(file) {
  const tree = parse(readFileSync(new URL(`../${file}`, import.meta.url), "utf8"), {
    ecmaVersion: "latest",
    sourceType: "module",
    ecmaFeatures: { jsx: true }
  });
  const found = [];
  const queue = [tree];
  while (queue.length) {
    const node = queue.pop();
    if (node.type === "TemplateLiteral") found.push(node.quasis.map((part) => part.value.cooked).join("\u0000"));
    else if (node.type === "JSXText" || (node.type === "Literal" && typeof node.value === "string"))
      found.push(node.value);
    for (const value of Object.values(node))
      for (const child of [value].flat()) if (typeof child?.type === "string") queue.push(child);
  }
  return found;
}

for (const file of COPY_SOURCES)
  test(`${file} writes apostrophes and quoted values with typographic marks`, () => {
    const straight = copyIn(file).filter(
      (text) =>
        !WORD_LIST.test(text) &&
        (STRAIGHT_APOSTROPHE.test(text) ||
          (file.startsWith("shared/free-tools/") && PROSE.test(text) && STRAIGHT_QUOTED_VALUE.test(text)))
    );
    assert.deepEqual(straight, []);
  });

const page = async (path, cookie = "sfk_look=new") =>
  (
    await app.fetch(
      new Request(`https://seofixkit.com${path}`, { headers: { cookie } }),
      { WAITLIST_DB: createTestD1() },
      { waitUntil() {}, passThroughOnException() {} }
    )
  ).text();

const proseOf = (html) =>
  html
    .replace(/<(head|footer|script|style|code|pre|textarea|svg)\b[\s\S]*?<\/\1>/g, " ")
    .replace(/<[^>]+>/g, "\n")
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&quot;/g, '"')
    .split("\n");

async function sitemapPaths() {
  const map = await page("/sitemap.xml");
  const paths = [...map.matchAll(/<loc>https?:\/\/[^/<]+(\/[^<]+)<\/loc>/g)].map((match) => match[1]);
  assert.ok(paths.length > 100);
  return paths.filter((path) => path !== "/");
}

const HEAD_COPY =
  /<title>([^<]*)<\/title>|<meta\s+(?:name|property)="(description|og:title|og:description|og:site_name|og:image:alt|twitter:title|twitter:description|twitter:image:alt)"\s+content="([^"]*)"/g;

const straightHeadCopy = (path, html) =>
  [...html.slice(0, html.indexOf("</head>")).matchAll(HEAD_COPY)].flatMap(([, title, name = "title", content]) => {
    const text = (title ?? content).replace(/&#39;|&apos;/g, "'").replace(/&quot;/g, '"');
    return /'|"/.test(text.replace(/[\w-]+="[^"]*"/g, "")) ? [`${path} ${name}: ${text}`] : [];
  });

test("every public page writes its title, description and social tags with typographic marks", async () => {
  const paths = [...(await sitemapPaths()), "/account/recovery", "/no-such-page"];
  assert.ok(paths.some((path) => path.startsWith("/docs/")));
  const straight = straightHeadCopy("/", readFileSync(new URL("../index.html", import.meta.url), "utf8"));
  for (const cookie of ["sfk_look=new", ""])
    for (const path of paths) straight.push(...straightHeadCopy(path, await page(path, cookie)));
  assert.deepEqual(straight, []);
});

test("every page in the sitemap shows typographic apostrophes in the new look", async () => {
  const straight = [];
  for (const path of await sitemapPaths())
    for (const text of proseOf(await page(path)))
      if (STRAIGHT_APOSTROPHE.test(text)) straight.push(`${path}: ${text.trim().slice(0, 100)}`);
  assert.deepEqual(straight, []);
});

test("prose on a page curls its quotation marks and leaves code as typed", async () => {
  assert.match(await page("/docs/rank-tracking"), /under “Groups by rule”:/);
  assert.match(await page("/glossary/canonical-tag"), /rel=(&quot;|")canonical(&quot;|")/);
  assert.equal(typographic('Use descriptive text, not "click here".'), "Use descriptive text, not “click here”.");
  for (const code of ['rel="sponsored"', '{"name": "Acme"}', '{ "@type": "Product" }', 'alt=""'])
    assert.equal(typographic(code), code);
});

test("hreflang and redirect messages quote values with typographic marks", () => {
  const codes = renderOutput(hreflang({ entries: "xx | https://example.com/a\nen-ZZ | https://example.com/b" }));
  assert.match(codes, /“xx” isn’t an ISO 639-1 language code/);
  assert.match(codes, /visitors whose language you don’t serve/);
  const moves = renderOutput(redirects({ rules: "http://example.com/a https://example.com/a", platform: "apache" }));
  assert.match(moves, /they can’t change http to https/);
});

const LONG = "a".repeat(400);

test("hreflang and redirect suggestions on screen clip a very long line instead of repeating all of it", () => {
  const results = [
    hreflang({ entries: `en https://example.com/${LONG}` }),
    hreflang({ entries: `https://example.com/${LONG} | en` }),
    hreflang({ entries: `${"en words ".repeat(40)}https://example.com/page` }),
    redirects({ rules: `${LONG} /new-page`, platform: "apache" })
  ];
  for (const result of results) {
    assert.ok(result.notes.length > 0);
    const shown = renderOutput(result).replace(/ title="[^"]*"/g, "");
    assert.doesNotMatch(shown.slice(shown.indexOf("tool-notes")), /a{100}|(en words ){12}/);
  }
});
