import { expect, test } from "./fixtures.mjs";

const PLURALS = [
  ["/tools", "redirect", "redirects"],
  ["/tools", "sitemap", "sitemaps"],
  ["/tools", "meta tag", "meta tags"],
  ["/tools", "keyword", "keywords"],
  ["/glossary", "title tag", "title tags"],
  ["/glossary", "canonical tag", "canonical tags"],
  ["/glossary", "meta description", "meta descriptions"],
  ["/checks", "broken link", "broken links"]
];

async function findBox(page, path) {
  await page.goto(`${path}?look=new`);
  await expect(page.locator("main .list-filter")).toHaveClass(/is-wired/);
  return page.locator("main .list-filter input");
}

const shown = (page) =>
  page
    .locator("main [data-filter-item]")
    .evaluateAll((items) => items.filter((item) => !item.hidden).map((item) => item.textContent));

test("a plural word in a find box finds what its singular finds", async ({ page }) => {
  for (const [path, one, many] of PLURALS) {
    const input = await findBox(page, path);
    await input.fill(one);
    const singular = await shown(page);
    expect(singular.length, `${path} ${one}`).toBeGreaterThan(0);
    await input.fill(many);
    await expect.poll(() => shown(page), `${path} ${many}`).toEqual(expect.arrayContaining(singular));
  }
  const input = await findBox(page, "/tools");
  await input.fill("zebras");
  await expect.poll(() => shown(page)).toEqual([]);
});

for (const [width, height] of [
  [390, 760],
  [320, 640]
]) {
  test(`an invalid address on the page check leaves the headline in place at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.goto("/check?look=new");
    const input = page.locator("#url-input");
    await input.fill("not a url");
    await input.press("Enter");
    await expect(page.locator("#url-field-error")).toBeVisible();
    await expect(page.locator("#url-field-error")).toBeInViewport({ ratio: 1 });
    await page.waitForTimeout(500);
    await expect(page.locator("main h1")).toBeInViewport();
    expect(await page.evaluate(() => window.scrollY)).toBeLessThan(100);
  });
}

for (const [width, height] of [
  [390, 760],
  [844, 390]
]) {
  test(`All endpoints opens wholly on a ${width} by ${height} screen`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.goto("/docs/api?look=new");
    await expect(page.locator("main .side-api .list-filter")).toHaveClass(/is-wired/);
    await page.locator("details.api-jump > summary").click();
    await expect(page.locator("details.api-jump")).toBeInViewport({ ratio: 1 });
  });
}

const inkInside = (page, src, edges) =>
  page.evaluate(
    async ([source, sides]) => {
      const image = new window.Image();
      image.src = source;
      await image.decode();
      const { naturalWidth: width, naturalHeight: height } = image;
      const canvas = Object.assign(document.createElement("canvas"), { width, height });
      const context = canvas.getContext("2d");
      context.drawImage(image, 0, 0);
      const strips = {
        top: [0, 0, width, 6],
        left: [0, 0, 6, height],
        right: [width - 6, 0, 6, height],
        bottom: [0, height - 8, width, 8]
      };
      return sides.filter((side) =>
        context.getImageData(...strips[side]).data.some((value, at) => at % 4 !== 3 && value < 250)
      );
    },
    [src, edges]
  );

test("phone feature screenshots carry no frame of their own and no slice of the next card", async ({ page }) => {
  await page.goto("/features?look=new");
  for (const size of ["phone", "small"]) {
    expect(await inkInside(page, `/features/autopilot-${size}.webp`, ["top", "left", "right", "bottom"]), size).toEqual(
      []
    );
    expect(await inkInside(page, `/features/link-outreach-${size}.webp`, ["bottom"]), size).toEqual([]);
  }
});
