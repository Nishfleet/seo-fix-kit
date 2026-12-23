import assert from "node:assert/strict";
import test from "node:test";
import { fieldsFromSnippet, opsFromRepairItems } from "../shared/fix-apply/ops.js";
import {
  buildSchemaSnippet,
  canonicalSnippet,
  descriptionSnippet,
  headingSnippet,
  isBrandHeading,
  langSnippet,
  pathHeading,
  shortenTitle,
  siteName,
  suggestDescription,
  suggestHeading,
  titleSnippet
} from "../shared/snippet-builders.js";
import { siteHeadingContext } from "../shared/audit-engine.js";

const LEAD =
  "Northglen Tool Library lends drills, sanders and stud finders to anyone who lives in Northglen, six days a week.";

test("a page with no text gets a bracketed placeholder, never its title or made-up copy, and it is not auto-applied", () => {
  const facts = { title: "Lovable App", h1s: [], leadText: "", bodySample: "" };
  assert.equal(suggestDescription(facts), "");
  const snippet = descriptionSnippet(facts);
  assert.match(snippet, /content="\[Describe this page/);
  assert.deepEqual(fieldsFromSnippet(snippet), {});
  assert.deepEqual(opsFromRepairItems([{ pageUrl: "https://a.example/", snippet: titleSnippet(facts) }]), []);
});

test("a description suggestion is long enough to clear the length check, and differs from the current one", () => {
  assert.equal(suggestDescription({ leadText: LEAD }), LEAD);
  const short = { leadText: "Borrow tools.", bodySample: `Borrow tools. ${LEAD} More words follow here.` };
  assert.ok(suggestDescription(short).length >= 70);
  assert.equal(suggestDescription({ leadText: LEAD, description: LEAD }), "");
  assert.equal(fieldsFromSnippet(descriptionSnippet({ leadText: LEAD })).description, LEAD);
});

test("a long title is cut at a separator or a word, with no trailing dots", () => {
  assert.equal(
    shortenTitle("Northglen Tool Library | Borrow drills, sanders, stud finders, saws and ladders for free"),
    "Northglen Tool Library"
  );
  const cut = shortenTitle("Borrow drills sanders stud finders saws ladders and wheelbarrows for free six days a week");
  assert.ok(cut.length <= 60);
  assert.doesNotMatch(cut, /\.\.\.|…$/);
  assert.match(cut, /\w$/);
});

test("title and heading suggestions come from the page, not from the host name", () => {
  assert.equal(
    titleSnippet({ h1s: ["Borrow tools from the library"] }),
    "<title>Borrow tools from the library</title>"
  );
  assert.equal(
    titleSnippet({ h1s: ["Borrow tools from the library"], openGraph: { siteName: "Northglen" } }),
    "<title>Borrow tools from the library | Northglen</title>"
  );
  assert.match(titleSnippet({ h1s: [] }), /<title>\[Name what this page offers/);
  assert.equal(headingSnippet({ title: "Opening hours | Northglen Tool Library" }), "<h1>Opening hours</h1>");
});

test("the html lang snippet names the language the page is written in", () => {
  const german =
    "Die Bibliothek ist für alle da und wir haben jeden Tag geöffnet, und die Werkzeuge sind kostenlos für die Mitglieder in der Stadt und auf dem Land.";
  assert.equal(langSnippet({ bodySample: german.repeat(6) }), '<html lang="de">');
  assert.equal(langSnippet({ bodySample: LEAD.repeat(8) }), '<html lang="en">');
  assert.match(langSnippet({}), /\[language code/);
});

test("the canonical snippet drops tracking parameters and the fragment, and escapes the URL", () => {
  assert.equal(
    canonicalSnippet("https://shop.example/p?id=7&utm_source=x&gclid=1&fbclid=2#top"),
    '<link rel="canonical" href="https://shop.example/p?id=7" />'
  );
  assert.equal(
    canonicalSnippet('https://shop.example/a"b?q=1&r=2'),
    '<link rel="canonical" href="https://shop.example/a%22b?q=1&amp;r=2" />'
  );
});

test("structured data: WebSite with the site's name on the home page, WebPage elsewhere", () => {
  const home = JSON.parse(
    buildSchemaSnippet("https://northglen.example/", {
      title: "Northglen Tool Library | Borrow tools without buying them",
      leadText: LEAD
    }).match(/<script\b[^>]*>([\s\S]*?)<\/script\b[^>]*>/i)[1]
  );
  assert.equal(home["@type"], "WebSite");
  assert.equal(home.name, "Northglen Tool Library");
  assert.equal(home.url, "https://northglen.example/");
  const inner = JSON.parse(
    buildSchemaSnippet("https://northglen.example/hours?utm_source=x", { title: "Opening hours" }).match(
      /<script\b[^>]*>([\s\S]*?)<\/script\b[^>]*>/i
    )[1]
  );
  assert.equal(inner["@type"], "WebPage");
  assert.equal(inner.url, "https://northglen.example/hours");
  assert.deepEqual(inner.isPartOf, { "@type": "WebSite", url: "https://northglen.example/" });
  assert.equal(inner.description, undefined, "no description is invented when the page has none");
  assert.equal(siteName("https://example.com/", { openGraph: { siteName: "Acme" }, title: "Home | Other" }), "Acme");
});

test("the H1 suggestion names the page's topic, never the brand, wherever the brand sits in the title", () => {
  const site = "https://acme-widgets.example";
  const at = (path) => ({ url: `${site}${path}` });
  assert.equal(headingSnippet({ title: "Pricing | Acme Widgets" }, at("/pricing")), "<h1>Pricing</h1>");
  assert.equal(headingSnippet({ title: "Acme Widgets – Pricing" }, at("/pricing")), "<h1>Pricing</h1>");
  assert.equal(headingSnippet({ title: "Acme Widgets - Pricing" }, at("/pricing")), "<h1>Pricing</h1>");
  assert.equal(
    headingSnippet({ title: "Acme Widgets" }, at("/")),
    "<h1>[Name the topic of this page]</h1>",
    "a home page titled only with the brand gets the placeholder, not the brand"
  );
  assert.equal(
    headingSnippet({ title: "Acme Widgets | Durable widgets for small workshops" }, at("/")),
    "<h1>Durable widgets for small workshops</h1>"
  );
  assert.equal(headingSnippet({ title: "Acme Widgets" }, at("/pricing")), "<h1>Pricing</h1>", "the path stands in");
  assert.equal(
    headingSnippet({ title: "Northglen – Opening hours", openGraph: { siteName: "Northglen" } }),
    "<h1>Opening hours</h1>",
    "og:site_name names the brand when the host does not"
  );
  assert.equal(
    headingSnippet(
      { title: "Northglen – Opening hours" },
      { url: "https://tools.example/hours", homeTitle: "Northglen – Home" }
    ),
    "<h1>Opening hours</h1>",
    "a segment shared with the home page title is the brand"
  );
  assert.equal(suggestHeading({ title: "Acme Widgets" }, { url: `${site}/p/8f3a9c2e1b7d` }), "", "an id is no heading");
});

test("pages that share one title get their own H1 from the path, not the same H1 on every page", () => {
  const site = "https://acme-widgets.example";
  const shared = "Acme Widgets | Durable widgets for small workshops";
  const pages = ["/", "/pricing", "/team-and-workshop"].map((path) => ({
    url: `${site}${path}`,
    rendered: { title: shared }
  }));
  const context = siteHeadingContext(pages, `${site}/`);
  const headings = pages.map((page) => suggestHeading(page.rendered, context(page.url, shared)));
  assert.deepEqual(headings, ["Durable widgets for small workshops", "Pricing", "Team and workshop"]);
  assert.equal(new Set(headings).size, headings.length);
  assert.equal(pathHeading(`${site}/blog/how-to-fix-h1.html`), "How to fix h1");
  assert.equal(pathHeading(`${site}/`), "");
  assert.equal(isBrandHeading("Acme Widgets", {}, { url: `${site}/pricing` }), true);
  assert.equal(isBrandHeading("Pricing", {}, { url: `${site}/pricing` }), false);
});

test("path headings skip locale segments and keep acronyms in capitals", () => {
  const site = "https://acme.example";
  assert.equal(pathHeading(`${site}/en-gb/`), "", "a locale alone is no heading");
  assert.equal(pathHeading(`${site}/en-gb/pricing`), "Pricing");
  assert.equal(pathHeading(`${site}/pricing/pt_BR`), "Pricing");
  assert.equal(pathHeading(`${site}/de/`), "");
  assert.equal(pathHeading(`${site}/services/seo-audit`), "SEO audit");
  assert.equal(pathHeading(`${site}/ai-api-faq`), "AI API FAQ");
  assert.equal(pathHeading(`${site}/faqs`), "FAQs");
  assert.equal(pathHeading(`${site}/uk-shipping`), "UK shipping");
  assert.equal(pathHeading(`${site}/us-shipping`), "US shipping");
  assert.equal(pathHeading(`${site}/shipping-to-the-us`), "Shipping to the US");
  assert.equal(pathHeading(`${site}/about-us`), "About us", "the pronoun stays lower case");
  assert.equal(pathHeading(`${site}/seasonal`), "Seasonal", "only whole words change");
  const shared = { url: `${site}/en-gb/`, sharedTitle: true };
  assert.equal(headingSnippet({ title: "Acme" }, shared), "<h1>[Name the topic of this page]</h1>");
});

test("only the brand is stripped from a title, so a topic that mentions the brand stays whole", () => {
  const at = (path) => ({ url: `https://acme.example${path}` });
  assert.equal(suggestHeading({ title: "About the Acme workshop" }, at("/about")), "About the Acme workshop");
  assert.equal(suggestHeading({ title: "About the Acme workshop | Acme" }, at("/about")), "About the Acme workshop");
  assert.equal(
    suggestHeading({ title: "Acme Inc | Pricing" }, at("/pricing")),
    "Pricing",
    "a part led by the brand is the brand"
  );
  assert.equal(suggestHeading({ title: "Acme" }, at("/")), "");
  assert.equal(isBrandHeading("About the Acme workshop", {}, at("/about")), false);
  assert.equal(isBrandHeading("Acme", {}, at("/about")), true);
});
