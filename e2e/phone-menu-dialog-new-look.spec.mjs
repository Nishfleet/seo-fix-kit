import { expect, test } from "./fixtures.mjs";

test.skip(({ isMobile }) => isMobile, "each test sets its own screen, so one project is enough");

const inDialog = (dialog) => dialog.evaluate((node) => node.contains(document.activeElement));

for (const path of ["/", "/tools"])
  test(`on ${path} the open phone menu is a modal dialog that starts on Start free, shuts out the rest of the page, keeps focus inside and closes on Escape`, async ({
    browser,
    baseURL
  }) => {
    const context = await browser.newContext({
      baseURL,
      hasTouch: true,
      isMobile: true,
      reducedMotion: "reduce",
      viewport: { width: 390, height: 844 }
    });
    await context.addCookies([{ name: "sfk_look", value: "new", url: baseURL }]);
    const page = await context.newPage();
    await page.goto(path);
    await expect(page.locator("html")).toHaveAttribute("data-look", "new");
    await page.locator("#sfk-chat").waitFor({ state: "attached" });
    const button = page.locator("[data-site-menu]");
    await expect(button).toBeVisible();
    await button.click();
    const dialog = page.getByRole("dialog", { name: "Menu" });
    await expect(dialog).toBeVisible();
    await expect(dialog).toHaveAttribute("aria-modal", "true");
    await expect(dialog).toHaveClass(/site-header-inner/);
    const first = page.locator("#site-nav > :is(a, div, details)").first();
    await expect(first).toHaveText("Start free");
    await expect(first).toHaveAttribute("href", /\/#get-started$/);
    await expect(page.locator("#site-nav a[href], #site-nav button").filter({ visible: true }).first()).toHaveText(
      "Start free"
    );
    const shut = () =>
      page.evaluate(() =>
        [".site-skip", "main", "footer", "#sfk-chat"].map((selector) => [
          selector,
          document.querySelector(selector)?.closest("[inert]") !== null
        ])
      );
    expect(await shut()).toEqual([
      [".site-skip", true],
      ["main", true],
      ["footer", true],
      ["#sfk-chat", true]
    ]);
    expect(await inDialog(dialog)).toBe(true);
    for (let step = 0; step < 30; step += 1) {
      await page.keyboard.press(step % 7 === 6 ? "Shift+Tab" : "Tab");
      expect(await inDialog(dialog)).toBe(true);
    }
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(button).toBeFocused();
    expect(await shut()).toEqual([
      [".site-skip", false],
      ["main", false],
      ["footer", false],
      ["#sfk-chat", false]
    ]);
    await context.close();
  });
