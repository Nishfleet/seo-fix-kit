import { expect, test } from "./fixtures.mjs";

const skip = async (page, baseURL, path, width) => {
  await page.context().addCookies([{ name: "sfk_look", value: "new", url: baseURL }]);
  await page.setViewportSize({ width, height: 844 });
  await page.goto(path);
  await page.keyboard.press("Tab");
  await expect(page.locator(".site-skip")).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.locator("main")).toBeFocused();
};

for (const path of ["/pricing", "/docs"]) {
  test(`skipping to the content of ${path} draws no ring round the page, and the next control keeps its own`, async ({
    page,
    baseURL
  }, testInfo) => {
    test.skip(testInfo.project.name !== "desktop", "the width is set here, so one project is enough");
    await skip(page, baseURL, path, 1440);
    await expect(page.locator("main")).toHaveCSS("outline-style", "none");
    await page.keyboard.press("Tab");
    await expect(page.locator("main :focus")).not.toHaveCSS("outline-style", "none");
  });

  test(`skipping to the content of ${path} on a phone leaves the top of the page below the header`, async ({
    page,
    baseURL
  }, testInfo) => {
    test.skip(testInfo.project.name !== "desktop", "the width is set here, so one project is enough");
    await skip(page, baseURL, path, 390);
    const hidden = () =>
      page.evaluate(() => {
        const header = document.querySelector(".site-header").getBoundingClientRect().bottom;
        return Math.max(0, Math.round(header - document.querySelector("main").getBoundingClientRect().top));
      });
    await expect.poll(hidden).toBe(0);
  });
}
