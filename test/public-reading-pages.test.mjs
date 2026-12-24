import assert from "node:assert/strict";
import test from "node:test";
import { app } from "../worker/index.js";
import { blogPostHtml, pricingHtml, readingMinutes } from "../worker/routes/pages.js";
import { glossaryTermHtml } from "../worker/routes/growth-pages.js";
import { helpIndexHtml, helpSearchIndex } from "../worker/routes/help.js";
import { demoReportMain } from "../worker/routes/demo-report.js";
import { publicPlans } from "../worker/lib/plan-pricing.js";
import { HELP_ARTICLES } from "../shared/help-articles.js";
import { BLOG_POSTS } from "../shared/blog-posts.js";

const ORIGIN = "https://seofixkit.com";
const ctx = { waitUntil() {}, passThroughOnException() {} };

test("a visit to /contact is sent to the support page for good, keeping its query", async () => {
  const response = await app.fetch(new Request(`${ORIGIN}/contact?from=footer`), {}, ctx);
  assert.equal(response.status, 301);
  assert.equal(response.headers.get("location"), "/support?from=footer");
});

test("glossary pages head their sections in plain words instead of repeating the term", () => {
  const html = glossaryTermHtml(ORIGIN, "canonical-tag");
  const headings = [...html.matchAll(/<h2>([^<]*)<\/h2>/g)].map(([, text]) => text);
  assert.ok(headings.includes("Why it matters"), headings.join(" | "));
  assert.ok(headings.includes("How to get it right"), headings.join(" | "));
  assert.doesNotMatch(html, /<h2>Why canonical tag matters<\/h2>|<h2>How to get canonical tag right<\/h2>/);
});

test("pricing in the new look shows the case study once, with no section that holds a single link", () => {
  const plain = pricingHtml(ORIGIN, publicPlans(), []);
  assert.match(plain, /<h2 id="next-step-title">Before you decide<\/h2>/);

  const html = pricingHtml(ORIGIN, publicPlans(), [], { newLook: true });
  const main = html.slice(html.indexOf("<main"), html.indexOf("</main>"));
  assert.doesNotMatch(main, /Before you decide/);
  assert.equal((main.match(/href="https:\/\/seofixkit\.com\/proof"/g) || []).length, 1);
  assert.match(main, /<h2 id="case-title">Case study: 85 to 100 in two fixes<\/h2>/);

  const quoted = pricingHtml(ORIGIN, publicPlans(), [{ quote: "It worked.", name: "A", from: 60, to: 90 }], {
    newLook: true
  });
  const quotes = quoted.slice(quoted.indexOf('aria-labelledby="quotes-title"'));
  assert.doesNotMatch(quoted, /Before you decide/);
  assert.match(
    quotes.slice(0, quotes.indexOf("</section>")),
    /<a href="https:\/\/seofixkit\.com\/proof">See a real fix: 85 to 100 in two fixes<\/a>/
  );
});

test("a blog post's reading time comes from its word count, never below a minute", () => {
  const post = (words) => ({
    title: "T",
    description: "D",
    sections: [{ heading: "H", paragraphs: [Array.from({ length: words }, () => "word").join(" ")] }]
  });
  assert.equal(readingMinutes(post(10)), 1);
  assert.equal(readingMinutes(post(457)), 2);
  assert.equal(readingMinutes(post(1147)), 5);

  const first = BLOG_POSTS[0];
  const html = blogPostHtml(ORIGIN, first.slug, { newLook: true });
  assert.match(
    html,
    new RegExp(`by the <span class="nowrap">SEO Fix Kit</span> team · ${readingMinutes(first)} min read</p>`)
  );
  assert.match(blogPostHtml(ORIGIN, first.slug), /<\/time> by the SEO Fix Kit team<\/p>/);
});

