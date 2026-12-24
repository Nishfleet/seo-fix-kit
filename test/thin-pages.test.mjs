import assert from "node:assert/strict";
import test from "node:test";
import { COMPARISONS } from "../shared/acquisition-pages.js";
import { currentThinPaths, renderPublicPages } from "../shared/public-page-fingerprints.js";
import { ROOT_PUBLIC_PATHS, publicSitemapPaths } from "../shared/root-sitemap.js";
import {
  THIN_PAGE_MIN_WORDS,
  THIN_PATHS,
  judgedForThinness,
  textBlocks,
  thinPaths,
  uniqueWordCounts
} from "../shared/thin-pages.js";
import { ORIGIN, renderPublic, visibleText } from "./support/public-site.mjs";

const rendered = await renderPublicPages();
const counts = uniqueWordCounts(rendered);

test("the thin-page list is current; run npm run sitemap:refresh after changing page copy", async () => {
  assert.deepEqual(THIN_PATHS, await currentThinPaths(rendered));
  for (const path of THIN_PATHS) {
    assert.ok(judgedForThinness(path), path);
    assert.ok(counts.get(path) < THIN_PAGE_MIN_WORDS, `${path} has ${counts.get(path)} words of its own`);
  }
});

test("only text a page doesn't share with many others counts as its own", () => {
  const shared = "<p>Every page in this section says this same long sentence about the product.</p>";
  const pages = new Map(
    Array.from({ length: 6 }, (_, index) => [
      `/glossary/term-${index}`,
      `<main><h1>Term ${index}</h1>${shared}<p>${index === 0 ? "word ".repeat(250) : `Own line ${index}.`}</p></main>`
    ])
  );
  const words = uniqueWordCounts(pages);
  assert.equal(words.get("/glossary/term-1"), 5, "the heading and own line count, the shared sentence doesn't");
  assert.deepEqual(thinPaths(words), [
    "/glossary/term-1",
    "/glossary/term-2",
    "/glossary/term-3",
    "/glossary/term-4",
    "/glossary/term-5"
  ]);
  assert.deepEqual(textBlocks("<main><p>A &amp; B</p><style>p{}</style></main>"), ["A B"]);
});

test("thin pages stay reachable and linked, but are noindex, follow and out of the sitemap", async () => {
  const sitemap = (await renderPublic("/sitemap.xml")).html;
  const listed = new Set([...sitemap.matchAll(/<loc>https:\/\/seofixkit\.com([^<]*)<\/loc>/g)].map((m) => m[1]));
  const linked = new Set();
  for (const [path, html] of rendered) {
    if (THIN_PATHS.includes(path)) continue;
    for (const [, href] of html.matchAll(/href="https:\/\/seofixkit\.com(\/[^"#?]*)/g)) linked.add(href);
  }
  for (const path of THIN_PATHS) {
    const page = await renderPublic(path);
    assert.equal(page.status, 200, path);
    assert.equal(page.headers.get("x-robots-tag"), "noindex, follow", path);
    assert.ok(!listed.has(path), `${path} is out of the sitemap`);
    assert.ok(linked.has(path), `${path} is linked from an indexable page`);
  }
  for (const path of publicSitemapPaths()) {
    assert.ok(listed.has(path), path);
    if (path === "/") continue;
    assert.equal((await renderPublic(path)).headers.get("x-robots-tag"), null, `${path} is indexable`);
  }
  assert.equal(listed.size, publicSitemapPaths().length + 2);
});

test("each alternatives page is folded into its comparison, which keeps its reasons to switch", async () => {
  const newLookComparisons = new Map();
  for (const item of COMPARISONS) {
    const page = await renderPublic(`/vs/${item.slug}`, {}, { headers: { cookie: "sfk_look=new" } });
    assert.match(page.html, /<html data-look="new"/);
    newLookComparisons.set(item.slug, page.html);
  }
  assert.ok(!ROOT_PUBLIC_PATHS.some((path) => path.startsWith("/alternatives/")));
  for (const item of COMPARISONS) {
    const moved = await renderPublic(`/alternatives/${item.slug}`);
    assert.equal(moved.status, 301, item.slug);
    assert.equal(moved.headers.get("location"), `/vs/${item.slug}#switching`);
    for (const html of [rendered.get(`/vs/${item.slug}`), newLookComparisons.get(item.slug)]) {
      const switching = html.match(/<section class="band" id="switching">[\s\S]*?<\/section>/)?.[0] || "";
      const text = visibleText(switching).replace(/[\u2018\u2019]/g, "'");
      for (const reason of item.whySwitch) assert.ok(text.includes(reason), reason);
      assert.doesNotMatch(html, /\/alternatives\//);
    }
  }
  assert.equal((await renderPublic("/alternatives/nobody")).status, 404);
  assert.doesNotMatch(rendered.get("/vs"), new RegExp(`${ORIGIN}/alternatives/`));
});

test("textBlocks drops script and style blocks whatever their case or end-tag spacing", () => {
  const html =
    "<main><p>Kept words</p><SCRIPT>var secret = 1;</SCRIPT ><script>x()</script\n data-x><STYLE>p{}</style ><p>More</p></main>";
  assert.deepEqual(textBlocks(html), ["Kept words", "More"]);
});
