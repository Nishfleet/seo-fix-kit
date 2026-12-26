import { expect, test } from "./fixtures.mjs";

const DESK = { viewport: { width: 1440, height: 900 } };
const phone = (width, height) => ({ hasTouch: true, isMobile: true, viewport: { width, height } });
const screen = (width, height) => (width <= 430 ? phone(width, height) : { viewport: { width, height } });

async function newLook(browser, baseURL, options) {
  const context = await browser.newContext({ baseURL, reducedMotion: "reduce", ...options });
  await context.addCookies([{ name: "sfk_look", value: "new", url: baseURL }]);
  return { context, page: await context.newPage() };
}

test.skip(({ isMobile }) => isMobile, "each test sets its own screen, so one project is enough");

const LIVE_TOOLS = [
  "/tools/redirect-checker",
  "/tools/http-header-checker",
  "/tools/indexability-checker",
  "/tools/ai-crawler-checker",
  "/tools/structured-data-validator",
  "/tools/core-web-vitals"
];

const sitemapPaths = async (page) => {
  const locs = async (path) =>
    [...(await (await page.request.get(path)).text()).matchAll(/<loc>([^<]+)<\/loc>/g)].map(
      (match) => new URL(match[1]).pathname
    );
  const top = await locs("/sitemap.xml");
  const nested = await Promise.all(top.filter((path) => path.endsWith(".xml")).map(locs));
  return [...top.filter((path) => !path.endsWith(".xml")), ...nested.flat()];
};

const repeatOf = (page) =>
  page.evaluate(() => {
    const art = document.querySelector("main [data-hero-art]");
    if (!art) return null;
    const ignored = new Set(
      "the and for with you your are was has not one per this that from its all any our can will into than then them they what when who how out off but also each".split(
        " "
      )
    );
    const words = (text) =>
      new Set(
        (text.toLowerCase().match(/[a-z0-9]+/g) || []).filter(
          (word) => (word.length > 2 || /\d/.test(word)) && !ignored.has(word)
        )
      );
    const subject = words(document.querySelector("main h1").textContent);
    const shown = art.cloneNode(true);
    shown.querySelectorAll(".art-note").forEach((note) => note.remove());
    const own = [...words(shown.textContent)].filter((word) => !subject.has(word));
    let next = art.closest("section").nextElementSibling;
    while (next && next.innerText.trim().split(/\s+/).length < 15) next = next.nextElementSibling;
    const below = words(next ? next.innerText : "");
    const shared = own.filter((word) => below.has(word));
    return { share: own.length ? shared.length / own.length : 0, shared: shared.join(" ") };
  });

test("no hero picture repeats the block right below it", async ({ browser, baseURL }) => {
  test.setTimeout(240_000);
  const { context, page } = await newLook(browser, baseURL, DESK);
  const paths = await sitemapPaths(page);
  expect(paths.length).toBeGreaterThan(100);
  let pictures = 0;
  for (const path of paths) {
    await page.goto(path);
    const repeat = await repeatOf(page);
    if (!repeat) continue;
    pictures += 1;
    expect(repeat.share, `${path} repeats: ${repeat.shared}`).toBeLessThan(0.5);
  }
  expect(pictures).toBeGreaterThan(40);
  await context.close();
});

const FOCAL_FIRST = [
  ["/blog", "main .post-grid"],
  ["/proof", "main .score-steps"],
  ["/checks", "main .check-totals"],
  ["/methodology", "main .loop-band"],
  ["/docs", "main .help-search"],
  ["/seo-myths", "main .hero-panel"],
  ["/vs", "main .compare-blocks"],
  ["/templates/technical-seo-checklist", "main .hero-panel"]
];

test("pages whose focal block sits right under the hero open with that block, not a picture of it", async ({
  browser,
  baseURL
}) => {
  for (const options of [DESK, phone(390, 844)]) {
    const { context, page } = await newLook(browser, baseURL, options);
    for (const [path, focal] of FOCAL_FIRST) {
      await page.goto(path);
      await expect(page.locator("main [data-hero-art]"), path).toHaveCount(0);
      const order = await page.evaluate((selector) => {
        const hero = document.querySelector("main > section.hero, main > section.enter");
        const block = document.querySelector(selector);
        return {
          heroBottom: hero.getBoundingClientRect().bottom + window.scrollY,
          top: block.getBoundingClientRect().top + window.scrollY
        };
      }, focal);
      expect(order.top - order.heroBottom, `${path} at ${options.viewport.width}px`).toBeLessThan(160);
      expect(order.top, `${path} at ${options.viewport.width}px`).toBeLessThan(options.viewport.height + 200);
    }
    await context.close();
  }
});

const bottomOf = async (locator) => {
  const box = await locator.boundingBox();
  return box.y + box.height;
};

