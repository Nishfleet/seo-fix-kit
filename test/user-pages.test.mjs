import assert from "node:assert/strict";
import test from "node:test";
import fc from "fast-check";
import {
  NOINDEX_SNIPPET,
  OWN_PRIVATE_PATH_PREFIXES,
  classifyUserPage,
  indexableUserPages,
  isOwnPrivatePath,
  originalOf
} from "../shared/user-pages.js";
import { siteRuleFindings } from "../shared/site-audit-rules.js";
import { buildFixKitFiles } from "../shared/fix-kit-files.js";
import { app } from "../worker/index.js";
import { createTestD1 } from "./support/d1.mjs";

const page = (url, { words = 40, robots = "", canonical = "", status = 200 } = {}) => ({
  url,
  status,
  rendered: { finalUrl: url, wordCount: words, robots, canonical, internalLinks: [] }
});

test("classifies search, share, print, profile and user-created URLs and leaves normal pages alone", () => {
  const cases = {
    "https://shop.example/search?q=shoes": "search",
    "https://shop.example/?s=shoes": "search",
    "https://shop.example/catalogsearch/result/?q=red": "search",
    "https://shop.example/blog/post/print": "print",
    "https://shop.example/recipe/cake?print=1": "print",
    "https://shop.example/guide?format=print": "print",
    "https://shop.example/share/ab12cd": "share",
    "https://shop.example/post?share=twitter": "share",
    "https://shop.example/email-a-friend/42": "share",
    "https://shop.example/users/sam": "profile",
    "https://shop.example/members/sam/": "profile",
    "https://shop.example/blog/post/comment-page-2/": "ugc",
    "https://shop.example/blog/post/?replytocom=91": "ugc",
    "https://shop.example/wishlist/91": "ugc",
    "https://shop.example/": "",
    "https://shop.example/shoes/red": "",
    "https://shop.example/research-search-tips": "",
    "https://shop.example/blog/printing-guide": "",
    "https://shop.example/shareholders": "",
    "https://shop.example/?q=": "",
    "https://shop.example/author/sam": "",
    "not a url": ""
  };
  for (const [url, kind] of Object.entries(cases)) assert.equal(classifyUserPage(url), kind, url);
});

test("print and share copies point at the page they copy; tokens and search get noindex", () => {
  assert.equal(originalOf("https://shop.example/blog/post/print"), "https://shop.example/blog/post");
  assert.equal(
    originalOf("https://shop.example/recipe/cake?print=1&lang=en"),
    "https://shop.example/recipe/cake?lang=en"
  );
  assert.equal(originalOf("https://shop.example/post?share=twitter"), "https://shop.example/post");
  assert.equal(originalOf("https://shop.example/share/ab12cd"), "");
  assert.equal(originalOf("https://shop.example/search?q=x"), "");
  assert.equal(originalOf("https://shop.example/print"), "https://shop.example/");

  assert.equal(originalOf("https://shop.example/post/print?share=1"), "https://shop.example/post");
  assert.equal(classifyUserPage("https://shop.example/?__proto__&constructor=1"), "");
  assert.equal(originalOf("https://shop.example/?__proto__"), "");
});

const segment = fc.stringMatching(/^[a-z0-9-]{1,12}$/);
const normalUrl = fc
  .array(segment, { minLength: 0, maxLength: 4 })
  .map((parts) => `https://x.example/${parts.join("/")}`)
  .filter((url) => classifyUserPage(url) === "");

test("property: adding a print or share marker to a normal URL is caught, and the original is recovered", () => {
  fc.assert(
    fc.property(normalUrl, fc.constantFrom("print", "share"), (url, marker) => {
      const withParam = `${url}?${marker}=1`;
      assert.equal(classifyUserPage(withParam), marker);
      const original = originalOf(withParam);
      assert.equal(classifyUserPage(original), "");
      assert.equal(new URL(original).pathname, new URL(url).pathname);
    })
  );
});

test("property: an original is never itself a user page, and is never the same URL", () => {
  fc.assert(
    fc.property(fc.webUrl({ withQueryParameters: true, withFragments: true }), (url) => {
      const original = originalOf(url);
      if (!original) return;
      assert.notEqual(original, new URL(url).href);
      assert.equal(classifyUserPage(original), "");
    })
  );
});

