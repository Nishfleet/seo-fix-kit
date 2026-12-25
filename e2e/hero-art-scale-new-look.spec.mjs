import sharp from "sharp";
import { expect, test } from "./fixtures.mjs";

const PHONE = { hasTouch: true, isMobile: true, viewport: { width: 390, height: 844 } };
const SMALL = { hasTouch: true, isMobile: true, viewport: { width: 320, height: 700 } };
const DESK = { viewport: { width: 1440, height: 900 } };

async function newLook(browser, baseURL, options) {
  const context = await browser.newContext({ baseURL, reducedMotion: "reduce", ...options });
  await context.addCookies([{ name: "sfk_look", value: "new", url: baseURL }]);
  return { context, page: await context.newPage() };
}

test.skip(({ isMobile }) => isMobile, "each test sets its own screen, so one project is enough");

const REFERENCE = ["/methodology", "/seo-myths", "/agent-skills", "/ai-prompts", "/checks"];
const USE_CASES = ["/shopify-seo-audit", "/wordpress-seo-audit", "/ai-answer-readiness"];

const pictureOf = (page) =>
  page.locator("main [data-hero-art]").evaluateAll((nodes) =>
    nodes.map((node) => {
      const box = node.getBoundingClientRect();
      const h1 = document.querySelector("main h1").getBoundingClientRect();
      const inside = [...node.querySelectorAll("*")];
      return {
        width: box.width,
        height: box.height,
        top: box.top + window.scrollY,
        left: box.left,
        visible: box.height > 0,
        h1Right: h1.right,
        h1Bottom: h1.bottom + window.scrollY,
        role: node.getAttribute("role"),
        label: node.getAttribute("aria-label") || "",
        focusable: node.querySelectorAll("a, button, input, select, textarea, [tabindex]").length,
        smallest: Math.min(
          ...inside
            .filter((child) => child.getClientRects().length && /\S/.test(child.textContent))
            .map((child) => parseFloat(getComputedStyle(child).fontSize))
        ),
        clipped: inside
          .filter(
            (child) => child.getClientRects().length && child.childElementCount === 0 && /\S/.test(child.textContent)
          )
          .filter((child) => child.scrollWidth > child.clientWidth + 1)
          .map((child) => child.textContent.trim()),
        overhang: Math.max(0, ...inside.map((child) => child.getBoundingClientRect().right)) - window.innerWidth
      };
    })
  );

const visibleText = (page, selector) =>
  page
    .locator(selector)
    .evaluateAll((nodes) =>
      nodes.filter((node) => node.getClientRects().length).map((node) => node.textContent.trim())
    );

test("reference pages open with a compact labelled picture of real product output beside the headline", async ({
  browser,
  baseURL
}) => {
  const { context, page } = await newLook(browser, baseURL, DESK);
  for (const path of REFERENCE) {
    await page.goto(path);
    const pictures = await pictureOf(page);
    expect(pictures, path).toHaveLength(1);
    const [picture] = pictures;
    expect(picture.role, path).toBe("img");
    expect(picture.label.length, path).toBeGreaterThan(40);
    expect(picture.focusable, path).toBe(0);
    expect(picture.left, path).toBeGreaterThan(picture.h1Right - 1);
    expect(picture.top, path).toBeLessThan(picture.h1Bottom);
    expect(picture.width, path).toBeGreaterThan(320);
    expect(picture.width, path).toBeLessThanOrEqual(381);
    expect(picture.smallest, path).toBeGreaterThanOrEqual(13);
    expect(picture.clipped, path).toEqual([]);
  }
  await context.close();
});

test("the check catalogue picture adds up to the real count by severity and by area", async ({ browser, baseURL }) => {
  const { context, page } = await newLook(browser, baseURL, DESK);
  await page.goto("/checks");
  const art = page.locator("main [data-hero-art]");
  const total = Number((await art.locator(".art-head span").first().textContent()).match(/\d+/)[0]);
  const totals = await page.locator("main .check-totals strong").allTextContents();
  expect(String(total)).toBe(totals[0]);
  const severities = (await art.locator(".art-legend span").allTextContents()).map((text) => parseInt(text, 10));
  expect(severities.reduce((sum, count) => sum + count, 0)).toBe(total);
  const areas = (await art.locator(".art-areas b").allTextContents()).map(Number);
  expect(areas.reduce((sum, count) => sum + count, 0)).toBe(total);
  await context.close();
});