test("on phones each live tool shows its address field and Check button in the first screen, with the picture after them", async ({
  browser,
  baseURL
}) => {
  for (const [width, height] of [
    [390, 844],
    [320, 568]
  ]) {
    const { context, page } = await newLook(browser, baseURL, phone(width, height));
    for (const path of LIVE_TOOLS) {
      await page.goto(path);
      const field = page.locator("main .tool-form input").first();
      const run = page.locator("main [data-tool-run]");
      await expect(field, path).toBeVisible();
      expect(await bottomOf(field), `${path} at ${width}x${height}`).toBeLessThanOrEqual(height);
      expect(await bottomOf(run), `${path} at ${width}x${height}`).toBeLessThanOrEqual(height);
      const art = page.locator("main [data-hero-art]");
      await expect(art, path).toBeVisible();
      expect((await art.boundingBox()).y, path).toBeGreaterThanOrEqual(
        await bottomOf(page.locator("main .tool-workspace"))
      );
    }
    await context.close();
  }
  const { context, page } = await newLook(browser, baseURL, DESK);
  await page.goto(LIVE_TOOLS[0]);
  const beside = await page.evaluate(() => ({
    h1: document.querySelector("main h1").getBoundingClientRect(),
    art: document.querySelector("main [data-hero-art]").getBoundingClientRect()
  }));
  expect(beside.art.left).toBeGreaterThan(beside.h1.right - 1);
  await context.close();
});

test("pricing shows its sign-up button in the first screen from small phones to tablets, with the plans before the picture", async ({
  browser,
  baseURL
}) => {
  for (const [width, height] of [
    [320, 640],
    [390, 760],
    [820, 1180]
  ]) {
    const { context, page } = await newLook(browser, baseURL, screen(width, height));
    await page.goto("/pricing");
    const signUp = page.locator("main .plans").getByRole("link", { name: /Audit your site free/ });
    await expect(signUp).toBeVisible();
    expect(await bottomOf(signUp), `${width}x${height}`).toBeLessThanOrEqual(height);
    const order = await page.evaluate(() => ({
      plans: document.querySelector("main .plans").getBoundingClientRect().top,
      lead: document.querySelector("main .lead").getBoundingClientRect().top,
      art: document.querySelector("main [data-hero-art]").getBoundingClientRect().top
    }));
    expect(order.art, `${width}x${height}`).toBeGreaterThan(order.plans);
    await expect(page.locator("main .lead"), "the lead is kept, after the plans if need be").toBeVisible();
    await context.close();
  }
});

const COMPARISON_PAGES = ["/vs", "/vs/ahrefs-webmaster-tools", "/vs/screaming-frog", "/best-seo-tools-for-agencies"];

test("comparison pages and the agency tools list offer one primary action in the hero, in the first screen on phones", async ({
  browser,
  baseURL
}) => {
  for (const [width, height] of [
    [390, 844],
    [1440, 900]
  ]) {
    const { context, page } = await newLook(browser, baseURL, screen(width, height));
    for (const path of COMPARISON_PAGES) {
      await page.goto(path);
      const hero = page.locator("main > section.hero, main > section.enter").first();
      const primary = hero.locator(".btn-primary");
      await expect(primary, path).toHaveCount(1);
      await expect(primary, path).toHaveText(/Check a page free/);
      expect(await bottomOf(primary), `${path} at ${width}px`).toBeLessThanOrEqual(height);
      expect(new URL(await primary.evaluate((node) => node.href)).pathname, path).toBe("/check");
    }
    await context.close();
  }
  const { context, page } = await newLook(browser, baseURL, phone(390, 844));
  await page.goto("/vs/screaming-frog");
  await page.locator("main .hero-actions .btn-primary").click();
  await expect(page).toHaveURL(/\/check$/);
  await context.close();
});

const artText = (page) => page.locator("main [data-hero-art]").evaluate((node) => node.innerText.trim());

test("hero pictures follow their page's subject instead of repeating one picture across families", async ({
  browser,
  baseURL
}) => {
  const { context, page } = await newLook(browser, baseURL, DESK);
  const seen = new Map();
  const groups = {
    comparisons: ["/vs/ahrefs-webmaster-tools", "/vs/semrush-site-audit", "/vs/screaming-frog"],
    issues: ["/issues", "/issues/internal-links", "/issues/broken-links", "/issues/hreflang"],
    audiences: [
      "/shopify-seo-audit",
      "/small-business-seo-audit",
      "/wordpress-seo-audit",
      "/ai-answer-readiness",
      "/best-seo-tools-for-agencies"
    ],
    company: ["/about", "/press"]
  };
  for (const [group, paths] of Object.entries(groups))
    for (const path of paths) {
      await page.goto(path);
      const text = await artText(page);
      expect([...seen.values()], `${group} ${path}`).not.toContain(text);
      seen.set(path, text);
    }
  for (const path of groups.comparisons) {
    await page.goto(path);
    const rival = (await page.locator("main h1").textContent()).trim().replace(/^SEO\s+Fix\s+Kit\s+vs\s+/, "");
    expect(seen.get(path), path).toContain(rival);
  }
  expect(seen.get("/shopify-seo-audit")).toMatch(/Products[\s\S]*Collections/);
  expect(seen.get("/best-seo-tools-for-agencies")).toMatch(/client sites/);
  expect(seen.get("/issues/internal-links")).toMatch(/internal links/i);
  expect(seen.get("/press")).toMatch(/#0f7a56/);
  await page.goto("/press");
  await expect(page.locator("main [data-hero-art] img[src$='/brand/logo.svg']")).toBeVisible();
  await context.close();
});
