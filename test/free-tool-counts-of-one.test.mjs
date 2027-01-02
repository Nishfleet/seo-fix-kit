import { test } from "node:test";
import assert from "node:assert/strict";
import {
  hreflang,
  keywordDensity,
  llmsTxt,
  metaTags,
  serpPreview,
  sitemapXml
} from "../shared/free-tools/generators.js";
import { redirects } from "../shared/free-tools/redirects.js";
import { aiCrawlerCheck, redirectCheck } from "../shared/free-tools/live.js";
import { renderOutput } from "../shared/free-tools/render.js";

const A = "https://example.com";
const texts = (result) => result.notes.map((note) => note.text).join("\n");

test("a one-character title and description are counted as 1 character", () => {
  const meta = texts(metaTags({ title: "a", description: "b" }));
  assert.match(meta, /The title is 1 character\. Under/);
  assert.match(meta, /The description is 1 character\. Under/);
  const measured = serpPreview({ title: "a", description: "b" }).preview.measurements.map((m) => m.value);
  assert.equal(measured.filter((value) => value.startsWith("1 character · ")).length, 2);
});

test("keyword density of a one-word text counts 1 time and 1 word", () => {
  const result = keywordDensity({ text: "plumbing", keyword: "plumbing" });
  assert.equal(result.preview.summary, "“plumbing” appears 1 time (100.0% of 1 word).");
  assert.match(texts(result), /The text has 1 word\./);
});

test("one skipped sitemap row and one unused column are not described in the plural", () => {
  const result = sitemapXml({ urls: `Address,Status Code,Title\n${A}/ok,200,Ok\n${A}/gone,404,Gone` });
  assert.match(texts(result), /1 row left out for a Status Code other than 200 or being Non-Indexable, such as/);
  assert.match(
    texts(sitemapXml({ urls: `Address,Title\n${A}/ok,Ok\n${A}/two,Two` })),
    /^Left out of your paste: Title\./
  );
});

test("one line left out of a file is counted as 1 line", () => {
  assert.match(texts(llmsTxt({ name: "Site", links: `Good | ${A}/a\nBad | nope` })), /Left out 1 line with errors/);
  assert.match(texts(redirects({ rules: "/a /b\n/c" })), /Left out 1 line with errors/);
  assert.match(texts(sitemapXml({ urls: `${A}/a\nnope` })), /1 line skipped\./);
  assert.match(texts(sitemapXml({ urls: `${A}/a\n${A}/a` })), /Removed 1 duplicate URL\./);
  assert.match(
    texts(sitemapXml({ urls: `${A}/a b` })),
    /1 URL has spaces or other unsafe characters, so it is percent-encoded/
  );
  assert.match(texts(hreflang({ entries: `en | ${A}/\nzz-zz | ${A}/z` })), /1 language version left out/);
});

test("the result status counts 1 thing and 1 tip", () => {
  const status = (notes, extra = {}) => renderOutput({ notes, checked: true, ...extra }, { countTips: true });
  assert.match(status([{ level: "error", text: "x" }]), /1 thing to fix</);
  assert.match(status([{ level: "warn", text: "x" }]), /1 thing to check</);
  assert.match(status([{ level: "info", text: "x" }], { countsTips: true }), /1 tip</);
});

test("the AI crawler check speaks of one blocked crawler in the singular", () => {
  const result = aiCrawlerCheck({}, undefined, {
    finalUrl: `${A}/`,
    status: 200,
    page: { rawWords: 1 },
    robotsTxt: "User-agent: OAI-SearchBot\nDisallow: /"
  });
  assert.match(texts(result), /robots\.txt blocks OAI-SearchBot, so it cannot find or cite this page\./);
  assert.match(texts(result), /The raw HTML has only 1 word\./);
  assert.equal(result.preview.headline, "1 search or answer crawler blocked");
});

test("one redirect is counted as 1 redirect", () => {
  const result = redirectCheck({}, undefined, {
    finalUrl: `${A}/b`,
    status: 200,
    chain: [{ status: 301, from: `${A}/a`, to: `${A}/b` }]
  });
  assert.equal(result.preview.headline, "1 redirect, then 200");
});
