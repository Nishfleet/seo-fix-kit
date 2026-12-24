import { expect, signIn, test, uniqueEmail } from "./fixtures.mjs";

test("in the new look the account menu shows a ring on the item it focuses when opened by a click", async ({
  page,
  request,
  isMobile
}, testInfo) => {
  test.skip(isMobile, "the phone has no account button; More holds the account");
  const email = uniqueEmail(testInfo, "menu-ring");
  await signIn(page, request, email, { look: "new" });
  await page.goto("/beta");
  await page.locator(".nl-account-button").click();
  const first = page.locator(".nl-account-menu :is(a, button, select)").first();
  await expect(first).toBeFocused();
  const ring = await first.evaluate((node) => ({
    style: getComputedStyle(node).outlineStyle,
    width: getComputedStyle(node).outlineWidth
  }));
  expect(ring).toEqual({ style: "solid", width: "2px" });
});

test("in the new look the phone More sheet takes focus when it opens and gives it back when it closes", async ({
  page,
  request,
  isMobile
}, testInfo) => {
  test.skip(!isMobile, "More is the phone's tab bar");
  const email = uniqueEmail(testInfo, "more-focus");
  await signIn(page, request, email, { look: "new" });
  await page.goto("/beta");
  const more = page.getByRole("navigation", { name: "App tabs" }).getByRole("button", { name: "More" });
  await more.click();
  const sheet = page.getByRole("dialog", { name: "More" });
  await expect(sheet).toBeVisible();
  await expect.poll(() => sheet.evaluate((node) => node.contains(document.activeElement))).toBe(true);
  await page.keyboard.press("Escape");
  await expect(sheet).toHaveCount(0);
  await expect(more).toBeFocused();
});

test("in the new look Help opens with links to the docs, the keyboard shortcuts and the status page", async ({
  page,
  request,
  isMobile
}, testInfo) => {
  test.skip(isMobile, "the phone opens chat from More");
  const email = uniqueEmail(testInfo, "help-links");
  await signIn(page, request, email, { look: "new" });
  await page.goto("/beta");
  await page.locator(".nl-topbar").getByRole("button", { name: "Help" }).click();
  const help = page.getByRole("navigation", { name: "Help" });
  await expect(help.getByRole("link", { name: "Docs" })).toHaveAttribute("href", "/docs");
  await expect(help.getByRole("link", { name: "Status" })).toHaveAttribute("href", "/status");
  await help.getByRole("button", { name: "Keyboard shortcuts" }).click();
  await expect(page.locator("#sfk-chat .sfk-chat-panel")).toBeHidden();
  await expect(page.locator(".command-menu.is-help")).toBeVisible();
});
