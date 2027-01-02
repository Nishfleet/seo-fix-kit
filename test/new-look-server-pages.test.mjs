import assert from "node:assert/strict";
import test from "node:test";
import { app } from "../worker/index.js";
import { typesetPreviewMain } from "../worker/lib/new-look-text.js";
import { withServerLook, NEW_HOME_MOUNT_GRACE_MS, NEW_LOOK_HEAD_SCRIPT } from "../worker/lib/new-look.js";
import { publicPlans } from "../worker/lib/plan-pricing.js";
import { pricingHtml } from "../worker/routes/pages.js";
import { toolsIndexHtml } from "../worker/routes/tools.js";
import { integrationHtml, integrationsIndexHtml } from "../worker/routes/growth-pages.js";
import { FREE_TOOLS, TOOL_CATEGORIES } from "../shared/free-tools/catalog.js";
import { INTEGRATIONS, INTEGRATION_CATEGORIES } from "../shared/integrations-catalog.js";
import { SHOPIFY_AUDIT_SAMPLE } from "../shared/shopify-audit-sample.js";
import { DEMO_REPORT } from "../worker/routes/demo-report.js";
import { readFileSync } from "node:fs";
import { CHANGELOG } from "../shared/acquisition-pages.js";
import { SUPPORT_REPLY_PROMISE } from "../shared/support-promise.js";
import { createTestD1 } from "./support/d1.mjs";
import { NEW_LOOK_ON } from "../shared/new-look-switch.js";

const ORIGIN = "https://seofixkit.com";
const NOT_FOUND_PAGE = `<!doctype html><html lang="en"><head><script>${NEW_LOOK_HEAD_SCRIPT}</script></head><body><main>Not found</main></body></html>`;
const ctx = { waitUntil() {}, passThroughOnException() {} };
const get = (path, cookie = "") =>
  app.fetch(
    new Request(`${ORIGIN}${path}`, { headers: cookie ? { cookie } : {} }),
    {
      WAITLIST_DB: createTestD1(),
      ASSETS: {
        fetch: async () =>
          new Response(NOT_FOUND_PAGE, { status: 404, headers: { "content-type": "text/html; charset=utf-8" } })
      }
    },
    ctx
  );

const preview = async (path) => (await get(path, "sfk_look=new")).text();
const forOthers = async (path) => (await get(path)).text();
const othersGetFinished = (html, path) =>
  assert.match(html, /<html data-look="new" data-look-final/, `${path}: once switched on, every visitor gets it`);
const mainOf = (html) => html.slice(html.indexOf("<main"), html.indexOf("</main>"));

const SERVED_PAGES = {
  "/demo": [/<section class="demo-focal" aria-labelledby="demo-focal-title">/, /<details class="demo-score-fold">/],
  "/support": [/<section class="support-top"/, /<section class="site-cta support-closer"/],
  "/vs": [/<ol class="compare-blocks">/, /<h2>Tool by tool<\/h2>/],
  "/vs/screaming-frog": [/<div class="vs-strengths">/, /<p class="dot-links">/],
  "/vs/search-atlas-otto": [/<div class="vs-strengths">/, /<h2>What each costs<\/h2>/, /<p class="dot-links">/],
  "/vs/alli-ai": [/<div class="vs-strengths">/, /<h2>What each costs<\/h2>/, /<p class="dot-links">/],
  "/vs/peec-ai": [/<div class="vs-strengths">/, /<h2>What each costs<\/h2>/, /<p class="dot-links">/],
  "/vs/otterly-ai": [/<div class="vs-strengths">/, /<h2>What each costs<\/h2>/, /<p class="dot-links">/],
  "/privacy": [/<nav class="legal-toc" aria-label="On this page">/, /<h2 class="legal-subhead" id="section-1">/],
  "/terms": [/<div class="legal-body">/, /<a href="#refunds">/],
  "/dpa": [/<p class="eyebrow">Legal<\/p>/, /<p class="byline">Last updated:/],
  "/status": [/>Checked \d{1,2} [A-Z][a-z]+ \d{4}, \d\d:\d\d UTC</],
  "/changelog": [/<h3 id="\d{4}-\d{2}-\d{2}"><time datetime="[\d-]+">[^<]+<\/time><\/h3>\s*<ul class="week-top">/],
  "/about": [/<section class="about-proof" aria-label="Our first repair">/],
  "/methodology": [/<dl class="check-groups">/, /<div class="loop-map" aria-hidden="true">/, /<p class="ai-lede">/],
  "/blog": [/<li class="post-row row-link"><time datetime="/, /<\/span> <p class="post-read">\d+ min read<\/p><\/li>/],
  "/docs/webhooks": [/<ul class="event-grid" aria-label="\d+ event names">/, /<details class="fold event-notes">/],
  "/docs": [/<ul class="help-cards">/],
  "/small-business-seo-audit": [
    /<p class="lead">[^<]*<\/p><div class="hero-actions">\s*<a class="btn btn-primary" href=/,
    /<\/section><section class="check-example" aria-label="Example result"(?: data-band="well")?>/,
    /<ul class="next-links"><li><a class="cta" href="[^"]+\/check">Check a page<span class="next-arrow"/
  ],
  "/rendered-vs-static-seo-audit": [
    /<section class="split-view" aria-label="The same page, read two ways"(?: data-band="well")?>/,
    /<section class="grid three" aria-label="Raw HTML scanner compared with a real browser" style="display: none;">/,
    /<table class="view-compare stack-table">/,
    /<td data-head="Raw HTML \(no JavaScript\)">Missing<\/td>/,
    /<details class="fold"><summary>How it compares with free static-vs-rendered checkers<\/summary><section class="band">/
  ],
  "/ai-answer-readiness": [
    /<h2>Can an answer engine use this page\?<\/h2>/,
    /<details class="fold"><summary>How it compares with other AI tools and studies<\/summary>/
  ],
  "/shopify-seo-audit": [
    /<section class="store-chart" aria-label="How many of 26 stores had each problem"(?: data-band="well")?>/
  ],
  "/agencies": [/<section class="client-report" aria-label="Example client report">/, /<div class="hero-actions">/],
  "/proof": [
    /<section class="grid score-steps"/,
    /<p class="step-change">The first audit found 7 problems\.<\/p><\/article>/,
    /<details class="fold"><summary>Case details<\/summary><section class="receipt"/
  ],
  "/check": [
    /<form class="check-form" id="check-form" aria-label="One-page URL check" data-inline="1" novalidate>/,
    /<div class="check-field"><input class="field" id="url-input"[^>]*\/><p class="field-error" id="url-field-error" role="alert" hidden><\/p><\/div>\s*<button class="btn btn-primary" id="check-button"/,
    /<p class="form-note" data-short="true">Public pages only, one at a time\.<\/p>/,
    /<section class="check-example" aria-label="Example result">[\s\S]*?<\/section><section class="grid check-facts"/
  ],
  "/security": [
    /<main tabindex="-1" class="hero-light nl-prose nl-reading nl-long-read" id="main">/,
    /<section class="band site-end" aria-labelledby="site-end-title">/
  ],
  "/accessibility": [
    /<main tabindex="-1" class="hero-light nl-prose nl-reading band-split" id="main">/,
    /<section class="band site-end" aria-labelledby="site-end-title">/
  ],
  "/press": [
    /<main tabindex="-1" class="hero-light band-split" id="main">/,
    /<ul class="check-list" hidden>/,
    /<\/ul><ul class="brand-previews">/
  ],
  "/ai-prompts": [
    /<ul class="check-list prompt-list"><li><span>/,
    /<button type="button" class="prompt-copy" aria-label="Copy: /
  ],
  "/roadmap": [/<section class="roadmap-column"/],
  "/blog/soft-404-errors": [
    /<main tabindex="-1" class="hero-light nl-article" id="main">/,
    /<section class="band post-end">/
  ],
  "/issues/llms-txt": [
    /<main tabindex="-1" class="hero-light nl-reading" id="main">/,
    /<section class="hero enter(?: has-art"><div class="hero-text)?">\s*<p class="issue-crumb eyebrow hero-crumb"><a href=/
  ],
  "/templates/technical-seo-checklist": [
    /<pre class="code-block growth-preview"[^>]* hidden role="group">/,
    /<table class="csv-table"/
  ],
  "/issues": [],
  "/checks": [/<p class="dot-links">/],
  "/seo-myths": [],
  "/glossary": [],
  "/glossary/noindex": [
    /<main tabindex="-1" class="hero-light nl-reading" id="main">/,
    /<section class="band site-end" aria-labelledby="site-end-title">/
  ],
  "/templates": [],
  "/agent-skills": [],
  "/wordpress-seo-audit": [/<p class="lead">[^<]*<\/p><div class="hero-actions">\s*<a class="btn btn-primary" href=/],
  "/webflow-seo-audit": [/<p class="lead">[^<]*<\/p><div class="hero-actions">\s*<a class="btn btn-primary" href=/]
};

