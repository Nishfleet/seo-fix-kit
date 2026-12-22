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

test("Shopify and Webflow fix claims in other words follow the same switch", async () => {
  const pages = {
    "/docs/index-now": /It works with WordPress and the edge worker\./,
    "/docs/cms-fixes": /It works on WordPress, HubSpot \(as a URL redirect\)/,
    "/privacy": /GitHub, GitLab, WordPress, Wix, BigCommerce/,
    "/integrations/wordpress": /Coming soon/
  };
  for (const [path, expected] of Object.entries(pages)) {
    const text = visibleText((await renderPublic(path, WORDPRESS_ONLY)).html);
    assert.match(text, expected, path);
    assert.doesNotMatch(text, /On Shopify, if the panel asks|Shopify \(as a URL redirect\)|GitLab, Shopify/, path);
  }
  const cms = visibleText((await renderPublic("/docs/cms-fixes", WORDPRESS_ONLY)).html);
  assert.match(cms, /Fixes in Shopify aren.t switched on yet/);
  assert.match(cms, /Fixes in Webflow aren.t switched on yet/);
});
