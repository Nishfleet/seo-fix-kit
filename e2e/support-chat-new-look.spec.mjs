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

test("on a phone the open chat covers the page, so it is modal: Tab stays inside, the page behind is inert, and Escape gives focus back", async ({
  page
}, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "the width is set here, so one project is enough");
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/support?look=new");
  await page.waitForFunction(() => document.querySelector("#sfk-chat"));
  const button = page.locator("main .support-chat");
  await button.click();
  const panel = page.getByRole("dialog", { name: "Ask us anything" });
  await expect(panel).toHaveAttribute("aria-modal", "true");
  await expect(page.locator("#sfk-chat-message")).toBeFocused();
  await expect(page.locator("main")).toHaveJSProperty("inert", true);
  await expect(page.locator(".site-header")).toHaveJSProperty("inert", true);
  for (let step = 0; step < 6; step += 1) {
    await page.keyboard.press("Tab");
    expect(await panel.evaluate((node) => node.contains(document.activeElement)), `Tab ${step + 1}`).toBe(true);
  }
  await page.locator("#sfk-chat .sfk-chat-close").focus();
  await page.keyboard.press("Shift+Tab");
  await expect(page.locator("#sfk-chat .sfk-chat-send")).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(page.locator("#sfk-chat .sfk-chat-close")).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(panel).toBeHidden();
  await expect(page.locator("main")).toHaveJSProperty("inert", false);
  await expect(page.locator(".site-header")).toHaveJSProperty("inert", false);
  await expect(button).toBeFocused();
});

test("on a wide screen the chat is a small corner panel beside the page, so it stays a non-modal dialog the page can still be used around", async ({
  page
}, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "the width is set here, so one project is enough");
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/support?look=new");
  await page.waitForFunction(() => document.querySelector("#sfk-chat"));
  await page.locator("main .support-chat").click();
  const panel = page.getByRole("dialog", { name: "Ask us anything" });
  await expect(panel).toBeVisible();
  await expect(panel).not.toHaveAttribute("aria-modal", /.*/);
  await expect(page.locator("main")).toHaveJSProperty("inert", false);
  await expect(page.locator("html")).not.toHaveCSS("overflow-y", "hidden");
  await expect(page.locator("#sfk-chat")).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
  const box = await panel.boundingBox();
  expect(box.width).toBeLessThan(1440 / 3);
  await page.keyboard.press("Escape");
  await expect(panel).toBeHidden();
});

for (const [width, height] of [
  [320, 568],
  [390, 844]
]) {
  test(`at ${width}px the open chat is a bottom sheet on a dimmed backdrop, the page behind does not scroll, and a tap on the backdrop closes it`, async ({
    page
  }, testInfo) => {
    test.skip(testInfo.project.name !== "desktop", "the width is set here, so one project is enough");
    await page.setViewportSize({ width, height });
    await page.goto("/support?look=new");
    await page.waitForFunction(() => document.querySelector("#sfk-chat"));
    await page.evaluate(() => window.scrollTo(0, 200));
    await page.locator("main .support-chat").click();
    const panel = page.getByRole("dialog", { name: "Ask us anything" });
    await expect(panel).toBeVisible();
    const box = await panel.boundingBox();
    expect(Math.round(box.y + box.height)).toBe(height);
    expect(Math.round(box.x)).toBe(0);
    expect(Math.round(box.width)).toBe(width);
    const backdrop = await page.locator("#sfk-chat").evaluate((node) => {
      const style = getComputedStyle(node);
      const rect = node.getBoundingClientRect();
      return { colour: style.backgroundColor, top: rect.top, height: rect.height };
    });
    expect(backdrop.colour).not.toBe("rgba(0, 0, 0, 0)");
    expect(backdrop.top).toBe(0);
    expect(backdrop.height).toBe(height);
    await expect(page.locator("html")).toHaveCSS("overflow-y", "hidden");
    const before = await page.evaluate(() => window.scrollY);
    await page.mouse.move(width / 2, 20);
    await page.mouse.wheel(0, 600);
    await page.waitForTimeout(200);
    expect(await page.evaluate(() => window.scrollY)).toBe(before);
    await page.mouse.click(width / 2, 10);
    await expect(panel).toBeHidden();
    await expect(page.locator("html")).not.toHaveCSS("overflow-y", "hidden");
    expect(await page.evaluate(() => window.scrollY)).toBe(before);
  });

  test(`at ${width}px suggested answers scroll inside the chat while the email field and Send stay in view`, async ({
    page
  }, testInfo) => {
    test.skip(testInfo.project.name !== "desktop", "the width is set here, so one project is enough");
    await page.setViewportSize({ width, height });
    await page.goto("/support?look=new");
    await page.waitForFunction(() => document.querySelector("#sfk-chat"));
    await page.locator("main .support-chat").click();
    await page.locator("#sfk-chat-message").fill("What does the plan cost, and can I get a refund if I cancel?");
    await expect(page.locator("#sfk-chat .sfk-chat-answer")).toHaveCount(2);
    const panel = page.getByRole("dialog", { name: "Ask us anything" });
    const sheet = await panel.boundingBox();
    for (const field of [page.locator("#sfk-chat-email"), page.locator("#sfk-chat .sfk-chat-send")]) {
      await expect(field).toBeInViewport({ ratio: 1 });
      const rect = await field.boundingBox();
      expect(rect.y).toBeGreaterThanOrEqual(sheet.y);
      expect(rect.y + rect.height).toBeLessThanOrEqual(sheet.y + sheet.height);
    }
    expect(await panel.evaluate((node) => node.scrollHeight - node.clientHeight)).toBeLessThanOrEqual(0);
    await expect(page.locator("#sfk-chat-message")).toBeInViewport();
    expect((await page.locator("#sfk-chat-message").boundingBox()).height).toBeGreaterThan(60);
  });
}

