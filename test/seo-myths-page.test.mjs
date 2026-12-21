import assert from "node:assert/strict";
import test from "node:test";
import { ROOT_PUBLIC_PATHS } from "../shared/root-sitemap.js";
import { CHECK_CATALOGUE } from "../shared/check-catalogue.js";
import { SEO_MYTHS, SEO_MYTHS_PATH } from "../shared/seo-myths.js";
import { structuredDataProblems } from "../shared/site-audit-rules.js";
import { app } from "../worker/index.js";
import { createTestD1 } from "./support/d1.mjs";

const ORIGIN = "https://seofixkit.com";
const ctx = { waitUntil() {}, passThroughOnException() {} };
const get = (path) => app.fetch(new Request(`${ORIGIN}${path}`), { WAITLIST_DB: createTestD1() }, ctx);

test("no myth on the page is something the audit actually raises above its allowed severity", () => {
  for (const myth of SEO_MYTHS) {
    const raised = CHECK_CATALOGUE.filter((check) => myth.guard.pattern.test(check.title));
    for (const check of raised)
      assert.ok(
        myth.guard.severities.includes(check.severity),
        `${myth.id}: the audit raises "${check.title}" as ${check.severity}`
      );
  }
});

test("every check offered instead of a myth is a real check in the catalogue", () => {
  const titles = new Set(CHECK_CATALOGUE.map((check) => check.title));
  for (const myth of SEO_MYTHS) {
    assert.ok(myth.checks.length > 0, `${myth.id} names what we check instead`);
    for (const title of myth.checks) assert.ok(titles.has(title), `${myth.id}: unknown check "${title}"`);
    for (const source of myth.sources)
      assert.match(source.href, /^https:\/\/(developers\.google\.com\/search\/|support\.google\.com\/webmasters\/)/);
  }
});

test("/seo-myths serves 200 with its canonical, an anchor per myth, valid schema and check links", async () => {
  const response = await get(SEO_MYTHS_PATH);
  assert.equal(response.status, 200);
  const html = await response.text();
  assert.match(html, new RegExp(`<link rel="canonical" href="${ORIGIN}${SEO_MYTHS_PATH}"`));
  const ids = SEO_MYTHS.map((myth) => myth.id);
  assert.equal(new Set(ids).size, ids.length);
  for (const id of ids) {
    assert.match(html, new RegExp(`<section class="band myth" id="${id}">`));
    assert.match(html, new RegExp(`href="#${id}"`));
  }
  const blocks = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map((m) => m[1]);
  assert.deepEqual(structuredDataProblems(blocks), []);
  const list = blocks.map((block) => JSON.parse(block)).find((node) => node["@type"] === "ItemList");
  assert.equal(list.itemListElement.length, SEO_MYTHS.length);
  for (const myth of SEO_MYTHS)
    for (const title of myth.checks) {
      const check = CHECK_CATALOGUE.find((item) => item.title === title);
      const href = check.issue ? `${ORIGIN}/issues/${check.issue}` : `${ORIGIN}/checks#${check.area}`;
      assert.ok(html.includes(`href="${href}"`), `${title} links to ${href}`);
    }
});

test("/seo-myths is in the sitemap and llms.txt, and linked from the check catalogue", async () => {
  assert.ok(ROOT_PUBLIC_PATHS.includes(SEO_MYTHS_PATH));
  assert.ok((await (await get("/sitemap.xml")).text()).includes(`<loc>${ORIGIN}${SEO_MYTHS_PATH}</loc>`));
  assert.ok((await (await get("/llms.txt")).text()).includes(`${ORIGIN}${SEO_MYTHS_PATH}`));
  assert.ok((await (await get("/checks")).text()).includes(`href="${ORIGIN}${SEO_MYTHS_PATH}"`));
});
