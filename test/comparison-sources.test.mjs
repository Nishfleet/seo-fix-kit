import assert from "node:assert/strict";
import test from "node:test";
import { COMPARISONS } from "../shared/acquisition-pages.js";
import { ROOT_PUBLIC_PATHS } from "../shared/root-sitemap.js";
import { THIN_PATHS } from "../shared/thin-pages.js";
import { OFFER_KEYS, PLAN_LIST_PRICES } from "../shared/offers.js";
import { renderPublic, visibleText } from "./support/public-site.mjs";

const CITED = ["search-atlas-otto", "alli-ai", "peec-ai", "otterly-ai"];
const CHECKED = {
  "search-atlas-otto": "2026-12-24",
  "alli-ai": "2026-12-24",
  "peec-ai": "2026-12-26",
  "otterly-ai": "2026-12-26"
};
const LONG_DATE = { "2026-12-24": "24 December 2026", "2026-12-26": "26 December 2026" };
const HOSTS = {
  "search-atlas-otto": /searchatlas\.com$/,
  "alli-ai": /alliai\.com$/,
  "peec-ai": /(^|\.)peec\.ai$/,
  "otterly-ai": /(^|\.)otterly\.ai$/
};
const UNPRICED = new Set(["peec-ai", "otterly-ai"]);
const DODO = {
  DODO_SEOFIXKIT_PRODUCT_FIX_PACK_ID: "pdt_fix",
  DODO_SEOFIXKIT_PRODUCT_MONITORING_ID: "pdt_pro",
  DODO_SEOFIXKIT_PRODUCT_AGENCY_ID: "pdt_agency"
};

const sentences = (text) => text.split(/(?<=[.;])\s+(?=[A-Z])/);

test("the Search Atlas OTTO, Alli AI, Peec AI and Otterly.AI comparisons cite dated sources", () => {
  assert.deepEqual(
    COMPARISONS.filter((item) => item.sources).map((item) => item.slug),
    CITED
  );
});

for (const slug of CITED) {
  const page = COMPARISONS.find((item) => item.slug === slug);
  const path = `/vs/${slug}`;

  test(`${path} renders in both looks with its strengths, costs and closer`, async () => {
    for (const cookie of ["", "sfk_look=new"]) {
      const { status, html } = await renderPublic(path, {}, cookie ? { headers: { cookie } } : {});
      assert.equal(status, 200, cookie);
      assert.match(html, new RegExp(`<h1[^>]*>${`SEO Fix Kit vs ${page.rival}`.replace(/ /g, "\\s")}</h1>`), cookie);
      assert.match(html, /<h2>What each costs<\/h2>/, cookie);
      assert.match(html, /id="site-cta-title"/, cookie);
      const text = visibleText(html)
        .replace(/’/g, "'")
        .replace(/\u00a0/g, " ");
      for (const item of [...page.theyWin, ...page.weWin]) assert.ok(text.includes(item), item);
    }
    const preview = (await renderPublic(path, {}, { headers: { cookie: "sfk_look=new" } })).html;
    assert.match(preview, /<div class="vs-strengths">/);
    assert.match(preview, /data-look-final/);
  });

  test(`${path} links each source and the date it was checked`, async () => {
    const { html } = await renderPublic(path);
    assert.ok(page.sources.length >= 2);
    for (const source of page.sources) {
      assert.equal(source.checked, CHECKED[slug]);
      assert.ok(
        html.includes(`<a href="${source.url}" rel="nofollow noopener" target="_blank">${source.label}</a>`),
        source.url
      );
      assert.match(new URL(source.url).hostname, HOSTS[slug]);
    }
    assert.ok(html.includes(`checked on <time datetime="${CHECKED[slug]}">${LONG_DATE[CHECKED[slug]]}</time>`));
  });

  test(`${path} names no rival price outside a sentence that cites the rival's pricing page`, async () => {
    const text = visibleText((await renderPublic(path)).html);
    const priced = sentences(text).filter((sentence) => /\$\d/.test(sentence));
    if (UNPRICED.has(slug)) {
      assert.deepEqual(priced, [], "a price we could not check on the rival's own page is never quoted");
      assert.match(page.costs, /See its pricing page for current prices\.$/);
    } else assert.ok(priced.length > 0);
    for (const sentence of priced) assert.match(sentence, /pricing page/, sentence);
    for (const item of [page.summary, ...page.theyWin, ...page.weWin, page.bestFor, ...page.whySwitch]) {
      assert.doesNotMatch(item, /\$\d/, item);
    }
  });

  test(`${path} is in the sitemap, llms.txt and the comparisons index`, async () => {
    assert.ok(ROOT_PUBLIC_PATHS.includes(path));
    assert.ok((await renderPublic("/sitemap.xml")).html.includes(`<loc>https://seofixkit.com${path}</loc>`));
    assert.ok((await renderPublic("/llms.txt")).html.includes(`${path})`));
    assert.ok((await renderPublic("/vs")).html.includes(`href="https://seofixkit.com${path}"`));
  });

  test(`${path} is indexable and not a thin page`, async () => {
    const { headers, html } = await renderPublic(path);
    assert.equal(headers.get("x-robots-tag"), null);
    assert.doesNotMatch(html, /<meta name="robots" content="[^"]*noindex/);
    assert.ok(!THIN_PATHS.includes(path));
    assert.match(html, new RegExp(`<link rel="canonical" href="https://seofixkit.com${path}"`));
  });
}

test("comparisons with dated sources show our plan prices only when Dodo answers", async () => {
  const offline = visibleText((await renderPublic("/vs/alli-ai", DODO)).html);
  assert.match(offline, /both prices are on the pricing page and at checkout/);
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
    const text = visibleText((await renderPublic("/vs/search-atlas-otto", env)).html);
    assert.match(
      text,
      /Agency Workspace is \$249\/mo for up to 25 client sites and 10 team seats, and Pro is \$99\/mo/
    );
  } finally {
    globalThis.fetch = original;
  }
});

test("comparisons without dated sources keep their general source line and no costs section", async () => {
  const html = (await renderPublic("/vs/screaming-frog")).html;
  assert.match(
    html,
    /come from <a href="https:\/\/www\.screamingfrog\.co\.uk\/seo-spider\/" rel="nofollow noopener">its own site<\/a> as of December 2026/
  );
  assert.doesNotMatch(html, /What each costs/);
});
