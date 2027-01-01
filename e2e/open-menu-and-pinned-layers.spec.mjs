import { expect, test } from "./fixtures.mjs";

test.skip(({ isMobile }) => isMobile, "each test sets its own screen, so one project is enough");

test("the chat button steps aside while the phone menu is open", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await page.goto("/");
  const chat = page.locator("#sfk-chat");
  await expect(chat).toBeVisible({ timeout: 15_000 });
  const button = page.locator("[data-site-menu]");
  await expect(async () => {
    if ((await button.getAttribute("aria-expanded")) !== "true") await button.press("Enter");
    await expect(button).toHaveAttribute("aria-expanded", "true", { timeout: 500 });
  }).toPass();
  await expect(chat).toBeHidden();
  await page.keyboard.press("Escape");
  await expect(chat).toBeVisible();
});

test("the page stays put when scrolling it cannot uncover the focused item", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await page.goto("/pricing?look=new");
  await page.evaluate(() => {
    const box = (tag, css) => {
      const node = document.createElement(tag);
      node.style.cssText = `position:fixed;left:0;width:200px;${css}`;
      document.body.prepend(node);
      return node;
    };
    const link = box("a", "bottom:0;height:40px;background:#fff;z-index:9998");
    link.href = "#pinned";
    link.id = "pinned-link";
    link.textContent = "Pinned link";
    box("div", "bottom:0;height:48px;background:#000;z-index:9999");
    window.scrollTo({ top: 400, behavior: "instant" });
    const start = document.createElement("button");
    start.style.cssText = "position:fixed;top:0;left:0;z-index:10000";
    link.before(start);
    start.focus({ preventScroll: true });
  });
  for (let step = 0; step < 3; step += 1) {
    if (await page.evaluate(() => document.activeElement.id === "pinned-link")) break;
    await page.keyboard.press("Tab");
  }
  await expect(page.locator("#pinned-link")).toBeFocused();
  await page.evaluate(
    () => new Promise((done) => window.requestAnimationFrame(() => window.requestAnimationFrame(done)))
  );
  expect(await page.evaluate(() => window.scrollY)).toBe(400);
});
