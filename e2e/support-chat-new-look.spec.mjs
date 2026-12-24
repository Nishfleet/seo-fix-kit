import { expect, test } from "./fixtures.mjs";

test.use({ allowFailedRequests: true });

for (const width of [390, 1024, 1440]) {
  test(`the support page opens the chat from its own button at ${width}px and gives focus back on Escape`, async ({
    page
  }, testInfo) => {
    test.skip(testInfo.project.name !== "desktop", "the width is set here, so one project is enough");
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/support?look=new");
    await page.waitForFunction(() => document.querySelector("#sfk-chat"));
    const button = page.locator("main .support-chat");
    await expect(button).toBeVisible();
    await expect(button).toHaveText("Chat with us");
    await expect(button).toHaveAttribute("aria-haspopup", "dialog");
    await button.click();
    await expect(page.locator("#sfk-chat-panel")).toBeVisible();
    await expect(page.locator("#sfk-chat-panel textarea")).toBeFocused();
    await expect(page).toHaveURL(/\/support/);
    await page.keyboard.press("Escape");
    await expect(page.locator("#sfk-chat-panel")).toBeHidden();
    await expect(button).toBeFocused();
  });
}

test("without JavaScript the support page shows no chat button, only the email address", async ({
  browser,
  baseURL
}) => {
  const context = await browser.newContext({
    baseURL,
    javaScriptEnabled: false,
    viewport: { width: 390, height: 844 }
  });
  await context.addCookies([{ name: "sfk_look", value: "new", url: baseURL }]);
  const page = await context.newPage();
  await page.goto("/support");
  await expect(page.locator("main .support-chat")).toBeHidden();
  await expect(page.locator("main .support-mail")).toBeVisible();
  await context.close();
});