const PREVIEW_ONLY =
  /data-look|demo-focal|support-top|compare-blocks|vs-strengths|legal-toc|week-top|post-row|check-groups|loop-map|about-proof|event-grid|code-copy|hero-actions|check-example|split-view|stack-table|store-chart|"client-report"|step-change|brand-previews|prompt-list|roadmap-more|nl-article|post-end|hero-crumb|csv-table|url-field-error|check-field|nl-prose|nav-cta|data-chat-phone|site-menu-nojs|nl-reading|nl-long-read|site-end|post-aside|post-read|hero-art|has-art|data-band|nl-end|nl-hub|post-cover|lead-after/;

test("pages the server finishes in the preview are marked final and carry their preview markup", async () => {
  for (const [path, patterns] of Object.entries(SERVED_PAGES)) {
    const html = await preview(path);
    assert.match(html, /<html data-look="new" data-look-final/, path);
    for (const pattern of patterns) assert.match(html, pattern, `${path} ${pattern}`);
  }
});

test("the same pages without the preview cookie keep their usual markup, or their finished markup once switched on", async () => {
  if (NEW_LOOK_ON) {
    for (const [path, patterns] of Object.entries(SERVED_PAGES)) {
      const html = await forOthers(path);
      othersGetFinished(html, path);
      for (const pattern of patterns) assert.match(html, pattern, `${path} ${pattern}`);
    }
    return;
  }
  for (const path of Object.keys(SERVED_PAGES)) {
    const html = await forOthers(path);
    assert.doesNotMatch(path === "/agencies" ? html.replaceAll("hero-actions", "") : html, PREVIEW_ONLY, path);
  }
  assert.match(
    await (await get("/agencies")).text(),
    /<div class="hero-actions">\s*<a class="btn btn-primary" href="[^"]+\/agencies#free-fix">/
  );
  assert.match(await (await get("/vs")).text(), /<table class="view-compare">/);
  assert.match(await (await get("/status")).text(), />Checked \d{4}-\d\d-\d\d \d\d:\d\d UTC</);
});

test("the comparison index lists every tool as a block with both strengths and hides the lists it repeats", async () => {
  const html = await preview("/vs");
  const blocks = html.match(/<li><div class="compare-block-head">/g) || [];
  assert.ok(blocks.length >= 10);
  assert.equal((html.match(/<section class="growth-section" hidden>/g) || []).length, 2);
  assert.match(html, /<dt>SEO Fix Kit is stronger at<\/dt>/);
  assert.match(html, /Why teams switch from Semrush Site Audit<span class="next-arrow" aria-hidden="true">→<\/span>/);
});

