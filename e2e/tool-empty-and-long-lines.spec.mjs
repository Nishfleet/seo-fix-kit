import { expect, test } from "./fixtures.mjs";

const LOOKS = ["new", "current"];

for (const look of LOOKS)
  test(`clearing a file generator takes Copy and Download away in the ${look} look`, async ({ page, baseURL }) => {
    if (look === "new") await page.context().addCookies([{ name: "sfk_look", value: "new", url: baseURL }]);
    for (const slug of ["redirects", "sitemap-generator", "disavow"]) {
      await page.goto(`/tools/${slug}`);
      const output = page.locator("[data-tool-output]");
      await expect(output.getByRole("button", { name: "Download" })).toBeEnabled();
      await page.getByRole("button", { name: "Clear", exact: true }).click();
      await expect(output.getByText("Waiting for input")).toBeVisible();
      await expect(output.getByRole("button", { name: /^(Copy|Download)$/ })).toHaveCount(0);
      await page.getByRole("button", { name: "Example", exact: true }).click();
      await expect(output.getByRole("button", { name: "Download" })).toBeEnabled();
    }
  });

for (const look of LOOKS)
  test(`a line running past a narrow field is shaded at that edge until scrolled to its end in the ${look} look`, async ({
    page,
    baseURL
  }) => {
    if (look === "new") await page.context().addCookies([{ name: "sfk_look", value: "new", url: baseURL }]);
    await page.setViewportSize({ width: 320, height: 800 });
    await page.goto("/tools/redirects");
    const field = page.locator("textarea.is-lines");
    const edge = async () => {
      const box = await field.boundingBox();
      return page.screenshot({
        clip: { x: box.x + box.width - 8, y: box.y + box.height - 40, width: 4, height: 20 },
        animations: "disabled",
        caret: "hide"
      });
    };
    await field.fill("/a /b");
    await field.blur();
    const plain = await edge();
    await field.fill(`/${"a".repeat(80)} /b`);
    await field.evaluate((area) => (area.scrollLeft = 0));
    await field.blur();
    await expect.poll(async () => (await edge()).equals(plain)).toBe(false);
    await field.evaluate((area) => (area.scrollLeft = area.scrollWidth));
    await expect.poll(async () => (await edge()).equals(plain)).toBe(true);
  });
