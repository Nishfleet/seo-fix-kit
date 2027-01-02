import { expect, test } from "./fixtures.mjs";
import { signIn } from "./support/report-session.mjs";

test("the search dialog's footer keeps one line in a narrow window without touch", async ({
  page,
  request,
  isMobile
}, testInfo) => {
  test.skip(isMobile, "a touch screen draws no key hints");
  await signIn(page, request, testInfo, "search-footer");
  for (const width of [320, 360, 390, 600]) {
    await page.setViewportSize({ width, height: 700 });
    await page.keyboard.press("ControlOrMeta+k");
    const foot = page.locator(".command-nl .command-menu-foot");
    await expect(foot.getByRole("button", { name: "All shortcuts" })).toBeVisible();
    const height = await foot.evaluate((node) => node.getBoundingClientRect().height);
    expect.soft(height, `footer height at ${width}`).toBeLessThanOrEqual(46);
    if (width >= 390) await expect(foot.getByText("to open")).toBeVisible();
    if (width === 320) {
      await foot.getByRole("button", { name: "All shortcuts" }).click();
      await expect(page.locator(".command-sheet").getByText("Move through results")).toBeVisible();
    }
    await page.keyboard.press("Escape");
    await expect(foot).toBeHidden();
  }
});
