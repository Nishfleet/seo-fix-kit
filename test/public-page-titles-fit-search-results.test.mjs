import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { SERP_LIMITS, estimateTextWidth } from "../shared/free-tools/generators.js";
import { THIN_PATHS } from "../shared/thin-pages.js";
import { renderPublic, renderSitemapPages } from "./support/public-site.mjs";

const pages = await renderSitemapPages();
for (const path of [...THIN_PATHS, "/account/recovery"])
  if (!pages.has(path)) pages.set(path, await renderPublic(path));
pages.set("/", { html: readFileSync(new URL("../index.html", import.meta.url), "utf8") });

test("every public page title fits the width a search result shows, measured as our search preview tool does", () => {
  const cut = [];
  for (const [path, { html }] of pages) {
    const title = html
      .match(/<title>([^<]+)<\/title>/)?.[1]
      .replace(/&#39;/g, "'")
      .replace(/&quot;/g, '"')
      .replace(/&amp;/g, "&");
    assert.ok(title, path);
    const width = estimateTextWidth(title, SERP_LIMITS.titleFont);
    if (width > SERP_LIMITS.titlePx) cut.push(`${path} is ${width}px: ${title}`);
  }
  assert.deepEqual(cut, []);
});
