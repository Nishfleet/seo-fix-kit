import assert from "node:assert/strict";
import test from "node:test";
import { AGENCY_TOOLS, AGENCY_TOOLS_PATH, SEO_FIX_KIT_ENTRY } from "../shared/agency-tools.js";
import { ROOT_PUBLIC_PATHS } from "../shared/root-sitemap.js";
import { THIN_PATHS } from "../shared/thin-pages.js";
import { OFFER_KEYS, PAID_AGENCY_LIMITS, PLAN_LIST_PRICES } from "../shared/offers.js";
import { withLiveReportDomainClaims } from "../worker/lib/report-domain-claims.js";
import { renderPublic, visibleText } from "./support/public-site.mjs";
import { NEW_LOOK_ON } from "../shared/new-look-switch.js";

const path = AGENCY_TOOLS_PATH;
const LOOKS = ["", "sfk_look=new"];
const DODO = {
  DODO_SEOFIXKIT_PRODUCT_FIX_PACK_ID: "pdt_fix",
  DODO_SEOFIXKIT_PRODUCT_MONITORING_ID: "pdt_pro",
  DODO_SEOFIXKIT_PRODUCT_AGENCY_ID: "pdt_agency"
};

const render = (cookie = "", env = {}) => renderPublic(path, env, cookie ? { headers: { cookie } } : {});
const textOf = (html) =>
  visibleText(html)
    .replace(/’/g, "'")
    .replace(/\u00a0/g, " ");
const sentences = (text) => text.split(/(?<=[.;])\s+(?=[A-Z])/);

test("the agency tools list renders in both looks with every tool, its facts and the closer", async () => {
  for (const cookie of LOOKS) {
    const { status, html } = await render(cookie);
    assert.equal(status, 200, cookie);
    assert.match(html, /<h1[^>]*>The best SEO tools for agencies<\/h1>/, cookie);
    assert.match(html, /<h2>How we chose<\/h2>/, cookie);
    assert.match(html, /id="site-cta-title"/, cookie);
    const text = textOf(html);
    for (const tool of AGENCY_TOOLS) {
      assert.ok(text.includes(tool.suits), tool.name);
      assert.ok(text.includes(tool.startsAt), tool.name);
      for (const item of [...tool.theyWin, ...tool.weWin])
        assert.ok(text.includes(withLiveReportDomainClaims(item)), item);
      assert.ok(html.includes(`href="https://seofixkit.com/vs/${tool.vsSlug}"`), tool.vsSlug);
    }
    assert.match(text, /SEO Fix Kit \(ours\)/, cookie);
  }
  const preview = (await render("sfk_look=new")).html;
  assert.match(preview, /data-look-final/);
  assert.match(preview, /<div class="vs-strengths">/);
  assert.equal(/<div class="vs-strengths">/.test((await render()).html), NEW_LOOK_ON, "others get it once switched on");
});

test("the agency tools list says near the top that we make and sell one of the tools", async () => {
  for (const cookie of LOOKS) {
    const main = (await render(cookie)).html.match(/<main\b[\s\S]*<\/main>/)[0];
    const disclosure = main.indexOf('class="list-disclosure"');
    assert.ok(disclosure > 0, cookie);
    assert.ok(disclosure < main.indexOf('class="band tool-pick"'), cookie);
    assert.match(
      textOf(main),
      /Disclosure: we make and sell SEO Fix Kit, one of the tools on this list, so we wrote it as an interested party\./
    );
  }
});

test("every listed rival links its own pages with the date each was checked", async () => {
  const { html } = await render();
  assert.ok(AGENCY_TOOLS.length >= 5);
  for (const tool of AGENCY_TOOLS) {
    assert.ok(tool.sources.length >= 1, tool.name);
    assert.ok(
      tool.sources.some((source) => source.label === "pricing page"),
      tool.name
    );
    const host = new URL(tool.url).hostname.replace(/^www\./, "");
    for (const source of tool.sources) {
      assert.match(source.checked, /^\d{4}-\d{2}-\d{2}$/, source.url);
      assert.ok(Number.isFinite(Date.parse(source.checked)), source.url);
      assert.ok(new URL(source.url).hostname.endsWith(host), source.url);
      assert.ok(
        html.includes(`<a href="${source.url}" rel="nofollow noopener" target="_blank">${source.label}</a>`),
        source.url
      );
    }
  }
  assert.match(html, /checked on <time datetime="2026-12-24">24 December 2026<\/time>/);
});

