import { expect, signIn, test, uniqueEmail } from "./fixtures.mjs";

/** Outline style and width, and background colour, of the focused element. */
const focusLook = (page) =>
  page.evaluate(() => {
    const style = getComputedStyle(document.activeElement);
    return { outline: `${style.outlineStyle} ${style.outlineWidth}`, background: style.backgroundColor };
  });

test("in the new look a mouse-opened menu tints its first item and a keyboard-opened one rings it", async ({
  page,
  request,
  isMobile
}, testInfo) => {
  test.skip(isMobile, "the phone has no account button; More holds the account");
  const email = uniqueEmail(testInfo, "menu-ring");
  await signIn(page, request, email, { look: "new" });
  await page.goto("/beta");
  const button = page.locator(".nl-account-button");
  const first = page.locator(".nl-account-menu :is(a, button, select)").first();

  await button.click();
  await expect(first).toBeFocused();
  const mouse = await focusLook(page);
  expect(mouse.outline, "no ring on a mouse open").toMatch(/^none /);
  expect(mouse.background, "the first item is tinted instead").not.toBe("rgba(0, 0, 0, 0)");
  await page.keyboard.press("ArrowDown");
  expect((await focusLook(page)).outline, "a key press brings the ring back").toBe("solid 2px");
  await page.keyboard.press("Escape");
  await expect(button).toBeFocused();

  await page.keyboard.press("Enter");
  await expect(first).toBeFocused();
  expect((await focusLook(page)).outline, "a keyboard open rings the first item").toBe("solid 2px");
});

test("in the new look the report menu tints its first item on a click and rings it from the keyboard", async ({
  page,
  request,
  isMobile
}, testInfo) => {
  test.skip(isMobile, "on a phone the report menu is a sheet");
  const email = uniqueEmail(testInfo, "report-menu-ring");
  await signIn(page, request, email, { look: "new" });
  const { id } = await (
    await request.post("/__e2e/reports", {
      data: { ownerEmail: email, score: 70, reportUrl: "https://menu-ring.example/" }
    })
  ).json();
  await page.goto(`/beta/reports/${id}`);
  const summary = page.locator(".report-header .report-menu > summary").first();
  const first = page.locator(".report-header .report-menu-panel :is(a[href], button:not([disabled]))").first();

  await summary.click();
  await expect(first).toBeFocused();
  const mouse = await focusLook(page);
  expect(mouse.outline, "no ring on a mouse open").toMatch(/^none /);
  expect(mouse.background, "the first item is tinted instead").not.toBe("rgba(0, 0, 0, 0)");
  await page.keyboard.press("Escape");
  await expect(summary).toBeFocused();

  await page.keyboard.press("Enter");
  await expect(first).toBeFocused();
  expect((await focusLook(page)).outline, "a keyboard open rings the first item").toBe("solid 2px");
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

test("in the new look Help is a panel under its button: search first, then docs, shortcuts, status and contact", async ({
  page,
  request,
  isMobile
}, testInfo) => {
  test.skip(isMobile, "the phone opens chat from More");
  const email = uniqueEmail(testInfo, "help-links");
  await signIn(page, request, email, { look: "new" });
  await page.goto("/beta");
  await page.waitForFunction(() => document.querySelector("#sfk-chat"));
  const button = page.locator(".nl-topbar").getByRole("button", { name: "Help" });
  await button.click();
  const panel = page.getByRole("dialog", { name: "Help" });
  const search = panel.getByRole("searchbox", { name: "Search help" });
  await expect(search).toBeFocused();
  const [trigger, box] = await Promise.all([button.boundingBox(), panel.boundingBox()]);
  expect(box.y - (trigger.y + trigger.height), "the panel opens just under its button").toBeLessThan(12);
  expect(Math.abs(box.x + box.width - (trigger.x + trigger.width)), "aligned to the button's end").toBeLessThan(2);
  await expect(page.locator("#sfk-chat .sfk-chat-panel")).toBeHidden();

  await search.fill("webhook");
  await expect(panel.getByRole("link", { name: "Webhooks" })).toHaveAttribute("href", "/docs/webhooks");
  await expect(panel.getByRole("link", { name: "Run your first audit" })).toHaveCount(0);
  await expect(panel.getByRole("link", { name: "Search docs for “webhook”" })).toHaveAttribute(
    "href",
    "/docs?q=webhook"
  );
  const links = panel.getByRole("navigation", { name: "Help" });
  await expect(links.getByRole("link", { name: "Docs" })).toHaveAttribute("href", "/docs");
  await expect(links.getByRole("link", { name: "Status" })).toHaveAttribute("href", "/status");

  await page.keyboard.press("Escape");
  await expect(panel).toHaveCount(0);
  await expect(button, "Esc gives focus back to Help").toBeFocused();

  await button.click();
  await page.mouse.click(600, 600);
  await expect(panel, "a click outside closes it").toHaveCount(0);

  await button.click();
  await panel.getByRole("button", { name: "Keyboard shortcuts" }).click();
  await expect(panel).toHaveCount(0);
  await expect(page.locator(".command-menu.is-help")).toBeVisible();
  await page.keyboard.press("Escape");

  await button.click();
  await panel.getByRole("button", { name: "Contact us" }).click();
  const chat = page.locator("#sfk-chat .sfk-chat-panel");
  await expect(chat).toBeVisible();
  await expect(page.locator("#sfk-chat-message")).toBeFocused();
  const chatBox = await chat.boundingBox();
  expect(chatBox.y - (trigger.y + trigger.height), "the chat form opens where Help was").toBeLessThan(12);
  await page.keyboard.press("Escape");
  await expect(chat).toBeHidden();
  await expect(button).toBeFocused();
});

test("a menu opened while Home is still loading keeps focus when Home arrives", async ({
  page,
  request,
  isMobile
}, testInfo) => {
  test.skip(isMobile, "the phone has no account button; More holds the account");
  const email = uniqueEmail(testInfo, "menu-while-loading");
  await signIn(page, request, email, { look: "new" });
  let release = () => {};
  const held = new Promise((resolve) => (release = resolve));
  await page.route("**/api/**", async (route) => {
    await held;
    await route.continue();
  });
  await page.goto("/beta");
  await page.locator(".nl-account-button").click();
  const first = page.locator(".nl-account-menu :is(a, button, select)").first();
  await expect(first).toBeFocused();
  release();
  await expect(page.getByRole("heading", { level: 1, name: "Home" })).toBeVisible();
  await expect(page.locator(".nl-home-title")).not.toBeFocused();
  await expect(first).toBeFocused();
});