test("the help center in the new look folds each group's cards, opens them for a search, and still links every article", () => {
  const html = helpIndexHtml(ORIGIN, "", {}, { newLook: true });
  const groups = [...html.matchAll(/<details class="help-group"( open)?><summary>(\d+) articles?<\/summary>/g)];
  assert.ok(groups.length > 5);
  assert.ok(groups.every(([, open]) => !open));
  for (const article of HELP_ARTICLES.filter((item) => !["referrals", "report-domains"].includes(item.slug)))
    assert.ok(html.includes(`href="${ORIGIN}/docs/${article.slug}"`), article.slug);

  const searched = helpIndexHtml(ORIGIN, "refund", {}, { newLook: true });
  assert.match(searched, /<details class="help-group" open><summary>/);
  assert.doesNotMatch(helpIndexHtml(ORIGIN), /help-group/);
});

const helpCards = (html) => [...html.matchAll(/data-help-card data-slug="([^"]+)"/g)].map((match) => match[1]);

test("help center search finds words in an article's text, not only its title and summary", () => {
  const found = helpCards(helpIndexHtml(ORIGIN, "sitemap"));
  for (const slug of ["fix-files", "site-migration", "index-now"]) assert.ok(found.includes(slug), slug);
  assert.deepEqual(helpCards(helpIndexHtml(ORIGIN, "zzqxsitemap")), []);
});

test("help center search ranks articles whose title matches above ones that only mention the words", () => {
  const html = helpIndexHtml(ORIGIN, "api key", {}, { newLook: true });
  assert.equal(helpCards(html)[0], "api-keys");
  const firstGroup = html.indexOf('<section class="band help-category"');
  assert.ok(html.indexOf('data-slug="api-keys"') > firstGroup);
  assert.ok(html.indexOf('data-slug="api-keys"') < html.indexOf('<section class="band help-category"', firstGroup + 1));
});

test("help center search labels each group with its number of matches, not the group's size", () => {
  const html = helpIndexHtml(ORIGIN, "sitemap", {}, { newLook: true });
  const groups = [
    ...html.matchAll(/<details class="help-group" open><summary>([^<]+)<\/summary>([\s\S]*?)<\/details>/g)
  ];
  assert.ok(groups.length > 0);
  for (const [, label, cards] of groups) {
    const count = (cards.match(/data-help-card/g) || []).length;
    assert.equal(label, `${count} ${count === 1 ? "match" : "matches"}`);
  }
});

test("the help index for the help center's own search carries each article's body words only when asked", async () => {
  const plain = helpSearchIndex();
  assert.ok(plain.every((entry) => !("text" in entry)));
  const withBody = helpSearchIndex({}, { withBody: true });
  const migration = withBody.find((entry) => entry.path === "/docs/site-migration");
  assert.match(migration.text, /(^| )sitemaps?( |$)/);
  const served = await (
    await app.fetch(new Request(`${ORIGIN}/help-index.json?body=1`), {}, { waitUntil() {} })
  ).json();
  assert.ok(served.find((entry) => entry.path === "/docs/index-now").text.includes("sitemap"));
});

test("the sample report's lead in the new look keeps one sentence above the buttons and folds the rest after them", () => {
  const html = demoReportMain(ORIGIN, undefined, { newLook: true });
  const lead = html.match(/<p class="lead">([\s\S]*?)<\/p>/)[1];
  assert.match(lead, /^This is what a full SEO Fix Kit site report looks like, here for [^.]+\.$/);
  const fold = html.indexOf('<details class="fold demo-lead-more"><summary>About this sample</summary>');
  assert.ok(fold > html.indexOf('<div class="demo-cta">'));
  assert.match(html.slice(fold), /^[\s\S]*?Every number, problem and fix below is real output from our audit engine/);

  const plain = demoReportMain(ORIGIN);
  assert.match(plain, /<p class="lead">This is what [\s\S]*?Every number, problem and fix below is real output/);
  assert.doesNotMatch(plain, /demo-lead-more/);
});
