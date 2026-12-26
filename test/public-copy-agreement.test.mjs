import assert from "node:assert/strict";
import test from "node:test";
import { ISSUE_LIBRARY } from "../shared/issue-library.js";
import { issueHtml } from "../worker/routes/issues.js";
import { updatedByline } from "../worker/routes/pages/policy.js";
import { helpArticleHtml } from "../worker/routes/help.js";

test("issue pages describe what a report shows with a verb that agrees with plural issue names", () => {
  for (const { slug } of ISSUE_LIBRARY) {
    for (const newLook of [false, true]) {
      const html = issueHtml("https://seofixkit.com", slug, { newLook });
      assert.doesNotMatch(html, /\bshows up with the page\b/, slug);
      assert.match(
        html,
        /In an SEO Fix Kit report, each finding for [^<]+ comes with the page and the evidence, like this:/,
        slug
      );
    }
  }
  assert.match(
    issueHtml("https://seofixkit.com", "llms-txt"),
    /each finding for llms\.txt problems comes with the page/
  );
});

test("a legal page's last-updated line reads as day, month name and year, with a machine-readable date", () => {
  assert.equal(
    updatedByline("Last updated: December 4, 2026."),
    'Last updated: <time datetime="2026-12-04">4 December 2026</time>'
  );
  assert.equal(
    updatedByline("Last updated: May 20, 2026"),
    'Last updated: <time datetime="2026-05-20">20 May 2026</time>'
  );
  assert.equal(updatedByline("Last updated: soon."), "Last updated: soon.");
});

test("a help article in the new look gives its updated date as day, month name and year, and the old look keeps its date", () => {
  const newLook = helpArticleHtml("https://seofixkit.com", "first-audit", {}, { newLook: true }) || "";
  assert.match(newLook, /Updated <time datetime="\d{4}-\d{2}-\d{2}">\d{1,2} [A-Z][a-z]+ \d{4}<\/time>/);
  const oldLook = helpArticleHtml("https://seofixkit.com", "first-audit") || "";
  assert.match(oldLook, /Updated \d{4}-\d{2}-\d{2} ·/);
  assert.doesNotMatch(oldLook, /class="legal-toc"/);
});

test("a help article with three or more sections lists them, and its related articles, in an On this page list", () => {
  const html = helpArticleHtml("https://seofixkit.com", "first-audit", {}, { newLook: true }) || "";
  const toc = html.match(/<nav class="legal-toc" aria-label="On this page">[\s\S]*?<\/nav>/)?.[0] || "";
  const entries = [...toc.matchAll(/<a href="#([^"]+)">([^<]+)<\/a>/g)];
  assert.ok(entries.length >= 3);
  assert.equal(entries.at(-1)?.[2], "Related help articles");
  for (const [, id] of entries) assert.match(html, new RegExp(`<h2[^>]* id="${id}"`), id);
});