test("when the chat hits the hourly limit, the support address in the message is an email link", async ({
  page
}, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "the width is set here, so one project is enough");
  await page.setViewportSize({ width: 390, height: 844 });
  await page.route("**/api/support/messages", (route) =>
    route.fulfill({
      status: 429,
      contentType: "application/json",
      body: JSON.stringify({ error: "Too many messages from this network. Email support@seofixkit.com instead." })
    })
  );
  await page.goto("/support?look=new");
  await page.waitForFunction(() => document.querySelector("#sfk-chat"));
  await page.locator("main .support-chat").click();
  await page.locator("#sfk-chat-message").fill("Can you look at my report?");
  await page.locator("#sfk-chat-email").fill("someone@example.com");
  await page.locator("#sfk-chat .sfk-chat-send").click();
  const status = page.locator("#sfk-chat .sfk-chat-status");
  await expect(status).toHaveText("Too many messages from this network. Email support@seofixkit.com instead.");
  await expect(status.getByRole("link", { name: "support@seofixkit.com" })).toHaveAttribute(
    "href",
    "mailto:support@seofixkit.com"
  );
});

for (const [width, height] of [
  [390, 844],
  [1440, 900]
]) {
  test(`at ${width}px a sent message turns the chat into a confirmation that says where we reply, with Send another and Close`, async ({
    page
  }, testInfo) => {
    test.skip(testInfo.project.name !== "desktop", "the width is set here, so one project is enough");
    await page.setViewportSize({ width, height });
    await page.route("**/api/support/messages", (route) =>
      route.fulfill({ json: { ok: true, replyTo: "someone@example.com" } })
    );
    await page.goto("/support?look=new");
    await page.waitForFunction(() => document.querySelector("#sfk-chat"));
    const button = page.locator("main .support-chat");
    await button.click();
    const panel = page.getByRole("dialog", { name: "Ask us anything" });
    await page.locator("#sfk-chat-message").fill("Does the audit cover PDFs?");
    await page.locator("#sfk-chat-email").fill("someone@example.com");
    await page.locator("#sfk-chat .sfk-chat-send").click();
    const heading = panel.getByRole("heading", { name: "Message sent" });
    await expect(heading).toBeFocused();
    await expect(page.locator("#sfk-chat form")).toBeHidden();
    await expect(panel.getByText(/^We’ll reply to someone@example\.com\. A person .* by email/)).toBeVisible();
    await expect(panel.getByRole("status").filter({ hasText: "Message sent" })).toHaveText(
      /^Message sent\. We’ll reply to someone@example\.com\. A person .* by email/
    );
    const again = panel.getByRole("button", { name: "Send another" });
    const close = panel.getByRole("button", { name: "Close", exact: true });
    for (const action of [heading, again, close]) await expect(action).toBeInViewport({ ratio: 1 });
    const sheet = await panel.boundingBox();
    if (width < 560) expect(Math.round(sheet.y + sheet.height)).toBe(height);
    await again.click();
    await expect(page.locator("#sfk-chat-message")).toBeFocused();
    await expect(page.locator("#sfk-chat-message")).toHaveValue("");
    await expect(page.locator("#sfk-chat-email")).toHaveValue("someone@example.com");
    await expect(heading).toBeHidden();
    await page.locator("#sfk-chat-message").fill("And images?");
    await page.locator("#sfk-chat .sfk-chat-send").click();
    await expect(heading).toBeFocused();
    await close.click();
    await expect(panel).toBeHidden();
    await expect(button).toBeFocused();
    await button.click();
    await expect(page.locator("#sfk-chat-message")).toBeFocused();
    await expect(heading).toBeHidden();
  });
}

test("on a touch phone the chat's close button is at least 44px each way", async ({ browser, baseURL }, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "the size is set here, so one project is enough");
  const context = await browser.newContext({
    baseURL,
    hasTouch: true,
    isMobile: true,
    viewport: { width: 390, height: 844 }
  });
  await context.addCookies([{ name: "sfk_look", value: "new", url: baseURL }]);
  const page = await context.newPage();
  await page.goto("/support");
  await page.waitForFunction(() => document.querySelector("#sfk-chat"));
  await page.locator("main .support-chat").click();
  const close = page.getByRole("button", { name: "Close chat" });
  await expect(close).toBeVisible();
  const box = await close.boundingBox();
  expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(44);
  await context.close();
});