test("the privacy policy groups what it stores under headings that the contents list links to", async () => {
  const html = await preview("/privacy");
  const subheads = [...html.matchAll(/<h2 class="legal-subhead" id="(section-\d+)">([^<]+)<\/h2>/g)];
  assert.deepEqual(
    subheads.map((match) => match[2]),
    ["What we store", "Cookies and browser storage", "Processors and AI", "Data we read and accounts you connect"]
  );
  for (const [, id] of subheads) assert.ok(html.includes(`<a href="#${id}">`), id);
  assert.match(html, /<a href="#google-user-data">Google user data<\/a>/);
  assert.doesNotMatch(mainOf(html), /<p>Last updated:/);
});

test("the sample report shows the score after the first fixes from the report's own numbers and says which is projected and which the rerun measured", async () => {
  const html = await preview("/demo");
  const { audit, rerun } = DEMO_REPORT;
  assert.match(
    html,
    new RegExp(`aria-label="Score ${audit.score} now, about ${audit.projected.to} after these fixes"`)
  );
  assert.match(
    html,
    new RegExp(
      `${audit.projected.to} is the engine’s projection for these \\d+ fixes\\. After all ${rerun.changes.length} changes on the rerun list shipped, the rerun measured ${rerun.score}\\.`
    )
  );
  assert.doesNotMatch(html, /the rerun scored/);
  assert.match(html, new RegExp(`<span class="demo-focal-now" style="width: ${audit.score}%;">`));
  assert.match(html, /All \d+ pages in \d+ sections<\/a>/);
  assert.match(html, /<span class="demo-band" role="img" aria-label="[^"]+: \d+ pages?, lowest page score \d+">/);
  assert.match(html, /https:\/<wbr>\/<wbr>www\.<wbr>/);
});

test("help code in the preview comes with its copy button and the webhook events as a grid", async () => {
  const html = await preview("/docs/webhooks");
  assert.match(
    html,
    /<div class="code-wrap"><pre class="help-code" tabindex="0" aria-label="Code example" role="group"><code>[\s\S]*?<\/code><\/pre><button type="button" class="code-copy" aria-label="Copy code">Copy<\/button><\/div>/
  );
  const grid = html.match(/<ul class="event-grid"[^>]*>([\s\S]*?)<\/ul>/)?.[1] || "";
  for (const name of ["audit.completed", "repair_action.approved", "repair_action.client_rejected", "portal.comment"])
    assert.ok(grid.includes(`<li><code>${name}</code></li>`), name);
});

test("final preview text uses curly apostrophes and keeps the brand name on one line in headings", () => {
  const page = `<head><title>Don't</title></head><body><main><h1>How SEO Fix Kit works</h1><p>Don&#39;t &amp; won't</p><pre class="help-code"><code>it's</code></pre><script>var a='x'</script><p translate="no">it's</p></main><footer>it's</footer></body>`;
  const html = typesetPreviewMain(page);
  assert.ok(html.includes("<h1>How SEO\u00a0Fix\u00a0Kit works</h1>"));
  assert.ok(html.includes("<p>Don\u2019t &amp; won\u2019t</p>"));
  assert.ok(html.includes("<code>it's</code>"));
  assert.ok(html.includes("var a='x'"));
  assert.ok(html.includes(`<p translate="no">it's</p>`));
  assert.ok(html.includes("<title>Don't</title>"));
  assert.ok(html.includes("<footer>it's</footer>"));
});

