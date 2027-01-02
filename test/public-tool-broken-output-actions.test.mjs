import assert from "node:assert/strict";
import { test } from "node:test";
import { hreflang, llmsTxt, metaTags, openGraph, robotsTxt, schemaMarkup } from "../shared/free-tools/generators.js";
import { disavow, sitemapXml, utmLink } from "../shared/free-tools/generators.js";
import { structuredDataCheck } from "../shared/free-tools/live.js";
import { redirects } from "../shared/free-tools/redirects.js";
import { renderOutput } from "../shared/free-tools/render.js";

const offered = (result, label) => {
  const html = renderOutput(result);
  assert.match(html, /\d things? to fix/, label);
  assert.match(html, /data-copy>/, label);
  assert.doesNotMatch(html, / disabled>/, label);
};

const held = (result, label) => {
  const html = renderOutput(result);
  assert.match(html, /\d things? to fix/, label);
  assert.match(html, /data-copy disabled>/, label);
  assert.doesNotMatch(html, /data-download="[^"]*">/, label);
};

const product = { schemaType: "Product", name: "Shoe", price: "49", currency: "USD" };
const event = { schemaType: "Event", name: "Run", startDate: "2027-03-01", venue: "Hall", city: "Leeds" };

test("a correct file that leaves out bad lines or values can still be copied and downloaded", () => {
  offered(metaTags({ title: "Shoes", description: "Trail shoes.", url: "nope" }), "meta-tags");
  offered(openGraph({ title: "Shoes", locale: "english" }), "open-graph");
  offered(schemaMarkup({ schemaType: "Organization", name: "Ridgeline", url: "nope" }), "schema");
  offered(schemaMarkup({ schemaType: "FAQPage", faq: "Do you ship?\nYes.\nCan I return?" }), "faq");
  offered(
    schemaMarkup({ schemaType: "BreadcrumbList", breadcrumbs: "Home | https://a.example/\nShoes | nope" }),
    "last"
  );
  offered(robotsTxt({ sitemaps: "nope" }), "robots-txt");
  offered(llmsTxt({ siteName: "A", links: "Docs | https://a.example/docs\nPricing | nope" }), "llms-txt");
  offered(
    hreflang({ entries: "en | https://a.example/\nde | https://a.example/de\nenglish | https://a.example/en" }),
    "hreflang"
  );
  offered(redirects({ rules: "/a /b\n/c" }), "redirects");
  offered(sitemapXml({ urls: "https://a.example/\nnope" }), "sitemap");
  offered(disavow({ entries: "spam.example\nnot a domain" }), "disavow");
});

test("output that is itself broken cannot be copied or downloaded", () => {
  held(utmLink({ url: "https://a.example/x" }), "untagged link");
  held(utmLink({ url: "https://a.example/x", source: "news", medium: "email" }), "no campaign");
  held(sitemapXml({ urls: "https://a.example/\nhttps://b.example/" }), "two hosts");
  held(sitemapXml({ urls: "https://a.example/\nhttp://a.example/b" }), "mixed schemes");
  held(schemaMarkup({ schemaType: "BreadcrumbList", breadcrumbs: "Home | nope\nShoes" }), "crumb without URL");
  held(schemaMarkup({ ...product, price: "free" }), "product without price");
  held(schemaMarkup({ ...product, currency: "dollars" }), "offer without currency");
  held(schemaMarkup({ ...event, startDate: "soon" }), "event without start");
  held(schemaMarkup({ schemaType: "WebSite", name: "A", url: "nope" }), "website without URL");
});

test("the structured data validator lets the visitor copy their own markup back", () => {
  const result = structuredDataCheck({}, undefined, {
    finalUrl: "https://a.example/",
    status: 200,
    page: { jsonLd: [{ text: "{", types: [] }], jsonLdProblems: ["Block 1 is not valid JSON."] }
  });
  offered(result, "validator");
});
