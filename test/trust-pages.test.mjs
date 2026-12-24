import assert from "node:assert/strict";
import test from "node:test";
import { CHANGELOG } from "../shared/acquisition-pages.js";
import { SITE_FOOTER } from "../shared/site-nav.js";
import { ROOT_PUBLIC_PATHS, ROOT_UNDATED_PATHS } from "../shared/root-sitemap.js";
import { statusPage } from "../worker/routes/status.js";
import { ORIGIN, renderPublic, renderSitemapPages, visibleText } from "./support/public-site.mjs";

const REFERRALS_ON = {
  SEOFIXKIT_REFERRALS: "true",
  DODO_SEOFIXKIT_API_KEY: "key",
  DODO_SEOFIXKIT_ENVIRONMENT: "test_mode",
  DODO_SEOFIXKIT_PRODUCT_FIX_PACK_ID: "pdt_fix"
};

const hangingDb = () => {
  const statement = {
    bind: () => statement,
    first: () => new Promise(() => {}),
    all: () => new Promise(() => {}),
    run: () => new Promise(() => {})
  };
  return { prepare: () => statement, batch: () => new Promise(() => {}) };
};

const links = (html) =>
  [...html.matchAll(/href="([^"]+)"/g)]
    .map(([, href]) => href.replace(ORIGIN, ""))
    .filter((href) => href.startsWith("/"))
    .map((href) => href.split("#")[0].split("?")[0]);

test("the status page loads, and says so, when the database doesn't answer", async () => {
  const started = Date.now();
  const page = await renderPublic("/status", { WAITLIST_DB: hangingDb() });
  assert.ok(Date.now() - started < 4000, `answered in ${Date.now() - started} ms`);
  assert.equal(page.status, 200);
  const text = visibleText(page.html);
  assert.match(text, /Page checks and site audits .* Not working/);
  assert.match(text, /Website and API Serving this page\. Working/);
  const json = await renderPublic("/api/status", { WAITLIST_DB: hangingDb() });
  assert.equal(json.status, 200);
});

test("the status page still renders when the live check itself throws", async () => {
  const broken = new Proxy(
    {},
    {
      get(_, key) {
        throw new Error(`env.${String(key)} is unreadable`);
      }
    }
  );
  const html = await statusPage(ORIGIN, broken);
  const text = visibleText(html);
  assert.match(text, /The live check didn’t finish/);
  assert.match(text, /Website and API Serving this page\. Working/);
  assert.match(html, /<link rel="canonical" href="https:\/\/seofixkit\.com\/status" \/>/);
});

test("the roadmap shows what the product says is next, even before the team adds items", async () => {
  const page = await renderPublic("/roadmap");
  assert.equal(page.status, 200);
  const text = visibleText(page.html);
  assert.doesNotMatch(text, /Nothing is being built right now|Nothing planned is listed yet|Shipped items appear here/);
  for (const column of ["planned", "in_progress", "shipped"]) {
    const section = page.html.match(new RegExp(`id="roadmap-${column}">[\\s\\S]*?</section>`))[0];
    assert.match(section, /<li class="roadmap-item">/, `${column} has items`);
  }
  assert.doesNotMatch(page.html, /<button class="roadmap-vote|\/vote"/, "product items can't be voted on");
  assert.match(page.html, new RegExp(`href="${ORIGIN}/changelog#${CHANGELOG[0].date}"`));
  const changelog = await renderPublic("/changelog");
  assert.match(changelog.html, new RegExp(`id="${CHANGELOG[0].date}"`));
  for (const href of new Set(links(page.html).filter((href) => href.startsWith("/integrations/")))) {
    assert.equal((await renderPublic(href)).status, 200, href);
  }
  assert.match(text, /Wix integration .*waiting for its Wix App Market listing/);
});

test("the referrals article stays reachable but unlisted until referrals open", async () => {
  const off = await renderPublic("/docs/referrals");
  assert.equal(off.status, 200);
  assert.equal(off.headers.get("x-robots-tag"), "noindex, follow");
  for (const path of ["/docs", "/docs/plans"]) {
    assert.ok(!links((await renderPublic(path)).html).includes("/docs/referrals"), `${path} doesn't link it`);
  }
  assert.doesNotMatch((await renderPublic("/sitemap.xml")).html, /\/docs\/referrals</);

  const on = await renderPublic("/docs/referrals", REFERRALS_ON);
  assert.equal(on.headers.get("x-robots-tag"), null);
  assert.ok(links((await renderPublic("/docs", REFERRALS_ON)).html).includes("/docs/referrals"));
  assert.match((await renderPublic("/sitemap.xml", REFERRALS_ON)).html, /\/docs\/referrals</);
});

test("the footer keeps to core pages, and pages it no longer lists are linked from elsewhere", async () => {
  const footer = SITE_FOOTER.flatMap((column) => column.links.map((link) => link.href));
  assert.ok(footer.length <= 32, `${footer.length} footer links`);
  assert.equal(new Set(footer).size, footer.length);
  for (const href of footer) assert.ok(ROOT_PUBLIC_PATHS.includes(href) || ROOT_UNDATED_PATHS.includes(href), href);
  for (const href of ["/roadmap", "/press", "/glossary", "/templates", "/ai-prompts", "/seo-myths"])
    assert.ok(footer.includes(href), `${href} is in the footer`);

  const pages = await renderSitemapPages();
  const linkedOutsideFooter = new Set();
  for (const { html } of pages.values()) {
    for (const href of links(html.replace(/<footer\b[\s\S]*<\/footer>/, ""))) linkedOutsideFooter.add(href);
  }
  const dropped = [
    "/wordpress-seo-audit",
    "/webflow-seo-audit",
    "/tools/meta-tags",
    "/tools/schema",
    "/tools/robots-txt",
    "/tools/serp-preview"
  ];
  for (const path of dropped) {
    assert.ok(!footer.includes(path));
    assert.ok(linkedOutsideFooter.has(path), `${path} is still linked from a page`);
  }
});