test("the agency tools list names no price outside a sentence that cites a pricing page", async () => {
  for (const cookie of LOOKS) {
    const priced = sentences(textOf((await render(cookie)).html)).filter((sentence) => /\$\d/.test(sentence));
    assert.ok(priced.length >= AGENCY_TOOLS.length, cookie);
    for (const sentence of priced) assert.match(sentence, /pricing page/, sentence);
  }
  for (const tool of AGENCY_TOOLS) {
    for (const item of [tool.suits, ...tool.theyWin, ...tool.weWin]) assert.doesNotMatch(item, /\$\d/, item);
  }
});

test("the agency tools list shows our plan prices only when Dodo answers", async () => {
  const offline = textOf((await render("", DODO)).html);
  assert.match(offline, /Pro and Agency Workspace prices are on our pricing page and at checkout/);
  const original = globalThis.fetch;
  globalThis.fetch = async (input) => {
    const url = String(input instanceof Request ? input.url : input);
    const key = url.endsWith("/products/pdt_pro")
      ? OFFER_KEYS.MONITORING
      : url.endsWith("/products/pdt_agency")
        ? OFFER_KEYS.AGENCY_WORKSPACE
        : "";
    if (!key) return new Response("", { status: 404 });
    return Response.json({
      price: {
        type: "recurring_price",
        price: PLAN_LIST_PRICES[key].amountMinor,
        currency: PLAN_LIST_PRICES[key].currency,
        payment_frequency_interval: "Month"
      }
    });
  };
  try {
    const env = { ...DODO, DODO_SEOFIXKIT_API_KEY: "key", DODO_SEOFIXKIT_ENVIRONMENT: "test" };
    const text = textOf((await render("", env)).html);
    assert.match(text, /Our pricing page lists Pro at \$99\/mo and Agency Workspace at \$249\/mo\./);
  } finally {
    globalThis.fetch = original;
  }
});

test("the agency tools list is in the sitemap, llms.txt and the comparisons index, and indexable", async () => {
  assert.ok(ROOT_PUBLIC_PATHS.includes(path));
  assert.ok(!THIN_PATHS.includes(path));
  assert.ok((await renderPublic("/sitemap.xml")).html.includes(`<loc>https://seofixkit.com${path}</loc>`));
  assert.ok((await renderPublic("/llms.txt")).html.includes(`${path}]`));
  for (const cookie of LOOKS) {
    const index = (await renderPublic("/vs", {}, cookie ? { headers: { cookie } } : {})).html;
    assert.ok(index.includes(`href="https://seofixkit.com${path}"`), cookie);
  }
  const { headers, html } = await render();
  assert.equal(headers.get("x-robots-tag"), null);
  assert.doesNotMatch(html, /<meta name="robots" content="[^"]*noindex/);
  assert.match(html, new RegExp(`<link rel="canonical" href="https://seofixkit.com${path}"`));
});

test("the agencies page tells teams with many client sites what Agency Workspace covers", async () => {
  for (const cookie of LOOKS) {
    const text = textOf((await renderPublic("/agencies", {}, cookie ? { headers: { cookie } } : {})).html);
    assert.ok(
      text.includes(
        `Running a couple of dozen client sites with a team? Agency Workspace covers up to ${PAID_AGENCY_LIMITS.clientSites} client sites and ${PAID_AGENCY_LIMITS.teamSeats} team seats on one plan, with white-label client reports.`
      ),
      cookie
    );
  }
  assert.equal(PAID_AGENCY_LIMITS.clientSites, 25);
  assert.equal(PAID_AGENCY_LIMITS.teamSeats, 10);
});