test("a paragraph of three or more links split by dots becomes a row of link items with no dots or closing full stop in the text", () => {
  const links = `<a href="/a">a</a> · <a href="/b">b</a> · <a href="/c">c</a>`;
  const html = typesetPreviewMain(
    `<main><p>Other: ${links}.</p><p>${links.replace(/ · <a href="\/c">c<\/a>/, "")}</p></main>`
  );
  assert.ok(
    html.includes(
      `<p class="dot-links"><span class="dot-label">Other:</span> <span class="dot-item"><a href="/a">a</a></span> <span class="dot-item"><a href="/b">b</a></span> <span class="dot-item"><a href="/c">c</a></span></p>`
    )
  );
  assert.match(
    html,
    /<p><a href="\/a">a<\/a>(?:\u00a0|&nbsp;|&#160;)· <a href="\/b">b<\/a><\/p>/,
    "two links stay a sentence"
  );
  assert.ok(
    typesetPreviewMain(`<main><p>${links}</p></main>`).includes(
      `<p class="dot-links"><span class="dot-item"><a href="/a">a</a></span> <span class="dot-item"><a href="/b">b</a></span> <span class="dot-item"><a href="/c">c</a></span></p>`
    )
  );
});

test(
  "the preview header carries the check-a-page link in the menu, on pages the script still reshapes too @old-look",
  { skip: NEW_LOOK_ON },
  async () => {
    for (const path of ["/pricing", "/security", "/docs/first-audit", "/docs/api"]) {
      const html = await preview(path);
      assert.match(html, /<a href="https:\/\/seofixkit\.com\/check" class="nav-cta">Check a page<\/a><\/nav>/, path);
      const plain = await forOthers(path);
      if (NEW_LOOK_ON)
        assert.match(plain, /<a href="https:\/\/seofixkit\.com\/check" class="nav-cta">Check a page<\/a><\/nav>/, path);
      else assert.doesNotMatch(plain, /nav-cta/, path);
    }
    const page = `<script>${NEW_LOOK_HEAD_SCRIPT}</script><header class="site-header"><nav class="site-nav" id="site-nav" aria-label="Main"><a href="/docs">Help</a>
        </nav>
        <div class="site-header-actions">
          <a class="btn btn-primary btn-sm header-cta" href="/check">Check a page</a></div></header>`;
    assert.ok(
      withServerLook(page, { origin: "https://example.test" }).includes(
        `<nav class="site-nav" id="site-nav" aria-label="Main"><a href="https://example.test/#get-started" class="nav-signup">Start free</a><a href="/docs">Help</a>\n        <a href="https://example.test/check" class="nav-cta">Check a page</a></nav>`
      )
    );
  }
);

test("the preview header ends on a filled Start free button and the phone menu starts on Start free, both to the sign-up form", async () => {
  const html = await preview("/pricing");
  assert.match(
    html,
    /<nav class="site-nav" id="site-nav" aria-label="Main"><a href="https:\/\/seofixkit\.com\/#get-started" class="nav-signup">Start free<\/a>/
  );
  assert.match(
    html,
    /<a class="btn btn-primary btn-sm header-cta" href="https:\/\/seofixkit\.com\/check">Check a page<\/a><a class="btn btn-primary btn-sm header-signup" href="https:\/\/seofixkit\.com\/#get-started">Start free<\/a>/
  );
  if (!NEW_LOOK_ON) assert.doesNotMatch(await forOthers("/pricing"), /header-signup|nav-signup/);
});

test("support in the preview puts its contact card beside the text, with the closing band after both", async () => {
  const html = await preview("/support");
  const main = mainOf(html);
  assert.match(main, /^<main[^>]* class="hero-light nl-prose aside-page" id="main"><div class="aside-page-head">/);
  const order = ["aside-page-head", 'class="support-top"', "aside-page-body", "support-closer"].map((name) =>
    main.indexOf(name)
  );
  assert.deepEqual(
    order,
    [...order].sort((a, b) => a - b),
    "head, contact card, text, closing band"
  );
  assert.ok(!order.includes(-1));
});

test("the comparison hub folds which to pick under each card, keeping every tool's advice", async () => {
  const { COMPARISONS } = await import("../shared/acquisition-pages.js");
  const html = await preview("/vs");
  const folds =
    html.match(/<details class="compare-pick"><summary>Which to pick<\/summary><p>[^<]+<\/p><\/details>/g) || [];
  assert.equal(folds.length, COMPARISONS.length);
});

test("the agencies confirmation in the preview can name the reply address, read once from this tab's session", async () => {
  const { agenciesHtml } = await import("../worker/routes/company-pages.js");
  const sent = agenciesHtml(ORIGIN, {}, {}, { newLook: true, freeFix: { sent: true } });
  assert.match(sent, /We reply by email to <span data-reply-to>the address you gave<\/span>\./);
  assert.match(
    sent,
    /sessionStorage\.getItem\("sfk-free-fix-email"\);sessionStorage\.removeItem\("sfk-free-fix-email"\)/
  );
  const form = agenciesHtml(ORIGIN, {}, {}, { newLook: true });
  assert.match(
    form,
    /<\/form><script nonce="__SFK_NONCE__">\(function\(\)\{try\{var form=document\.currentScript\.previousElementSibling;/
  );
  const old = agenciesHtml(ORIGIN, {}, {}, { freeFix: { sent: true } });
  assert.match(old, /We reply by email to the address you gave\./);
  assert.doesNotMatch(old, /sfk-free-fix-email/);
});

test("the Shopify page charts the eight most common problems from the counts it lists", async () => {
  const html = await preview("/shopify-seo-audit");
  const stores = SHOPIFY_AUDIT_SAMPLE.completed;
  const rows = [
    ...html.matchAll(
      /<li><span class="store-name">([^<]+)<\/span><span class="store-squares" aria-hidden="true">((?:<i class="(?:on)?"><\/i>)+)<\/span><span class="store-count">(\d+) of (\d+)<\/span><\/li>/g
    )
  ];
  assert.equal(rows.length, 8);
  const counts = rows.map((row) => Number(row[3]));
  assert.deepEqual(
    counts,
    [...counts].sort((a, b) => b - a)
  );
  for (const [, , squares, count, total] of rows) {
    assert.equal(Number(total), stores);
    assert.equal((squares.match(/<i class="on">/g) || []).length, Number(count));
    assert.equal((squares.match(/<i /g) || []).length, stores);
  }
  assert.match(html, new RegExp(`<h3>Faceted, filtered and variant URLs are crawlable: \\d+ of ${stores} stores</h3>`));
  assert.match(html, /On 12 November 2026 we audited/);
  assert.match(
    await forOthers("/shopify-seo-audit"),
    NEW_LOOK_ON
      ? /<h3>Faceted, filtered and variant URLs are crawlable: \d+ of \d+ stores<\/h3>/
      : /<h3>Faceted, filtered and variant URLs are crawlable — \d+ of \d+ stores<\/h3>/
  );
});

test("a CSV template preview shows its first rows as a table and names the columns left to fill in", async () => {
  const html = await preview("/templates/technical-seo-checklist");
  const table = html.match(/<table class="csv-table" data-trimmed="1" data-grouped>([\s\S]*?)<\/table>/)?.[1] || "";
  assert.match(
    table,
    /^<thead><tr><th scope="col">Area<\/th><th scope="col">Check<\/th><th scope="col">Status<\/th><\/tr><\/thead>/
  );
  assert.equal((table.match(/<tr[ >]/g) || []).length, 13);
  assert.match(
    html,
    /<p class="csv-note">First 12 of \d+ rows\. The download has all of them\. Blank columns to fill in: Owner, Notes\. <span class="csv-shared">Every row starts with Status: Not started\.<\/span><\/p>/
  );
  const markdown = await preview("/templates/seo-audit-report");
  assert.doesNotMatch(markdown, /csv-table/);
  assert.doesNotMatch(markdown, /growth-preview"[^>]* hidden/);
});

test("the roadmap folds all but four items a column behind a button, and the markup keeps every item shown", async () => {
  const html = await preview("/roadmap");
  for (const [, column] of html.matchAll(/<section class="roadmap-column"[^>]*>([\s\S]*?)<\/section>/g)) {
    const items = column.match(/<li class="roadmap-item"[^>]*>/g) || [];
    assert.ok(items.every((item) => !/\shidden\b/.test(item)));
    const hidden = items.filter((item) => item.endsWith(" data-fold>"));
    if (items.length > 4) {
      assert.equal(hidden.length, items.length - 4);
      assert.ok(items.slice(0, 4).every((item) => !item.endsWith(" data-fold>")));
      assert.match(column, new RegExp(`<button type="button" class="roadmap-more">Show all ${items.length}</button>$`));
    } else {
      assert.equal(hidden.length, 0);
      assert.doesNotMatch(column, /roadmap-more/);
    }
  }
});

test("the free check keeps its full limits note as a question when the preview shortens it", async () => {
  const html = await preview("/check");
  assert.match(
    html,
    /<details><summary>Are there limits on how often I can check\?<\/summary><p>One page per check\. Rate-limited per network and per site[^<]*<\/p><\/details><\/div>/
  );
  assert.match(
    html,
    /<td class="is-raw" data-head="Raw HTML">Missing<\/td><td class="" data-head="Real browser">Present<\/td><td class="verdict verdict-alarm">False alarm<\/td>/
  );
  assert.match(
    html,
    /<td class="is-bad" data-head="Real browser">Missing<\/td><td class="verdict verdict-bad">Real problem<\/td>/
  );
});

const recurring = (price, interval) => ({
  price: { price, currency: "USD", type: "recurring_price", payment_frequency_interval: interval }
});
const PAID_ENV = {
  DODO_SEOFIXKIT_PRODUCT_FIX_PACK_ID: "fix",
  DODO_SEOFIXKIT_PRODUCT_MONITORING_ID: "pro",
  DODO_SEOFIXKIT_PRODUCT_AGENCY_ID: "agency"
};
const PRODUCTS = {
  fix_pack: { price: { price: 9900, currency: "USD", type: "one_time_price" } },
  proof_monitoring: recurring(2900, "month"),
  agency_workspace: recurring(9900, "month")
};
const count = (html, pattern) => (html.match(pattern) || []).length;
const between = (html, start, end) => html.slice(html.indexOf(start), html.indexOf(end, html.indexOf(start)));

test("the preview pricing table arrives grouped, with priced headings, a plan picker and the recommended plan shown", () => {
  const pricing = publicPlans(PAID_ENV, { products: PRODUCTS });
  const html = pricingHtml(ORIGIN, pricing, [], { newLook: true });
  const table = between(html, '<div class="compare-picker"', "</table>");
  assert.match(table, /<table class="compare" data-grouped="true">/);
  const groups = [...table.matchAll(/<th scope="colgroup" colspan="5">([^<]+)<\/th>/g)].map((match) => match[1]);
  assert.deepEqual(groups.slice(0, 2), ["Audits and reports", "Fixes"]);
  assert.equal(count(table, /<tbody class="compare-group">/g), groups.length);
  assert.ok(!table.includes("<tbody>"));
  assert.match(table, /Fix Pack<span>\$99 once<\/span>/);
  assert.match(table, /Pro<span>\$29 a month<\/span>/);
  assert.deepEqual(
    [...table.matchAll(/<button type="button" aria-pressed="(true|false)">([^<]+)<\/button>/g)].map((m) => [
      m[2],
      m[1]
    ]),
    [
      ["Free audit", "false"],
      ["Fix Pack", "false"],
      ["Pro", "true"],
      ["Agency Workspace", "false"]
    ]
  );
  const firstRow = between(table, '<tr>\n              <th scope="row">', "</tr>");
  assert.equal(count(firstRow, /<td class="compare-off">/g), 3);
  assert.equal(count(firstRow, /<td>/g), 1);
  assert.doesNotMatch(html, /<noscript>/);
});

test("the preview pricing cards keep the trial steps under the cards and shorten the agency button", () => {
  const pricing = publicPlans(PAID_ENV, { products: PRODUCTS });
  const html = pricingHtml(ORIGIN, pricing, [], { newLook: true });
  const cards = between(html, '<section class="plans"', "</section>");
  assert.ok(!cards.includes("trial-timeline"));
  assert.match(cards, />Choose Agency<\/a>/);
  assert.match(
    html,
    /<\/section>\s*<section class="trial-strip" aria-label="How the 7-day free trial works"><p class="trial-strip-title">How the 7-day free trial works<\/p><ol class="trial-timeline"[\s\S]*?<p class="plan-annual">Card required\./
  );
  assert.match(
    html,
    /<section class="band case-band" aria-labelledby="case-title">\s*<p class="case-figure" aria-hidden="true"><span>85<\/span><span class="case-arrow">→<\/span><span>100<\/span><\/p>/
  );

  const plain = pricingHtml(ORIGIN, pricing);
  assert.ok(between(plain, '<section class="plans"', "</section>").includes("trial-timeline"));
  assert.match(plain, />Choose Agency Workspace<\/a>/);
  assert.ok(!plain.includes("compare-picker") && !plain.includes("case-figure") && !plain.includes("nav-cta"));
});

test("preview pricing with no recommended plan shows the first plan and makes its button the primary one", () => {
  const html = pricingHtml(ORIGIN, publicPlans({ DODO_SEOFIXKIT_PRODUCT_FIX_PACK_ID: "fix" }), [], { newLook: true });
  assert.match(
    html,
    /<a class="btn btn-primary" href="https:\/\/seofixkit\.com\/#get-started">Audit your site free<\/a>/
  );
  assert.match(html, /<button type="button" aria-pressed="true">Free audit<\/button>/);
});

test("the preview tools index arrives as a filterable list that opens on Find a tool, with no page check form above it", () => {
  const html = toolsIndexHtml(ORIGIN, { newLook: true });
  assert.doesNotMatch(html, /class="tools-check"/);
  assert.ok(html.indexOf('placeholder="Find a tool"') < html.indexOf('class="tools-category"'));
  assert.match(
    html,
    /<div class="list-filter"><input type="search" placeholder="Find a tool" class="field" aria-label="Find a tool">/
  );
  assert.equal(
    count(html, /class="tools-category" aria-labelledby="cat-[^"]+" data-filter-group[^>]*>/g),
    TOOL_CATEGORIES.length
  );
  for (const tool of FREE_TOOLS)
    assert.match(html, new RegExp(`<li data-filter-item="[^"]+"><a href="${ORIGIN}/tools/${tool.slug}"><strong>`));
  assert.ok(!html.includes('class="tool-grid tools-start"') && !html.includes('<a class="card'));
  assert.ok(!toolsIndexHtml(ORIGIN).includes("row-list"));
});

test("the preview integrations index arrives with a search box, group chips and one row per integration", () => {
  const html = integrationsIndexHtml(ORIGIN, {}, { newLook: true });
  const chips = [
    ...html.matchAll(/<button type="button" data-target="([^"]*)" aria-pressed="(true|false)">([^<]+)<\/button>/g)
  ];
  assert.deepEqual(
    chips.map((match) => match[3]),
    ["All", ...INTEGRATION_CATEGORIES.map((category) => category.label)]
  );
  assert.deepEqual(
    chips.map((match) => match[2]).filter((pressed) => pressed === "true"),
    ["true"]
  );
  assert.match(
    html,
    /<div class="list-tools"><div class="list-filter"><input type="search" placeholder="Find a tool you use"/
  );
  INTEGRATION_CATEGORIES.forEach((category, index) =>
    assert.ok(
      html.includes(`aria-labelledby="int-${category.id}" data-filter-group id="group-${index + 1}"`),
      category.id
    )
  );
  assert.equal(count(html, /<li data-filter-item="[^"]+">/g), INTEGRATIONS.length);
  assert.match(html, /<em>Coming soon<\/em>/);
  assert.match(
    html,
    /<section class="hero enter(?: has-art"><div class="hero-text)?">[\s\S]*?<p class="lead">[^<]*<\/p>\s*<div class="hero-actions">\s*<a class="btn btn-primary" href="https:\/\/seofixkit\.com\/#get-started">Create a free account/
  );
  assert.ok(!html.includes('<div class="growth-grid">'));
});

test("a preview integration page lists the other integrations in its group as rows", () => {
  const html = integrationHtml(ORIGIN, "github", {}, { newLook: true });
  const more = between(html, "<h2>More ", "</section>");
  assert.match(
    more,
    /<ul class="row-list"><li data-filter-item="[^"]+"><a href="https:\/\/seofixkit\.com\/integrations\/wordpress"><strong>WordPress<\/strong><span>/
  );
  assert.ok(!more.includes('<div class="growth-grid">'));
  assert.match(html, /<div class="hero-actions">/);
  assert.match(integrationHtml(ORIGIN, "github"), /<div class="growth-grid">/);
});

test(
  "the preview sends pricing, tools and integration pages in their final shape and other visitors get today's pages @old-look",
  { skip: NEW_LOOK_ON },
  async () => {
    for (const path of ["/pricing", "/tools", "/integrations", "/integrations/github"]) {
      const html = await preview(path);
      assert.match(html, /<html data-look="new" data-look-final/, path);
      assert.doesNotMatch(html, /<h1>[^<]*SEO Fix Kit/, path);
      assert.ok(html.includes('class="nav-cta"'), path);
      const plain = await forOthers(path);
      if (NEW_LOOK_ON) othersGetFinished(plain, path);
      else assert.doesNotMatch(plain, /data-look|nav-cta|row-list|compare-picker/, path);
    }
    const missing = await get("/integrations/no-such-tool", "sfk_look=new");
    assert.equal(missing.status, 404);
    assert.match(await missing.text(), /<html data-look="new" data-look-final lang="en">/);
  }
);

test("preview pricing leaves out rows that no plan on the page has, and the plan refund note when no plan is on sale", () => {
  const fixPackOnly = publicPlans({ DODO_SEOFIXKIT_PRODUCT_FIX_PACK_ID: "fix" }, { products: PRODUCTS });
  const html = pricingHtml(ORIGIN, fixPackOnly, [], { newLook: true });
  const table = between(html, '<table class="compare"', "</table>");
  const rows = [...table.matchAll(/<tr>\s*<th scope="row">[\s\S]*?<\/tr>/g)].map((match) => match[0]);
  assert.ok(rows.length > 5);
  for (const row of rows) assert.match(row, /class="tick"|<td(?: class="compare-off")?>[^<]/, row);
  assert.doesNotMatch(table, /Alerts in Slack|Teammates/);
  assert.doesNotMatch(html, /<p class="plan-note">Your first plan payment/);
  assert.match(html, /\$99/);
  const withPlans = pricingHtml(ORIGIN, publicPlans(PAID_ENV, { products: PRODUCTS }), [], { newLook: true });
  assert.match(withPlans, /<p class="plan-note">Your first plan payment is refundable in full within 14 days\./);
  assert.match(withPlans, /Alerts in Slack/);
  assert.match(
    pricingHtml(ORIGIN, fixPackOnly),
    /<p class="plan-note">Your first plan payment/,
    "today's page is unchanged"
  );
});

test(
  "a live tool in the preview starts empty with an example address as its hint and is sent finished @old-look",
  { skip: NEW_LOOK_ON },
  async () => {
    for (const tool of FREE_TOOLS) {
      const html = await preview(`/tools/${tool.slug}`);
      assert.match(html, /<html data-look="new" data-look-final/, tool.slug);
      if (!tool.live) continue;
      assert.match(
        html,
        /<input class="field" type="url" id="tool-url" name="url" [^>]*placeholder="https:\/\/example\.com\/page" value=""/,
        tool.slug
      );
      assert.doesNotMatch(mainOf(html), /value="https?:\/\/seofixkit\.com/, tool.slug);
    }
    const plain = await forOthers("/tools/redirect-checker");
    if (NEW_LOOK_ON) {
      othersGetFinished(plain, "/tools/redirect-checker");
      assert.match(plain, /id="tool-url" name="url" [^>]*placeholder="https:\/\/example\.com\/page" value=""/);
    } else {
      assert.match(plain, /value="http:\/\/seofixkit\.com\/"/);
      assert.doesNotMatch(plain, /data-look/);
    }
  }
);

test("the not-found page in the preview is sent finished @old-look", { skip: NEW_LOOK_ON }, async () => {
  const response = await get("/no-such-page", "sfk_look=new");
  assert.equal(response.status, 404);
  assert.match(await response.text(), /<html data-look="new" data-look-final lang="en">/);
  const plain = await forOthers("/no-such-page");
  if (NEW_LOOK_ON) othersGetFinished(plain, "/no-such-page");
  else assert.doesNotMatch(plain, /data-look/);
});

test(
  "the glossary and the check catalogue in the preview arrive with a search box over filterable rows @old-look",
  { skip: NEW_LOOK_ON },
  async () => {
    for (const [path, label, group] of [
      [
        "/glossary",
        "Find a term",
        /<section class="growth-section" aria-labelledby="g-crawl" data-filter-group(?: data-band="well")?>/
      ],
      ["/checks", "Find a check", /<details class="check-area" id="[^"]+" data-filter-group[^>]*>/]
    ]) {
      const html = await preview(path);
      assert.ok(html.includes(`<div class="list-filter"><input type="search" placeholder="${label}"`), path);
      assert.match(html, group, path);
      assert.ok(count(html, /<li (?:class="row-link" )?data-filter-item(?:="[^"]*")?>/g) > 50, path);
      const plain = await forOthers(path);
      if (NEW_LOOK_ON)
        assert.ok(plain.includes(`<div class="list-filter"><input type="search" placeholder="${label}"`), path);
      else assert.doesNotMatch(plain, /list-filter|data-filter/, path);
    }
  }
);

test("code blocks on preview pages can be reached by keyboard and carry a name their role allows", () => {
  const page = `<html><head><script>${NEW_LOOK_HEAD_SCRIPT}</script></head><body><main><pre class="help-code"><code>curl</code></pre><pre class="api-code" tabindex="0" aria-label="Create an audit request example">x</pre><pre aria-label="Sitemap">y</pre><pre tabindex="0" role="tabpanel" aria-labelledby="t">w</pre></main><footer><pre>z</pre></footer></body></html>`;
  const html = withServerLook(page);
  assert.match(html, /<pre class="help-code" tabindex="0" aria-label="Code example" role="group"><code>/);
  assert.match(html, /<pre class="api-code" tabindex="0" aria-label="Create an audit request example" role="group">/);
  assert.match(html, /<pre aria-label="Sitemap" tabindex="0" role="group">/);
  assert.match(html, /<pre tabindex="0" role="tabpanel" aria-labelledby="t">w/);
  assert.match(html, /<footer><pre>z<\/pre>/);
  const labelled = [...mainOf(html).matchAll(/<pre\b[^>]*\saria-label(?:ledby)?=[^>]*>/g)].map(([tag]) => tag);
  assert.deepEqual(
    labelled.filter((tag) => !/\srole="/.test(tag)),
    []
  );
});

test(
  "the home page is booted in the new look for a visitor with only the preview cookie, and others get it as before @old-look",
  { skip: NEW_LOOK_ON },
  async () => {
    const shell = '<!doctype html><html lang="en"><head></head><body><div id="root"></div></body></html>';
    const home = (cookie) =>
      app.fetch(
        new Request(`${ORIGIN}/`, { headers: cookie ? { cookie } : {} }),
        {
          WAITLIST_DB: createTestD1(),
          ASSETS: {
            fetch: async () => new Response(shell, { headers: { "content-type": "text/html; charset=utf-8" } })
          }
        },
        ctx
      );
    const booted = await home("sfk_look=new");
    assert.match(await booted.text(), /^<!doctype html><html data-boot="new" lang="en"><head><noscript>/);
    assert.equal(booted.headers.get("cache-control"), "private, no-cache");
    assert.match(booted.headers.get("vary") || "", /Cookie/);
    const plain = await home("");
    assert.equal(await plain.text(), shell);
    assert.doesNotMatch(plain.headers.get("vary") || "", /Cookie/);
    assert.doesNotMatch(await (await home("sfk_look=old")).text(), /data-boot/);
  }
);

test("template pages go straight from a heading to its content instead of restating it", async () => {
  for (const cookie of ["", "sfk_look=new"]) {
    const text = async (path) => (await (await get(path, cookie)).text()).replace(/<[^>]+>/g, " ");
    assert.doesNotMatch(
      await text("/integrations/microsoft-clarity"),
      /integration (does|will do once it switches on):/
    );
    assert.doesNotMatch(await text("/glossary/canonical-tag"), /Canonical tag matters because/);
    assert.match(await text("/glossary/canonical-tag"), /Without a clear canonical, signals are split/);
    assert.doesNotMatch(await text("/issues/broken-links"), /Related checks\s+Related checks/);
    assert.match(await text("/issues/broken-links"), /In links, these checks often turn up next to/);
    assert.doesNotMatch(await text("/docs/first-audit"), /pick up where/);
  }
});

test("the home preview shows today's page when scripts are off, and falls back to it soon after load if the new home never mounts", async () => {
  const shell =
    '<!doctype html><html lang="en"><head></head><body><div id="root"><div class="landing"></div></div></body></html>';
  const booted = await (
    await app.fetch(
      new Request(`${ORIGIN}/`, { headers: { cookie: "sfk_look=new" } }),
      {
        WAITLIST_DB: createTestD1(),
        ASSETS: { fetch: async () => new Response(shell, { headers: { "content-type": "text/html; charset=utf-8" } }) }
      },
      ctx
    )
  ).text();
  assert.match(booted, /<noscript><style>#root>\.landing\{visibility:visible!important\}<\/style><\/noscript>/);
  assert.match(booted, /<script nonce="[^"]+">addEventListener\("load",/);
  assert.match(booted, new RegExp(`\\},${NEW_HOME_MOUNT_GRACE_MS}\\)\\}\\)</script>`));
  assert.ok(NEW_HOME_MOUNT_GRACE_MS <= 2000);
  const css = readFileSync(new URL("../src/design/site.css", import.meta.url), "utf8");
  assert.match(css, /:root\.js\[data-boot="new"\] #root > \.landing \{\s*display: none;/);
  assert.doesNotMatch(css, /:root\[data-boot="new"\] #root > \.landing/);
});

test("the preview changelog lists each change of the week once, and every day keeps its link target", async () => {
  const html = mainOf(await preview("/changelog"));
  const week = html.slice(html.indexOf('<section class="band changelog-week"'), html.indexOf("</section>"));
  const items = [...week.matchAll(/<li>([\s\S]*?)<\/li>/g)].map((match) => match[1]);
  assert.equal(new Set(items).size, items.length);
  const ids = [...html.matchAll(/ id="(\d{4}-\d{2}-\d{2})"/g)].map((match) => match[1]);
  assert.equal(new Set(ids).size, ids.length);
  for (const entry of CHANGELOG) assert.ok(ids.includes(entry.date), entry.date);
});

test(
  "the skip link in the preview lands focus inside the page, and other visitors get today's markup @old-look",
  { skip: NEW_LOOK_ON },
  async () => {
    assert.match(await preview("/pricing"), /<main tabindex="-1" class="hero-light nl-plans-first" id="main">/);
    assert.match(
      await forOthers("/pricing"),
      NEW_LOOK_ON
        ? /<main tabindex="-1" class="hero-light nl-plans-first" id="main">/
        : /<main class="hero-light" id="main">/
    );
  }
);

test("a page's closing band doesn't repeat the reply promise the page already makes", async () => {
  for (const cookie of ["", "sfk_look=new"]) {
    const text = (await (await get("/accessibility", cookie)).text()).replace(/<[^>]+>/g, " ");
    assert.equal(text.split(SUPPORT_REPLY_PROMISE.general).length - 1, 1, cookie || "today's look");
  }
  assert.match(await (await get("/security")).text(), new RegExp(SUPPORT_REPLY_PROMISE.general));
});

test("without JavaScript the page check's note says the check runs on our servers, not in the browser", async () => {
  for (const html of [await preview("/check"), await (await get("/check")).text()]) {
    const note = html.match(/<noscript><p class="form-note no-script-note">([^<]*)<\/p><\/noscript>/)?.[1] || "";
    assert.match(note, /^The check runs on our servers, but this form needs JavaScript/);
    assert.doesNotMatch(note, /runs in your browser/);
  }
});

test("glossary pages in the preview end with the plain next step, in their own words", async () => {
  for (const [path, title, text] of [
    ["/glossary", "See these terms on your own pages.", /names each problem it finds in plain words/],
    ["/glossary/canonical-tag", "See it on your own pages.", /flags related problems, with the fix/]
  ]) {
    const html = await preview(path);
    assert.doesNotMatch(html, /class="site-cta"/, path);
    const end = html.match(/<section class="band site-end[^"]*"[\s\S]*?<\/section>/)?.[0] || "";
    assert.ok(end.includes(`<h2 id="site-end-title">${title}</h2>`), path);
    assert.match(end, text, path);
    assert.match(end, /href="[^"]*\/check">Check a page free/, path);
  }
});

test("the featured blog card in the preview carries one summary, like every other card", async () => {
  const html = await preview("/blog");
  const featured = html.match(/<li class="post-row row-link">[\s\S]*?<\/li>/)[0];
  assert.equal((featured.match(/<span>/g) || []).length, 1);
  assert.doesNotMatch(html, /post-excerpt|post-aside/);
  assert.match(
    featured,
    /^<li class="post-row row-link"><time datetime="[^"]+">[^<]+<\/time>(?:<div class="post-cover"[^>]*>[\s\S]*?<\/div>)?<a /
  );
});

test("sentences and picture labels in the preview keep proper names and acronyms capitalised", async () => {
  const issue = mainOf(await preview("/issues/broken-links"));
  assert.ok(issue.includes("shows whether your page has this problem, with the evidence."));
  assert.doesNotMatch(issue, /links is there/);
  assert.match(mainOf(await preview("/issues/ai-answer-readiness")), /for the issue “AI answer readiness”:/);
  assert.match(mainOf(await preview("/glossary/xml-sitemap")), /XML sitemap/);
  assert.match(mainOf(await preview("/integrations/mcp")), new RegExp(`<h2>More developers and AI agents</h2>`));
});

test("final preview text keeps each query string whole, in prose and inline code, and leaves fields and blocks alone", () => {
  const html = typesetPreviewMain(
    `<main><p>Open wp-admin/?author=1 and <code>?days=28</code>. Really? Yes.</p><pre>?a=1</pre><select><option>?b=2</option></select></main>`
  );
  assert.ok(html.includes(`wp-admin/<span class="keep-query">?author=1</span> and`));
  assert.ok(html.includes(`<code><span class="keep-query">?days=28</span></code>. Really? Yes.`));
  assert.ok(html.includes("<pre>?a=1</pre>"));
  assert.ok(html.includes("<option>?b=2</option>"));
});

test("public page titles are written in sentence case", async () => {
  const titles = {
    "/press": "Press kit",
    "/proof": "Case study: 85 to 100 in two fixes",
    "/shopify-seo-audit": "SEO audit for Shopify stores",
    "/wordpress-seo-audit": "WordPress SEO audit",
    "/webflow-seo-audit": "Webflow SEO audit",
    "/small-business-seo-audit": "Small business SEO audit",
    "/rendered-vs-static-seo-audit": "Rendered vs static SEO audit",
    "/ai-answer-readiness": "AI answer readiness check",
    "/agencies": "Finished SEO fixes for agencies"
  };
  for (const [path, title] of Object.entries(titles)) {
    const html = await preview(path);
    assert.equal(html.match(/<title>([^<]*)<\/title>/)[1].replace(/ [-|] SEO Fix Kit$/, ""), title, path);
  }
});
