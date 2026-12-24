import assert from "node:assert/strict";
import test from "node:test";
import { curlyQuotesHtml } from "../shared/html.js";
import { blogParagraphHtml } from "../worker/routes/pages.js";
import { renderPublic, visibleText } from "./support/public-site.mjs";

const LOOKS = [
  ["today's look", {}],
  ["the new look", { headers: { cookie: "sfk_look=new" } }]
];

const headerNav = (html) => html.match(/<nav class="site-nav" id="site-nav"[\s\S]*?<\/nav>/)?.[0] || "";
const currentLinks = (html) =>
  [...headerNav(html).matchAll(/<a\b([^>]*)\saria-current="page"[^>]*>([\s\S]*?)<\/a>/g)].map(([, attrs, inner]) => [
    attrs.match(/href="https:\/\/seofixkit\.com([^"]*)"/)?.[1],
    inner
      .replace(/<span>[\s\S]*?<\/span>/, "")
      .replace(/<[^>]+>/g, "")
      .replace(/[<>]/g, "")
  ]);

for (const [look, init] of LOOKS) {
  test(`in ${look} the header marks the link to the page you are on, and only that link`, async () => {
    const expected = {
      "/pricing": [["/pricing", "Pricing"]],
      "/methodology": [["/methodology", "How it works"]],
      "/tools": [["/tools", "Free tools"]],
      "/demo": [["/demo", "Sample report"]],
      "/proof": [["/proof", "Case study"]],
      "/check": [["/check", "Free page check"]],
      "/small-business-seo-audit": [["/small-business-seo-audit", "Small business sites"]],
      "/privacy": [],
      "/docs/api": [],
      "/tools/meta-tags": []
    };
    for (const [path, links] of Object.entries(expected)) {
      const { status, html } = await renderPublic(path, {}, init);
      assert.equal(status, 200, path);
      assert.deepEqual(currentLinks(html), links, path);
    }
  });

  test(`in ${look} legal and support copy uses curly quotes and apostrophes`, async () => {
    for (const path of ["/privacy", "/terms", "/dpa", "/support"]) {
      const { html } = await renderPublic(path, {}, init);
      const text = visibleText(html.replace(/<code\b[\s\S]*?<\/code>/g, " ")).replace(/'/g, "’");
      const main = html.match(/<main\b[\s\S]*<\/main>/)[0].replace(/<[^>]*>/g, " ");
      assert.doesNotMatch(main, /["']/, path);
      assert.match(text, /[’“”]/, path);
    }
  });
}

test("straight quotes in page copy become curly, while tags, attributes and code keep theirs", () => {
  assert.equal(
    curlyQuotesHtml(`<p class="x">Use the service ("we") as "is". It's the users' data, 'quoted'.</p>`),
    `<p class="x">Use the service (“we”) as “is”. It’s the users’ data, ‘quoted’.</p>`
  );
  assert.equal(
    curlyQuotesHtml(`<p>Send <code>{"a":"b"}</code> and <a href="/x?y='z'">don't</a></p>`),
    `<p>Send <code>{"a":"b"}</code> and <a href="/x?y='z'">don’t</a></p>`
  );
});

test("a blog paragraph sets backticked paths and commands as inline code and escapes everything else", () => {
  assert.equal(
    blogParagraphHtml("Run `curl -I /missing-page` and set `not_found_handling` to <404-page>."),
    "Run <code>curl -I /missing-page</code> and set <code>not_found_handling</code> to &lt;404-page&gt;."
  );
  assert.equal(blogParagraphHtml("No code here & that's fine."), "No code here &amp; that&#39;s fine.");
});

test("blog posts carry a style for inline code", async () => {
  const { html } = await renderPublic("/blog/soft-404-errors");
  assert.match(html, /\.band p code \{[^}]*background:[^}]*border-radius:/);
});
