import assert from "node:assert/strict";
import { test } from "node:test";
import { SEO_CHECKLIST } from "../shared/free-tools/checklist.js";
import { hreflang, llmsTxt, metaTags, openGraph, robotsTest, schemaMarkup } from "../shared/free-tools/generators.js";
import { renderOutput } from "../shared/free-tools/render.js";
import { templateHtml } from "../worker/routes/growth-pages.js";

const robots = "User-agent: *\nDisallow: /private";

test("the robots.txt tester gives no verdict for a value that is neither a path nor a web address", () => {
  for (const path of ["http://[bad", "not a url", "ftp://x.com/a", "https://exa mple.com/p", "mailto:a@b.example"]) {
    const result = robotsTest({ robots, path });
    assert.equal(result.preview, null, path);
    const html = renderOutput(result);
    assert.match(html, /Enter a path starting with \/ or a full http or https URL\./, path);
    assert.doesNotMatch(html, /No problems found|Allowed:|Blocked:/, path);
  }
  for (const [path, shown] of [
    ["", "/"],
    ["private/a", "/private/a"],
    ["/my page", "/my page"],
    ["/a:b", "/a:b"],
    ["https://shop.example/private?x=1", "/private?x=1"]
  ])
    assert.ok(robotsTest({ robots, path }).preview.headline.endsWith(shown), path);
});

test("a line that starts with no name is described, not quoted as an empty value", () => {
  const notes = [
    llmsTxt({ siteName: "A", links: "|" }),
    llmsTxt({ siteName: "A", links: "[]()" }),
    hreflang({ entries: "|" }),
    schemaMarkup({ schemaType: "BreadcrumbList", breadcrumbs: "|\nShoes" })
  ].flatMap((result) => result.notes.map((note) => note.text));
  assert.ok(notes.includes("A line has no title or URL. Write: Title | https://example.com/page"));
  assert.ok(notes.includes("A line has no language code. Write: en-GB | https://example.com/page"));
  assert.ok(notes.includes("A line has no name or URL. Write: Name | https://example.com/page"));
  assert.deepEqual(
    notes.filter((text) => text.includes('""')),
    []
  );
});

test("generated tags and files cannot be copied or downloaded until the required fields are filled", () => {
  const off = [
    metaTags({}),
    metaTags({ title: "Shoes" }),
    openGraph({}),
    schemaMarkup({ schemaType: "Organization" }),
    schemaMarkup({ schemaType: "Product", name: "Shoe" }),
    schemaMarkup({ schemaType: "FAQPage", faq: "Why?" }),
    schemaMarkup({ schemaType: "BreadcrumbList" }),
    llmsTxt({})
  ];
  for (const result of off) {
    const html = renderOutput(result);
    assert.match(html, /data-copy disabled>/, result.filename);
    assert.match(html, /data-download="[^"]+" disabled>/, result.filename);
  }
  const on = [
    metaTags({ title: "Shoes", description: "Trail shoes." }),
    openGraph({ title: "Shoes" }),
    schemaMarkup({ schemaType: "Organization", name: "Ridgeline" }),
    schemaMarkup({ schemaType: "FAQPage", faq: "Why?\nBecause." }),
    schemaMarkup({ schemaType: "BreadcrumbList", breadcrumbs: "Home" }),
    llmsTxt({ siteName: "Ridgeline" })
  ];
  for (const result of on) assert.doesNotMatch(renderOutput(result), / disabled>/, result.filename);
});

test("the checklist template says its interactive version is shorter and how many items it has", () => {
  const count = SEO_CHECKLIST.flatMap((group) => group.items).length;
  for (const newLook of [true, false]) {
    const html = templateHtml("https://site.example", "technical-seo-checklist", { newLook });
    const unstyled = html.replace(/<\/?span\b[^>]*>/g, "");
    assert.ok(unstyled.includes(`>Try the shorter ${count}-item checklist</a>`));
    assert.doesNotMatch(html, /interactive (version|checklist)/i);
  }
});
