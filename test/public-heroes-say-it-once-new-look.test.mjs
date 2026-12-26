import assert from "node:assert/strict";
import test from "node:test";
import { app } from "../worker/index.js";
import { COMPARISONS } from "../shared/acquisition-pages.js";
import { FREE_TOOLS } from "../shared/free-tools/catalog.js";
import { webmcpFormAttributes } from "../shared/free-tools/render.js";
import { SEO_MYTHS } from "../shared/seo-myths.js";
import { TEMPLATES } from "../shared/templates.js";
import { createTestD1 } from "./support/d1.mjs";

const ORIGIN = "https://seofixkit.com";
const ctx = { waitUntil() {}, passThroughOnException() {} };
const get = (path, cookie = "") =>
  app.fetch(
    new Request(`${ORIGIN}${path}`, { headers: cookie ? { cookie } : {} }),
    {
      WAITLIST_DB: createTestD1(),
      ASSETS: { fetch: async () => new Response("Not found", { status: 404 }) }
    },
    ctx
  );
const preview = async (path) => (await get(path, "sfk_look=new")).text();
const heroOf = (html) => {
  const start = html.indexOf('<section class="hero');
  return html.slice(start, html.indexOf("</section>", html.indexOf("<h1", start)));
};
const plain = (text) => text.replace(/&#39;|’/g, "'").replace(/&quot;|[“”]/g, '"');
const count = (haystack, needle) => haystack.split(needle).length - 1;

test("a comparison page gives its which-to-pick advice once, in the picture, and keeps the sources and other comparisons", async () => {
  for (const comparison of COMPARISONS) {
    const page = await preview(`/vs/${comparison.slug}`);
    const main = plain(page.slice(page.indexOf("<main"), page.indexOf("</main>")));
    for (const sentence of comparison.bestFor.match(/[^.!?]+[.!?]+/g).map((part) => part.trim()))
      assert.equal(count(main, `${plain(sentence)}</p>`), 1, `${comparison.slug}: ${sentence}`);
    assert.match(main, /<h2>Check the facts<\/h2>/, comparison.slug);
    assert.match(main, /Other comparisons:<\/span> /, comparison.slug);
  }
});

test("tool forms give agents a whole example value, never a bare https://", () => {
  for (const tool of FREE_TOOLS) {
    const description = /tooldescription="([^"]*)"/.exec(webmcpFormAttributes(tool))[1];
    assert.doesNotMatch(description, /https?:\/\/\./, tool.slug);
    if (tool.live)
      assert.match(description, /Example: fill in Page URL with https:\/\/example\.com\/page\.$/, tool.slug);
  }
});

test("hubs whose search is the main action put the search box in the hero, straight after the lead", async () => {
  for (const [path, label] of [
    ["/tools", "Find a tool"],
    ["/integrations", "Find a tool you use"],
    ["/checks", "Find a check"],
    ["/glossary", "Find a term"]
  ]) {
    const page = await preview(path);
    const hero = heroOf(page);
    assert.ok(hero.includes(`aria-label="${label}"`), path);
    assert.equal(count(page, `aria-label="${label}"`), 1, path);
    assert.ok(hero.indexOf('class="lead"') < hero.indexOf(`aria-label="${label}"`), path);
    const art = hero.indexOf("data-hero-art");
    if (art > -1) assert.ok(hero.indexOf(`aria-label="${label}"`) < art, `${path}: the box comes before the picture`);
  }
});

test("pricing keeps a one-sentence lead under the headline and the rest of it in the hero after that", async () => {
  const hero = heroOf(await preview("/pricing"));
  const lead = /<p class="lead">([^<]*)<\/p>/.exec(hero)[1];
  const more = /<p class="lead-more">([^<]*)<\/p>/.exec(hero)[1];
  assert.equal((lead.match(/\.(\s|$)/g) || []).length, 1, lead);
  assert.ok(lead.length < 60, lead);
  assert.ok(more.length > lead.length, more);
  assert.ok(hero.indexOf("lead-more") < hero.indexOf("data-hero-art"));
});

test("the myths page and template pages open with their first block beside the headline, moved there and not repeated", async () => {
  const myths = await preview("/seo-myths");
  const mythsHero = heroOf(myths);
  assert.match(mythsHero, new RegExp(`The ${SEO_MYTHS.length} myths on this page`));
  for (const myth of SEO_MYTHS) assert.equal(count(myths, `href="#${myth.id}"`), 1, myth.id);
  assert.equal(count(myths, 'class="myth-index"'), 1);
  for (const template of TEMPLATES.slice(0, 3)) {
    const page = await preview(`/templates/${template.slug}`);
    const hero = heroOf(page);
    assert.match(hero, /<h2 class="hero-panel-head" id="use-when-title">Use it when<\/h2>/, template.slug);
    assert.match(hero, /Download the template/, template.slug);
    assert.equal(count(page, ">Use it when</h2>"), 1, template.slug);
    assert.equal(count(page, "Download the template</a>"), 1, template.slug);
  }
});

test("without JavaScript a live tool's result panel says the result needs it instead of telling you to press Check", async () => {
  for (const tool of FREE_TOOLS.filter((item) => item.live)) {
    const page = await preview(`/tools/${tool.slug}`);
    assert.match(page, /<div class="tool-workspace is-live" data-tool="[\w-]+" data-band="well">/, tool.slug);
    assert.match(
      page,
      /<\/div>\s*<noscript><p class="tool-empty">The result appears here once JavaScript is on and the check has run\.<\/p><\/noscript>/,
      tool.slug
    );
  }
  const generator = await preview("/tools/meta-tags");
  assert.doesNotMatch(generator, /tool-workspace is-live|class="tool-empty">The result appears/);
});