test("use-case pages set a wider picture on a full-bleed tinted field, while other families keep their own sizes", async ({
  browser,
  baseURL
}) => {
  const { context, page } = await newLook(browser, baseURL, DESK);
  for (const path of USE_CASES) {
    await page.goto(path);
    const [picture] = await pictureOf(page);
    expect(picture.width, path).toBeGreaterThan(480);
    const hero = page.locator("main > section.has-art");
    const box = await hero.boundingBox();
    const edge = await page.screenshot({ clip: { x: 4, y: box.y + box.height / 3, width: 2, height: 2 } });
    const { data } = await sharp(edge).raw().toBuffer({ resolveWithObject: true });
    const [red, green, blue] = data;
    expect(red + green + blue, `${path} field reaches the window edge`).toBeLessThan(255 * 3 - 12);
    expect(green, `${path} field is green-tinted, not navy`).toBeGreaterThan(red);
    expect(green, path).toBeGreaterThan(200);
    const navy = await page.evaluate(
      () =>
        [...document.querySelectorAll("main *")].filter(
          (node) =>
            getComputedStyle(node).backgroundColor === "rgb(15, 27, 45)" && node.getBoundingClientRect().height > 80
        ).length
    );
    expect(navy, `${path} keeps one navy surface at most`).toBeLessThanOrEqual(1);
    expect(await page.evaluate(() => document.documentElement.scrollWidth), path).toBeLessThanOrEqual(1440);
  }
  const widths = {};
  for (const path of ["/shopify-seo-audit", "/vs/screaming-frog", "/checks"]) {
    await page.goto(path);
    widths[path] = Math.round((await pictureOf(page))[0].width);
  }
  expect(new Set(Object.values(widths)).size, JSON.stringify(widths)).toBe(3);
  await page.goto("/vs/screaming-frog");
  const plain = await page
    .locator("main > section.has-art")
    .evaluate((node) => getComputedStyle(node).borderImageSource);
  expect(plain).toBe("none");
  await context.close();
});

test("on phones the reference pictures keep the main action in the first screen and show numbers that add up", async ({
  browser,
  baseURL
}) => {
  const { context, page } = await newLook(browser, baseURL, PHONE);
  for (const [path, action] of [
    ["/agent-skills", "main pre.code-block"],
    ["/ai-prompts", "main .prompt-copy"],
    ["/shopify-seo-audit", "main .hero-actions .btn-primary"],
    ["/wordpress-seo-audit", "main .hero-actions .btn-primary"]
  ]) {
    await page.goto(path);
    const box = await page.locator(action).first().boundingBox();
    expect(box.y + box.height, path).toBeLessThanOrEqual(844);
  }
  await page.goto("/methodology");
  const counts = (await visibleText(page, "main [data-hero-art] .art-legend span")).map((text) => parseInt(text, 10));
  const squares = await page
    .locator("main [data-hero-art] .art-map i")
    .evaluateAll((nodes) => nodes.filter((node) => node.getClientRects().length).length);
  expect(counts.reduce((sum, count) => sum + count, 0)).toBe(squares);
  expect(await visibleText(page, "main [data-hero-art] .art-note")).toEqual(["Example with made-up numbers"]);
  await page.goto("/checks");
  const head = Number(
    (await page.locator("main [data-hero-art] .art-head span").first().textContent()).match(/\d+/)[0]
  );
  const areas = (await visibleText(page, "main [data-hero-art] .art-areas b")).map(Number);
  expect(areas.reduce((sum, count) => sum + count, 0)).toBe(head);
  for (const path of ["/methodology", "/seo-myths", "/checks"]) {
    await page.goto(path);
    const [picture] = await pictureOf(page);
    expect(picture.visible, path).toBe(true);
    expect(picture.top, path).toBeGreaterThanOrEqual(picture.h1Bottom);
    expect(picture.height, path).toBeLessThanOrEqual(844 * 0.36);
  }
  await context.close();
});

test("no reference or use-case picture clips, scrolls sideways or drops under 13px on a 320px phone", async ({
  browser,
  baseURL
}) => {
  const { context, page } = await newLook(browser, baseURL, SMALL);
  for (const path of [...REFERENCE, ...USE_CASES]) {
    await page.goto(path);
    expect(await page.evaluate(() => document.documentElement.scrollWidth), path).toBeLessThanOrEqual(320);
    const [picture] = await pictureOf(page);
    if (!picture.visible) continue;
    expect(picture.overhang, path).toBeLessThanOrEqual(0);
    expect(picture.clipped, path).toEqual([]);
    expect(picture.smallest, path).toBeGreaterThanOrEqual(13);
  }
  await context.close();
});

test("generator tools carry no hero picture, because their own Example result is already on the first screen", async ({
  browser,
  baseURL
}) => {
  const { context, page } = await newLook(browser, baseURL, DESK);
  for (const path of ["/tools/meta-tags", "/tools/robots-txt", "/tools/word-counter", "/tools/utm-builder"]) {
    await page.goto(path);
    await expect(page.locator("main [data-hero-art]"), path).toHaveCount(0);
    const output = page.locator("[data-tool-output]");
    const box = await output.boundingBox();
    expect(box.y, path).toBeLessThan(900);
    expect((await output.innerText()).trim().length, path).toBeGreaterThan(40);
  }
  await context.close();
});
