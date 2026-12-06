import assert from "node:assert/strict";
import test from "node:test";
import { frameworkFindings, hasSpeculationRules, hashRoutesIn } from "../shared/framework-rules.js";
import { technicalFacts } from "../shared/technical-rules.js";

const page = (url, options = {}) => ({
  url,
  finalUrl: url,
  status: 200,
  indexability: { indexable: options.indexable ?? true },
  static: {
    hygiene: { technical: { hashRoutes: options.hash || [], speculation: options.speculation ?? true } },
    title: options.title || "Pricing – Acme",
    h1s: [options.h1 || "Pricing"],
    wordCount: options.words ?? 600,
    bodyText: options.body || "",
    canonical: options.canonical || url,
    openGraph: { url: options.og || "" }
  }
});
const titles = (pages) => frameworkFindings({ pages }).map((item) => item.title);

test("hash routes are read from same-site links only and flagged from three", () => {
  const facts = technicalFacts(
    '<a href="#/pricing">P</a><a href="/#!/about">A</a><a href="#top">T</a><a href="https://x.com/#/y">X</a><a href="#!faq">F</a>',
    '<a href="#/pricing">P</a><a href="/#!/about">A</a><a href="#top">T</a><a href="https://x.com/#/y">X</a><a href="#!faq">F</a>',
    "https://acme.com/"
  );
  assert.deepEqual(facts.hashRoutes, ["#/pricing", "#!/about", "#!faq"]);
  assert.deepEqual(hashRoutesIn(["#section", "#/a"], "https://acme.com/"), ["#/a"]);
  assert.ok(
    titles([page("https://acme.com/", { hash: facts.hashRoutes })]).includes(
      "Pages use #/ URLs that Google can't index"
    )
  );
  assert.ok(!titles([page("https://acme.com/", { hash: ["#/a", "#/b"] })]).some((title) => title.includes("#/")));
});

test("canonicals on preview, http or other hosts are flagged, www swaps are not", () => {
  const found = frameworkFindings({
    pages: [
      page("https://acme.com/a", { canonical: "https://acme-git-main.vercel.app/a" }),
      page("https://acme.com/b", { og: "http://acme.com/b" }),
      page("https://acme.com/c", { canonical: "https://www.acme.com/c" }),
      page("https://acme.com/d", { canonical: "https://partner.com/d" })
    ]
  });
  const critical = found.find((item) => item.severity === "critical");
  assert.match(critical.evidence, /\/a canonical → https:\/\/acme-git-main\.vercel\.app\/a/);
  assert.match(critical.evidence, /\/b og:url → http:\/\/acme\.com\/b/);
  assert.doesNotMatch(critical.evidence, /\/c/);
  assert.match(found.find((item) => item.title === "Canonical points at a different domain").evidence, /partner\.com/);
});

test("soft 404s are judged by title, heading or an empty listing, not by articles about 404s", () => {
  const found = titles([
    page("https://acme.com/old", { title: "Page not found – Acme" }),
    page("https://acme.com/search?q=x", { words: 40, body: "Sorry, no results found for x" }),
    page("https://acme.com/blog/fix-404", { title: "How to fix 404 errors", body: "404 errors happen when" })
  ]);
  assert.ok(found.includes('Pages say "not found" or "no results" but return 200'));
  const evidence = frameworkFindings({
    pages: [
      page("https://acme.com/old", { title: "404 | Acme" }),
      page("https://acme.com/blog/fix-404", { title: "How to fix 404 errors" })
    ]
  }).find((item) => item.title.startsWith("Pages say")).evidence;
  assert.equal(evidence, "/old.");
});

test("indexable cart, checkout, account and thank-you pages are flagged; noindexed ones are not", () => {
  const found = frameworkFindings({
    pages: [
      page("https://acme.com/cart"),
      page("https://acme.com/en/checkout/"),
      page("https://acme.com/my-account/", { indexable: false }),
      page("https://acme.com/cartography")
    ]
  }).find((item) => item.title.startsWith("Cart, checkout"));
  assert.equal(found.evidence, "/cart, /en/checkout/.");
});

test("speculation rules are recognised and missing ones raise a notice", () => {
  assert.equal(hasSpeculationRules('<script type="speculationrules">{}</script>'), true);
  assert.equal(hasSpeculationRules('<script src="//instant.page/5.2.0"></script>'), true);
  assert.equal(hasSpeculationRules("<p>hi</p>"), false);
  const pages = ["/", "/a", "/b"].map((path) => page(`https://acme.com${path}`, { speculation: false }));
  assert.ok(titles(pages).includes("Pages don't preload on hover"));
  assert.ok(!titles(pages.slice(0, 2)).includes("Pages don't preload on hover"));
});
