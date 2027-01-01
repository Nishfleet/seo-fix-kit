import { FREE_TOOLS } from "../shared/free-tools/catalog.js";
import { expect, test } from "./fixtures.mjs";

test.beforeEach(({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "the widths are set here, so one project is enough");
  page.setDefaultTimeout(10_000);
});

const scrollers = () => {
  const panel = document.querySelector(".tool-output-panel");
  return [panel, ...panel.querySelectorAll("*")]
    .filter(
      (box) =>
        box.clientWidth > 1 &&
        box.scrollHeight - box.clientHeight > 4 &&
        /auto|scroll/.test(getComputedStyle(box).overflowY)
    )
    .map((box) => box.tagName);
};

const built = FREE_TOOLS.filter((tool) => !tool.checklist && !tool.live);

for (const look of ["new", "old"])
  test(`a tool result never scrolls a box inside a box in the ${look} look`, async ({ page }) => {
    test.slow();
    await page.goto(`/?look=${look}`);
    for (const tool of built) {
      await page.goto(`/tools/${tool.slug}`);
      for (const [width, height] of [
        [1440, 900],
        [1024, 600],
        [961, 500],
        [390, 844]
      ]) {
        await page.setViewportSize({ width, height });
        expect((await page.evaluate(scrollers)).length, `${tool.slug} at ${width} by ${height}`).toBeLessThan(2);
      }
    }
  });

for (const path of ["/tools/meta-tags", "/tools/open-graph"])
  test(`the code on ${path} is a tab stop only while it scrolls`, async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 600 });
    await page.goto(`${path}?look=new`);
    const panel = page.locator(".tool-output-panel");
    const code = panel.locator("pre[data-code]");
    await expect(code).toHaveAttribute("tabindex", "-1");
    await expect(panel).toHaveAttribute("tabindex", "0");
    await panel.locator("[data-copy]").focus();
    await page.keyboard.press("Tab");
    await page.keyboard.press("Tab");
    await expect(code).not.toBeFocused();
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(code).toHaveAttribute("tabindex", "0");
    await expect(code).toHaveAttribute("data-more", "bottom");
    await page.setViewportSize({ width: 1280, height: 600 });
    await expect(code).toHaveAttribute("tabindex", "-1");
  });