test("property: a page that is noindexed or canonicalised elsewhere is never flagged", () => {
  fc.assert(
    fc.property(
      fc.constantFrom(
        "https://x.example/search?q=a",
        "https://x.example/a/print",
        "https://x.example/share/t1",
        "https://x.example/users/a"
      ),
      fc.boolean(),
      (url, viaNoindex) => {
        const blocked = viaNoindex ? page(url, { robots: "noindex" }) : page(url, { canonical: "https://x.example/a" });
        assert.equal(siteRuleFindings({ pages: [blocked] }).filter((item) => item.userPages).length, 0);
      }
    )
  );
});

test("an audit flags indexable user pages once, with the exact tag, and the fix files list them", () => {
  const pages = [
    page("https://shop.example/"),
    page("https://shop.example/search?q=shoes"),
    page("https://shop.example/guide/print", { words: 900 }),
    page("https://shop.example/users/sam", { words: 30 }),
    page("https://shop.example/users/jo", { words: 1200 }),
    page("https://shop.example/share/x1", { robots: "noindex" })
  ];
  const findings = siteRuleFindings({ pages }).filter((item) => item.userPages);
  assert.equal(findings.length, 1);
  const [finding] = findings;
  assert.equal(finding.severity, "warning");
  assert.deepEqual(
    finding.userPages.map((row) => [row.kind, row.action]),
    [
      ["search", "noindex"],
      ["print", "canonical"],
      ["profile", "noindex"]
    ]
  );
  assert.equal(finding.userPages[0].snippet, NOINDEX_SNIPPET);
  assert.equal(finding.userPages[1].snippet, '<link rel="canonical" href="https://shop.example/guide">');
  assert.match(finding.evidence, /^3 indexable pages \(1 internal search results, 1 print versions, 1 user profiles\)/);

  const report = {
    url: "https://shop.example/",
    findings: [finding],
    pageSummaries: pages.map((item) => ({ url: item.url, status: 200, title: "T" }))
  };
  const files = buildFixKitFiles(report);
  const csvFile = files.find((file) => file.path === "user-pages.csv");
  assert.ok(csvFile);
  assert.match(csvFile.content, /search\?q=shoes,search,40,noindex/);
  assert.match(files.find((file) => file.path === "README.md").content, /user-pages\.csv/);
  const sitemap = files.find((file) => file.path === "sitemap.xml").content;
  assert.doesNotMatch(sitemap, /search\?q=shoes|users\/sam/);
  assert.match(sitemap, /users\/jo/);
});

test("a thin profile alone is a notice, and full community pages are left alone", () => {
  const rows = indexableUserPages([page("https://x.example/members/a", { words: 10 })]);
  assert.equal(rows.length, 1);
  const [finding] = siteRuleFindings({ pages: [page("https://x.example/members/a", { words: 10 })] }).filter(
    (item) => item.userPages
  );
  assert.equal(finding.severity, "notice");
  assert.deepEqual(indexableUserPages([page("https://x.example/members/a", { words: 800 })]), []);
});

test("our own reports, proposals, portals, forms and email links are never indexable", async () => {
  const env = { WAITLIST_DB: createTestD1(), ASSETS: { fetch: async () => new Response("<!doctype html><p>app</p>") } };
  const paths = [
    "/beta",
    "/beta/reports/abc",
    "/r/abc",
    "/r/abc.pdf",
    "/p/abc",
    "/report/abc",
    "/score/abc",
    "/embed/abc",
    "/intake/abc",
    "/rv/abc",
    "/feedback/abc",
    "/cancel-feedback/abc",
    "/support/csat/abc",
    "/email/unsubscribe/abc",
    "/badge/abc.svg"
  ];
  for (const path of paths) {
    assert.ok(isOwnPrivatePath(path), path);
    const response = await app.fetch(new Request(`https://seofixkit.com${path}`), env, {
      waitUntil() {},
      passThroughOnException() {}
    });
    assert.match(response.headers.get("x-robots-tag") || "", /noindex/, `${path} -> ${response.status}`);
  }
  for (const path of ["/", "/pricing", "/blog/x", "/report", "/rvx", "/betamax"])
    assert.equal(isOwnPrivatePath(path), false, path);
  assert.ok(OWN_PRIVATE_PATH_PREFIXES.length >= 10);
});
