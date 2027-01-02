import assert from "node:assert/strict";
import { test } from "node:test";
import { FREE_TOOLS, defaultValues, exampleValues } from "../shared/free-tools/catalog.js";
import { redirects } from "../shared/free-tools/redirects.js";
import { renderOutput } from "../shared/free-tools/render.js";

const BROKEN = {
  "meta-tags": { title: "Shoes", description: "Trail shoes.", url: "nope" },
  "open-graph": { title: "Shoes", locale: "english" },
  schema: { schemaType: "Organization", name: "Ridgeline", url: "nope" },
  "robots-txt": { sitemaps: "nope" },
  "llms-txt": { siteName: "Ridgeline", links: "Docs | https://a.example/docs\nPricing | nope" },
  hreflang: { entries: "en | https://a.example/\nde | https://a.example/de\nenglish | https://a.example/en" },
  redirects: { rules: "/a /b\n/c" },
  "sitemap-generator": { urls: "https://a.example/\nnope" },
  "utm-builder": { url: "https://a.example/x" },
  disavow: { entries: "spam.example\nnot a domain" }
};

const generators = FREE_TOOLS.filter((tool) => tool.generate && !tool.live);
const run = (tool, values) => (tool.slug === "redirects" ? redirects(values) : tool.generate(values));

test("output that comes with things to fix cannot be copied or downloaded", () => {
  for (const [slug, values] of Object.entries(BROKEN)) {
    const tool = generators.find((item) => item.slug === slug);
    const html = renderOutput(run(tool, values));
    assert.match(html, /\d things? to fix/, slug);
    assert.match(html, /data-copy disabled>/, slug);
    assert.doesNotMatch(html, /data-download="[^"]*">/, slug);
  }
});

test("every generator that writes output offers it for copying when nothing needs fixing", () => {
  const writing = [];
  for (const tool of generators) {
    const result = run(tool, exampleValues(tool, defaultValues(tool)));
    if (!result.code) continue;
    writing.push(tool.slug);
    assert.match(renderOutput(result), /data-copy>/, tool.slug);
  }
  assert.deepEqual(writing.sort(), Object.keys(BROKEN).sort());
});
