import { expect, test } from "./fixtures.mjs";
import { signIn } from "./support/report-session.mjs";

test("a touch screen draws no key caps or key hints, and a keyboard screen keeps them", async ({
  page,
  request,
  isMobile
}, testInfo) => {
  await signIn(page, request, testInfo, "key-hints");
  const open = async () => {
    await page.keyboard.press("ControlOrMeta+k");
    const menu = page.getByRole("dialog", { name: "Jump to" });
    await expect(menu.getByRole("button", { name: /All shortcuts/ })).toBeVisible();
    return menu;
  };
  if (!isMobile) {
    const menu = await open();
    await expect(menu.getByText("to move")).toBeVisible();
    await expect(menu.locator("kbd")).toHaveCount(4);
    await expect(menu.locator("kbd").last()).toBeVisible();
    return;
  }
  for (const width of [320, 1024]) {
    await page.setViewportSize({ width, height: 800 });
    const menu = await open();
    await expect(menu.getByText("to move")).toBeHidden();
    await expect(page.locator("kbd:visible")).toHaveCount(0);
    const button = menu.getByRole("button", { name: /All shortcuts/ });
    expect(await button.evaluate((node) => node.getClientRects().length)).toBe(1);
    expect((await button.boundingBox())?.height).toBeLessThanOrEqual(44);
    await page.keyboard.press("Escape");
    await expect(menu).toHaveCount(0);
  }
  const menu = await open();
  await menu.getByRole("button", { name: /All shortcuts/ }).click();
  await expect(page.getByRole("dialog", { name: "Keyboard shortcuts" }).locator("kbd").first()).toBeVisible();
});