test("the new look leads with a table of every tool, what it is best for and its checked entry price", async () => {
  const { html } = await render("sfk_look=new");
  const main = html.match(/<main\b[\s\S]*<\/main>/)[0];
  const table = main.match(/<section class="tool-summary"[\s\S]*?<\/section>/)?.[0] || "";
  assert.ok(table, "summary table");
  assert.ok(main.indexOf('class="list-disclosure"') < main.indexOf('class="tool-summary"'));
  assert.ok(main.indexOf('class="tool-summary"') < main.indexOf('class="band tool-pick"'));
  const rows = [...table.matchAll(/<tr><th scope="row"><a href="#([^"]+)">([^<]+)<\/a><\/th>/g)];
  assert.equal(rows.length, AGENCY_TOOLS.length + 1);
  for (const [, id] of rows) assert.match(main, new RegExp(`<section class="band tool-pick" id="${id}"`));
  for (const tool of AGENCY_TOOLS) {
    assert.ok(table.includes(tool.bestFor), tool.name);
    assert.ok(table.includes(tool.entry), tool.name);
    assert.match(tool.entry, /pricing page\.$/, tool.name);
    for (const figure of tool.entry.match(/\$[\d,]+|\b\d+ (?:user|sites|project|projects|websites)\b/g))
      assert.ok(tool.startsAt.includes(figure.replace(/ .*/, "")), `${tool.name}: ${figure}`);
  }
  assert.ok(table.includes(SEO_FIX_KIT_ENTRY.bestFor));
  assert.equal(/class="tool-summary"/.test((await render()).html), NEW_LOOK_ON);
});

test("the new look folds each tool's long lists under a summary and keeps its facts in view", async () => {
  const { html } = await render("sfk_look=new");
  const sections = html.match(/<section class="band tool-pick"[\s\S]*?<\/section>/g);
  assert.equal(sections.length, AGENCY_TOOLS.length + 1);
  for (const section of sections) {
    const fold = section.indexOf('<details class="tool-more">');
    assert.ok(fold > section.indexOf('<dl class="tool-facts">'), section.slice(0, 80));
    assert.ok(section.indexOf('<div class="vs-strengths">') > fold, section.slice(0, 80));
  }
  assert.equal(/class="tool-more"/.test((await render()).html), NEW_LOOK_ON);
});

test("the new look's jump row starts with the summary and sits with the tools it links", async () => {
  const { html } = await render("sfk_look=new");
  const list = html.match(/<div class="tool-list">([\s\S]*?)\n {6}<\/div>/)?.[1] || "";
  assert.match(list, /^<nav class="tool-index" aria-label="Tools on this list"><ol><li><a href="#at-a-glance">/);
  assert.equal((list.match(/<section class="band tool-pick"/g) || []).length, AGENCY_TOOLS.length + 1);
});

test("the new look lists which tool to pick as one line per buyer, naming the same tools", async () => {
  const { html } = await render("sfk_look=new");
  const picks = html.match(/<ul class="pick-list">([\s\S]*?)<\/ul>/)?.[1] || "";
  const items = picks.match(/<li>[\s\S]*?<\/li>/g) || [];
  assert.equal(items.length, 5);
  for (const item of items) assert.match(item, /^<li><strong>If [^<]+:<\/strong> <a href="#/);
  const text = textOf(`<main>${picks}</main>`);
  for (const name of ["Ahrefs", "Semrush", "SE Ranking", "AgencyAnalytics", "Search Atlas", "Alli AI", "SEO Fix Kit"])
    assert.ok(text.includes(name), name);
  assert.equal(/Pick Ahrefs or Semrush if research data is the job/.test(textOf((await render()).html)), !NEW_LOOK_ON);
});

test("the new look's summary table needs no sideways scrolling, and the jump row is watched for the section in view", async () => {
  const { html } = await render("sfk_look=new");
  assert.match(html, /<h2 id="at-a-glance-title">At a glance<\/h2>\s*<table class="tool-table">/);
  assert.doesNotMatch(html, /tool-table-scroll|Swipe for each price/);
  assert.match(html, /new IntersectionObserver\(update/);
  assert.match(html, /setAttribute\("aria-current","true"\)/);
  const old = (await render()).html;
  assert.equal(/class="tool-table"|IntersectionObserver/.test(old), NEW_LOOK_ON);
});
