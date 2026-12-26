import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import test from "node:test";
import { FEATURE_PAGES, FEATURE_PATHS } from "../worker/routes/pages/features.js";
import { ROOT_PUBLIC_PATHS } from "../shared/root-sitemap.js";
import { THIN_PATHS } from "../shared/thin-pages.js";
import { SITE_FOOTER, SITE_NAV } from "../shared/site-nav.js";
import { EARLY_BIRD } from "../shared/early-bird.js";
import { FIX_PACK_RERUN_SENTENCE, OFFER_KEYS, PAID_MONITOR_LIMIT, PLAN_LIST_PRICES } from "../shared/offers.js";
import { AUTOPILOT_MAX_CHANGES, AUTOPILOT_PER_PAGE } from "../shared/autopilot.js";
import { COMPARISONS } from "../shared/acquisition-pages.js";
import { checkoutMessage } from "../src/lib/labels.js";
import { longDate } from "../src/lib/look-date.js";
import { AI_VISIBILITY_OFFERS } from "../worker/lib/ai-visibility.js";
import { renderPublic, visibleText } from "./support/public-site.mjs";

const NEW = { headers: { cookie: "sfk_look=new" } };
const DODO = {
  DODO_SEOFIXKIT_PRODUCT_FIX_PACK_ID: "pdt_fix",
  DODO_SEOFIXKIT_PRODUCT_MONITORING_ID: "pdt_pro",
  DODO_SEOFIXKIT_PRODUCT_AGENCY_ID: "pdt_agency",
  DODO_SEOFIXKIT_API_KEY: "key",
  DODO_SEOFIXKIT_ENVIRONMENT: "test"
};
const text = (html) => visibleText(html).replace(/’/g, "'");
const imageSize = (file) => {
  const bytes = readFileSync(file);
  assert.equal(bytes.toString("ascii", 8, 12), "WEBP", file);
  const chunk = bytes.toString("ascii", 12, 16);
  if (chunk === "VP8X") return { width: 1 + bytes.readUIntLE(24, 3), height: 1 + bytes.readUIntLE(27, 3) };
  if (chunk === "VP8L") {
    const bits = bytes.readUInt32LE(21);
    return { width: (bits & 0x3fff) + 1, height: ((bits >> 14) & 0x3fff) + 1 };
  }
  return { width: bytes.readUInt16LE(26) & 0x3fff, height: bytes.readUInt16LE(28) & 0x3fff };
};

test("there is one feature page per job and an index, all in the sitemap and none of them thin", () => {
  assert.deepEqual(
    FEATURE_PAGES.map((page) => page.slug),
    ["ai-answer-tracking", "fix-pack", "autopilot", "link-outreach"]
  );
  for (const path of FEATURE_PATHS) {
    assert.ok(ROOT_PUBLIC_PATHS.includes(path), path);
    assert.ok(!THIN_PATHS.includes(path), path);
  }
});

