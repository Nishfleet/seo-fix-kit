import assert from "node:assert/strict";
import test from "node:test";
import { renderPublic, visibleText } from "./support/public-site.mjs";

const WORDPRESS_ONLY = { FIX_APPLY_ENCRYPTION_KEY: "BwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwc" };

test("public pages name only the CMSs whose one-click fixes are switched on", async () => {
  for (const path of ["/support", "/vs/sitebulb", "/vs", "/llms.txt"]) {
    const text = (await renderPublic(path, WORDPRESS_ONLY)).html;
    assert.doesNotMatch(text, /WordPress, Shopify (or|and) Webflow/, path);
  }
  assert.match(visibleText((await renderPublic("/support", WORDPRESS_ONLY)).html), /your connected WordPress site/);
});
