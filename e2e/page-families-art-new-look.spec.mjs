import { expect, test } from "./fixtures.mjs";

const PHONE = { hasTouch: true, isMobile: true, viewport: { width: 390, height: 844 } };
const DESK = { viewport: { width: 1440, height: 900 } };

async function newLook(browser, baseURL, options) {
  const context = await browser.newContext({ baseURL, reducedMotion: "reduce", ...options });
  await context.addCookies([{ name: "sfk_look", value: "new", url: baseURL }]);
  return { context, page: await context.newPage() };
}

test.skip(({ isMobile }) => isMobile, "each test sets its own screen, so one project is enough");

const FAMILIES = {
  "free tools": ["/tools", "/tools/redirect-checker"],
  "issue pages": ["/issues", "/issues/broken-links"],
  "glossary terms": ["/glossary", "/glossary/canonical-tag"],
  comparisons: ["/vs", "/vs/screaming-frog"],
  "use cases": ["/shopify-seo-audit", "/wordpress-seo-audit"],
  integrations: ["/integrations", "/integrations/microsoft-clarity"],
  templates: ["/templates", "/templates/technical-seo-checklist"],
  "docs home": ["/docs"],
  "blog index": ["/blog"],
  changelog: ["/changelog"],
  "company pages": ["/about", "/press", "/security", "/accessibility"],
  "pricing and proof": ["/pricing", "/proof"]
};

const pictureOf = (page) =>
  page.locator("main [data-hero-art]").evaluateAll((nodes) =>
    nodes.map((node) => {
      const box = node.getBoundingClientRect();
      const h1 = document.querySelector("main h1").getBoundingClientRect();
      return {
        top: box.top + window.scrollY,
        height: box.height,
        width: box.width,
        h1Bottom: h1.bottom + window.scrollY,
        h1Right: h1.right,
        left: box.left,
        labelled:
          node.getAttribute("aria-hidden") === "true" ||
          (node.getAttribute("role") === "img" && (node.getAttribute("aria-label") || "").length > 20),
        focusable: node.querySelectorAll("a, button, input, select, textarea, [tabindex]").length
      };
    })
  );

test("each page family opens with one labelled picture of product output, under the heading and short on phones", async ({
  browser,
  baseURL
}) => {
  const { context, page } = await newLook(browser, baseURL, PHONE);
  for (const [family, paths] of Object.entries(FAMILIES)) {
    for (const path of paths) {
      await page.goto(path);
      const pictures = await pictureOf(page);
      expect(pictures, `${family} ${path}`).toHaveLength(1);
      const [picture] = pictures;
      expect(picture.labelled, `${family} ${path}`).toBe(true);
      expect(picture.focusable, `${family} ${path}`).toBe(0);
      expect(picture.height, `${family} ${path}`).toBeGreaterThan(40);
      expect(picture.top, `${family} ${path}`).toBeGreaterThanOrEqual(picture.h1Bottom);
      expect(picture.height, `${family} ${path}`).toBeLessThanOrEqual(844 * 0.36);
    }
  }
  await context.close();
});

test("at 1440px the family picture sits beside the headline, inside the page column", async ({ browser, baseURL }) => {
  const { context, page } = await newLook(browser, baseURL, DESK);
  for (const path of [
    "/issues/broken-links",
    "/vs/screaming-frog",
    "/shopify-seo-audit",
    "/pricing",
    "/proof",
    "/docs"
  ]) {
    await page.goto(path);
    const [picture] = await pictureOf(page);
    expect(picture.left, path).toBeGreaterThan(picture.h1Right - 1);
    expect(picture.top, path).toBeLessThan(picture.h1Bottom);
    expect(picture.width, path).toBeGreaterThan(360);
    expect(await page.evaluate(() => document.documentElement.scrollWidth), path).toBeLessThanOrEqual(1440);
  }
  await context.close();
});

const LONG_PAGES = [
  "/tools/redirect-checker",
  "/tools",
  "/issues",
  "/glossary",
  "/vs",
  "/vs/screaming-frog",
  "/shopify-seo-audit",
  "/integrations/microsoft-clarity",
  "/templates/technical-seo-checklist",
  "/docs",
  "/blog",
  "/changelog",
  "/about",
  "/security",
  "/pricing",
  "/proof"
];