for (const path of FEATURE_PATHS) {
  test(`${path} renders in both looks with one main action, and is indexable`, async () => {
    for (const init of [{}, NEW]) {
      const { status, headers, html } = await renderPublic(path, {}, init);
      assert.equal(status, 200);
      assert.equal(headers.get("x-robots-tag"), null);
      assert.match(html, new RegExp(`<link rel="canonical" href="https://seofixkit.com${path}"`));
      const hero = html.match(/<section class="hero[^"]*"[\s\S]*?<\/section>/)?.[0] || "";
      assert.equal((hero.match(/class="btn btn-primary/g) || []).length, 1, "one primary action in the hero");
      assert.equal((hero.match(/class="btn btn-secondary/g) || []).length, 0, "and nothing competing with it");
    }
    assert.match((await renderPublic(path, {}, NEW)).html, /<html data-look="new" data-look-final/);
  });
}

for (const page of FEATURE_PAGES) {
  const path = `/features/${page.slug}`;

  test(`${path} shows a real screenshot with its size set, then what it does, its limits, who it is for and the cost`, async () => {
    const { html } = await renderPublic(path);
    const phone = page.shot.src.replace(/\.webp$/, "-phone.webp");
    const small = page.shot.src.replace(/\.webp$/, "-small.webp");
    for (const [src, size] of [
      [page.shot.src, { width: page.shot.width, height: page.shot.height }],
      [phone, page.shot.phone],
      [small, page.shot.small],
      [page.shot.src.replace(/\.webp$/, "-card.webp"), { width: 716, height: 537 }],
      [page.shot.src.replace(/\.webp$/, "-card-phone.webp"), { width: 560, height: 420 }]
    ]) {
      const file = new URL(`../public${src}`, import.meta.url);
      assert.ok(existsSync(file), src);
      assert.ok(readFileSync(file).length < 60_000, `${src} stays small`);
      assert.deepEqual(imageSize(file), size, src);
    }
    for (const [src, size] of [
      [page.shot.src.replace(/\.webp$/, "-2x.webp"), { width: page.shot.width * 2, height: page.shot.height * 2 }],
      [page.shot.src.replace(/\.webp$/, "-card-2x.webp"), { width: 1074, height: 806 }]
    ]) {
      const file = new URL(`../public${src}`, import.meta.url);
      assert.ok(readFileSync(file).length < 60_000, `${src} stays small`);
      assert.deepEqual(imageSize(file), size, src);
    }
    assert.ok(
      html.includes(`srcset="${page.shot.src} 1x, ${page.shot.src.replace(/\.webp$/, "-2x.webp")} 2x"`),
      "a sharp screen gets the double-size capture"
    );
    assert.ok(
      html.includes(
        `<source media="(max-width: 900px)" srcset="${phone}" width="${page.shot.phone.width}" height="${page.shot.phone.height}" />`
      ),
      "phones get their own crop"
    );
    assert.ok(
      html.includes(
        `<img src="${page.shot.src}" width="${page.shot.width}" height="${page.shot.height}" alt="${page.shot.alt}"`
      ),
      "the image carries its width and height"
    );
    assert.ok(
      html.includes(
        `<source media="(max-width: 374px)" srcset="${small}" width="${page.shot.small.width}" height="${page.shot.small.height}" />`
      ),
      "narrow phones get a narrower crop"
    );
    assert.match(html, /fernwaysupply\.example, a made-up outdoor shop/);
    const headings = [...html.matchAll(/<h2>([^<]+)<\/h2>/g)].map((match) => match[1]);
    for (const heading of ["What it does", "Its limits", "Who it is for", "What it costs"])
      assert.ok(headings.includes(heading), heading);
  });
}

test("prices on feature pages are the plan prices Dodo lists, and the Fix Pack early bird names its end date", async () => {
  const offline = text((await renderPublic("/features/fix-pack")).html);
  assert.match(offline, /The price is on the pricing page and at checkout\./);
  assert.doesNotMatch(offline, /\$\d/);
  const original = globalThis.fetch;
  globalThis.fetch = async (input) => {
    const url = String(input instanceof Request ? input.url : input);
    if (url.endsWith("/products/pdt_fix"))
      return Response.json({ price: { type: "one_time_price", price: EARLY_BIRD.price * 100, currency: "USD" } });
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
    const launch = new Date(Date.now() - 5 * 86_400_000).toISOString().slice(0, 10);
    const env = { ...DODO, SEOFIXKIT_LAUNCH_DATE: launch };
    const fixPack = text((await renderPublic("/features/fix-pack", env)).html);
    assert.match(fixPack, /A Fix Pack is \$99 per report until \d{1,2} [A-Z][a-z]{2} \d{4}, then \$299\./);
    const autopilot = text((await renderPublic("/features/autopilot", env)).html);
    assert.match(autopilot, /Pro is \$99\/mo for up to 5 monitored sites\. Agency Workspace is \$249\/mo/);
  } finally {
    globalThis.fetch = original;
  }
});

test("feature limits come from the code that enforces them", async () => {
  const autopilot = text((await renderPublic("/features/autopilot")).html);
  assert.ok(autopilot.includes(`At most ${AUTOPILOT_PER_PAGE} changes a page and ${AUTOPILOT_MAX_CHANGES} a run.`));
  const tracking = text((await renderPublic("/features/ai-answer-tracking")).html);
  assert.ok(
    tracking.includes(
      `AI answers are tracked for up to ${AI_VISIBILITY_OFFERS.proof_monitoring} sites on Pro and ${AI_VISIBILITY_OFFERS.agency_workspace} on Agency Workspace. That is separate from the ${PAID_MONITOR_LIMIT} sites Pro audits every week.`
    )
  );
  assert.ok(
    tracking.includes(
      `Pro audits up to ${PAID_MONITOR_LIMIT} sites every week and tracks AI answers for ${AI_VISIBILITY_OFFERS.proof_monitoring} of them.`
    ),
    "the cost names both Pro limits so they read as one plan, not a conflict"
  );
  assert.doesNotMatch(tracking, /Pro covers up to \d+ monitored sites/);
});

test("AI answer tracking names only the engines that are switched on", async () => {
  const off = text((await renderPublic("/features/ai-answer-tracking")).html);
  assert.match(off, /No answer engine is switched on yet/);
  assert.doesNotMatch(off, /ChatGPT|Perplexity|Gemini/);
  const on = text(
    (await renderPublic("/features/ai-answer-tracking", { AI_VISIBILITY_ANTHROPIC_API_KEY: "key" })).html
  );
  assert.match(on, /today that is Claude\./);
});

test("link outreach offers mailbox sending only when a mailbox provider is set up", async () => {
  const off = text((await renderPublic("/features/link-outreach")).html);
  assert.doesNotMatch(off, /Gmail|Outlook/);
  assert.match(off, /Nothing is sent for you/);
  const env = { GOOGLE_OAUTH_CLIENT_ID: "id", GOOGLE_OAUTH_CLIENT_SECRET: "secret", GOOGLE_TOKEN_KEY: "a".repeat(64) };
  const on = text((await renderPublic("/features/link-outreach", env)).html);
  assert.match(on, /Sends from your own Gmail or Outlook/);
});

test("an unknown feature is not found", async () => {
  assert.equal((await renderPublic("/features/nothing-here")).status, 404);
});

test("the Product menu and the footer link to the feature pages", async () => {
  const product = SITE_NAV.find((entry) => entry.id === "product");
  assert.ok(product?.items?.some((item) => item.href === "/features"));
  for (const page of FEATURE_PAGES)
    assert.ok(
      product?.items?.some((item) => item.href === `/features/${page.slug}`),
      page.slug
    );
  for (const page of FEATURE_PAGES) {
    const own = (await renderPublic(`/features/${page.slug}`)).html;
    assert.match(own, new RegExp(`/features/${page.slug}" aria-current="page"><strong>`), page.slug);
  }
  assert.ok(SITE_FOOTER.find((column) => column.title === "Product")?.links.some((link) => link.href === "/features"));
  const { html } = await renderPublic("/features");
  for (const page of FEATURE_PAGES) assert.ok(html.includes(`href="https://seofixkit.com/features/${page.slug}"`));
});

test("each comparison's which-to-pick panel gives each tool its own whole sentence, even when a name has a dot", async () => {
  for (const comparison of COMPARISONS) {
    const { html } = await renderPublic(`/vs/${comparison.slug}`, {}, NEW);
    const picks = [...html.matchAll(/<li class="art-pick[^"]*">[\s\S]*?<p>([\s\S]*?)<\/p><\/li>/g)].map((match) =>
      text(match[1]).trim()
    );
    assert.equal(picks.length, 2, comparison.slug);
    assert.match(picks[0], /^(Choose|Pick|Use) (?!SEO Fix Kit)[\s\S]+\.$/, comparison.slug);
    assert.match(picks[1], /^(Choose|Pick|Use) SEO Fix Kit [\s\S]+\.$/, comparison.slug);
    assert.ok(text(comparison.bestFor).startsWith(`${picks[0]} ${picks[1]}`), comparison.slug);
  }
});

test("every page that describes the Fix Pack rerun says the same thing about it", async () => {
  for (const path of [
    "/pricing",
    "/features/fix-pack",
    "/small-business-seo-audit",
    "/shopify-seo-audit",
    "/llms.txt",
    "/llms-full.txt"
  ]) {
    const { html } = await renderPublic(path);
    assert.doesNotMatch(
      text(html),
      /one rerun after|plus one rerun|rerun after your fixes ship|every few days for 30 days/i,
      path
    );
    if (path !== "/pricing") assert.ok(html.includes(FIX_PACK_RERUN_SENTENCE), path);
  }
  assert.ok(checkoutMessage("paid", false).includes(FIX_PACK_RERUN_SENTENCE));
  assert.doesNotMatch(checkoutMessage("paid", false), /every 3 days/);
});

test("a full date spells the month out and keeps the year", () => {
  assert.equal(longDate("2026-12-26T04:22:00Z"), "26 December 2026");
  assert.equal(longDate("nonsense"), "");
});
