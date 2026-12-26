import assert from "node:assert/strict";
import test from "node:test";
import { SITE_NAV } from "../shared/site-nav.js";
import { helpIndexHtml } from "../worker/routes/help.js";
import { llmsText } from "../worker/routes/pages/llms.js";
import { webflowSeoAuditHtml, wordpressSeoAuditHtml } from "../worker/routes/platform-pages.js";

const ORIGIN = "https://seofixkit.com";

test("every llms.txt link is named by its page title, not its address", () => {
  const links = [...llmsText(ORIGIN).matchAll(/^- \[([^\]]*)\]\(([^)]+)\)/gm)];
  assert.ok(links.length > 50);
  for (const [, name, url] of links) assert.doesNotMatch(name, /https?:\/\//, url);
});

test("the WordPress and Webflow audit pages link the free check in words", () => {
  for (const page of [wordpressSeoAuditHtml, webflowSeoAuditHtml]) {
    const html = page(ORIGIN);
    assert.match(html, /<a href="https:\/\/seofixkit\.com\/check">free page check<\/a>/);
    assert.doesNotMatch(html, />https:\/\/seofixkit\.com\/check</);
  }
});

test("the header's use-case menu lists the WordPress and Webflow audit pages", () => {
  const menu = SITE_NAV.find((entry) => entry.id === "use-cases").items.map((item) => item.href);
  for (const path of ["/wordpress-seo-audit", "/webflow-seo-audit"]) assert.ok(menu.includes(path), path);
});

test("a help search from the address lists only the section links that have matches", () => {
  const html = helpIndexHtml(ORIGIN, "passkey", {}, { newLook: true });
  const items = [...html.matchAll(/<li( hidden)?><a href="#[^"]+">[^<]*<span class="side-count">(\d+)</g)];
  assert.ok(items.length > 5);
  for (const [, hidden, count] of items) assert.equal(Boolean(hidden), count === "0");
  assert.ok(items.some(([, hidden]) => !hidden));
  assert.match(
    helpIndexHtml(ORIGIN, "zzzqx", {}, { newLook: true }),
    /class="help-sections" aria-label="Help sections" hidden/
  );
});