test("each long page carries one layered band: its focal content on a tinted well or on navy", async ({
  browser,
  baseURL
}) => {
  const { context, page } = await newLook(browser, baseURL, DESK);
  for (const path of LONG_PAGES) {
    await page.goto(path);
    const bands = page.locator("main [data-band]");
    await expect(bands, path).toHaveCount(1);
    await expect(bands, path).toBeVisible();
    const look = await bands.evaluate((node) => ({
      fill: getComputedStyle(node).backgroundColor,
      cards: [...node.querySelectorAll("*")].filter(
        (child) =>
          getComputedStyle(child).backgroundColor === "rgb(255, 255, 255)" && child.getBoundingClientRect().height > 30
      ).length,
      height: node.getBoundingClientRect().height
    }));
    expect(["rgb(245, 247, 250)", "rgb(15, 27, 45)"], path).toContain(look.fill);
    expect(look.cards, `${path} holds white cards`).toBeGreaterThan(0);
    expect(look.height, path).toBeGreaterThan(120);
  }
  await context.close();
});

const ONE_PER_FAMILY = [
  "/tools/redirect-checker",
  "/issues/broken-links",
  "/glossary/canonical-tag",
  "/vs/screaming-frog",
  "/shopify-seo-audit",
  "/integrations/microsoft-clarity",
  "/templates/technical-seo-checklist",
  "/docs",
  "/blog",
  "/changelog",
  "/about",
  "/pricing",
  "/proof"
];

test("closing calls to action differ across page families in words and form", async ({ browser, baseURL }) => {
  const { context, page } = await newLook(browser, baseURL, DESK);
  const endings = [];
  for (const path of ONE_PER_FAMILY) {
    await page.goto(path);
    const end = page.locator("main :is(.site-cta, .site-end)").last();
    await expect(end, path).toBeVisible();
    const heading = (await end.locator("h2").textContent()).trim();
    expect(heading, path).not.toBe("See what’s wrong with your site.");
    const form = await end.evaluate(
      (node) => node.dataset.end || (node.classList.contains("site-end") ? "end" : "band")
    );
    const fill = await end.evaluate((node) => getComputedStyle(node).backgroundColor);
    endings.push({ path, heading, form, fill });
    const links = await end.locator("a[href]").evaluateAll((nodes) => nodes.map((node) => new URL(node.href).pathname));
    for (const href of links) expect((await page.request.get(href)).status(), `${path} → ${href}`).toBe(200);
  }
  expect(new Set(endings.map((end) => end.heading)).size).toBeGreaterThanOrEqual(ONE_PER_FAMILY.length - 2);
  expect(new Set(endings.map((end) => end.form)).size).toBeGreaterThanOrEqual(4);
  expect(new Set(endings.map((end) => end.fill)).size).toBeGreaterThanOrEqual(3);
  await page.goto("/tools/redirect-checker");
  await page.getByLabel("Page address").fill("example.com/about");
  await page.getByRole("button", { name: "Check this page" }).click();
  await expect(page).toHaveURL(/\/check\?url=example\.com%2Fabout/);
  await context.close();
});

test("no page family scrolls sideways on a 320px phone", async ({ browser, baseURL }) => {
  const { context, page } = await newLook(browser, baseURL, { ...PHONE, viewport: { width: 320, height: 700 } });
  for (const path of [...new Set([...Object.values(FAMILIES).flat(), ...LONG_PAGES])]) {
    await page.goto(path);
    const widths = await page.evaluate(() => ({
      page: document.documentElement.scrollWidth,
      art: Math.max(
        0,
        ...[...document.querySelectorAll("main [data-hero-art] *")].map((node) => node.getBoundingClientRect().right)
      )
    }));
    expect(widths.page, path).toBeLessThanOrEqual(320);
    expect(widths.art, path).toBeLessThanOrEqual(320);
  }
  await context.close();
});
