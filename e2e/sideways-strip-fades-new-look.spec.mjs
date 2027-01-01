import { expect, test } from "./fixtures.mjs";

const fades = (strip) =>
  strip.evaluate((el) => {
    const mask = getComputedStyle(el).maskImage;
    const start = /rgba\(0, 0, 0, 0\), rgb\(0, 0, 0\) (\d+)px/.exec(mask);
    const end = /calc\(100% - (\d+)px\)/.exec(mask);
    return { start: Number(start?.[1] || 0) > 0, end: Number(end?.[1] || 0) > 0 };
  });

const scrollTo = (strip, share) =>
  strip.evaluate((el, at) => {
    el.scrollLeft = (el.scrollWidth - el.clientWidth) * at;
  }, share);

const open = async (page, baseURL, path, width) => {
  await page.context().addCookies([{ name: "sfk_look", value: "new", url: baseURL }]);
  await page.setViewportSize({ width, height: 844 });
  await page.goto(path);
};

for (const [name, path, selector, width] of [
  ["sample report tabs", "/demo", ".demo-tablist", 390],
  ["integration group chips", "/integrations", "main .group-chips", 390],
  ["help section links", "/docs", "main .help-sections ul", 390],
  ["agency tool jump chips", "/best-seo-tools-for-agencies", "main .tool-index ol", 390]
]) {
  test(`the ${name} fade whichever side has hidden content`, async ({ page, baseURL }, testInfo) => {
    test.skip(testInfo.project.name !== "desktop", "the width is set here, so one project is enough");
    await open(page, baseURL, path, width);
    const strip = page.locator(selector);
    await expect.poll(() => fades(strip)).toEqual({ start: false, end: true });
    await scrollTo(strip, 0.5);
    await expect.poll(() => fades(strip)).toEqual({ start: true, end: true });
    await scrollTo(strip, 1);
    await expect.poll(() => fades(strip)).toEqual({ start: true, end: false });
  });
}

test("a row that fits has no faded edge", async ({ page, baseURL }, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "the width is set here, so one project is enough");
  await open(page, baseURL, "/demo", 390);
  const strip = page.locator(".demo-tablist");
  await expect.poll(() => fades(strip)).toEqual({ start: false, end: true });
  await page.setViewportSize({ width: 1440, height: 844 });
  await expect.poll(() => fades(strip)).toEqual({ start: false, end: false });
});
