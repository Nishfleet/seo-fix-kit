import { expect, signIn, test, uniqueEmail } from "./fixtures.mjs";

test("a tab reached with the keyboard is scrolled fully into its strip", async ({
  page,
  request,
  isMobile
}, testInfo) => {
  test.skip(!isMobile, "tab rows only scroll on a phone");
  await signIn(page, request, uniqueEmail(testInfo, "tab-focus"), { look: "new" });
  await page.setViewportSize({ width: 320, height: 640 });
  await page.goto("/beta/settings/general");
  const strip = page.getByRole("tablist", { name: "Settings" });
  const tabs = strip.getByRole("tab");
  await expect(strip).toHaveAttribute("data-more", /end/);
  await tabs.first().focus();
  const count = await tabs.count();
  for (let index = 1; index < count; index += 1) {
    await page.keyboard.press("Tab");
    const tab = tabs.nth(index);
    await expect(tab).toBeFocused();
    await expect
      .poll(
        () =>
          tab.evaluate((node) => {
            const box = node.getBoundingClientRect();
            const around = node.closest('[role="tablist"]').getBoundingClientRect();
            return Math.max(around.left - box.left, box.right - around.right);
          }),
        { message: `tab ${index} shows whole` }
      )
      .toBeLessThanOrEqual(0.5);
  }
});
