import { expect, test } from "./fixtures.mjs";

test.skip(({ isMobile }) => isMobile, "each test sets its own screen, so one project is enough");

const focusOnScreen = () => {
  const element = document.activeElement;
  const box = element.getBoundingClientRect();
  const hit = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2);
  return element.contains(hit)
    ? ""
    : `${element.textContent.trim().slice(0, 40)} at ${Math.round(box.x)},${Math.round(box.y)}`;
};

for (const look of ["current", "new"])
  for (const path of ["/", "/tools"])
    test(`tabbing through the phone menu on ${path} scrolls each item into view in the ${look} look`, async ({
      page
    }) => {
      for (const [width, height] of [
        [320, 640],
        [390, 664],
        [667, 375],
        [820, 900]
      ]) {
        await page.setViewportSize({ width, height });
        await page.goto(look === "new" ? `${path}?look=new` : path);
        // Scroll anchoring would move the page when late content loads, which is not the menu scrolling it.
        await page.addStyleTag({ content: "* { overflow-anchor: none !important; }" });
        const button = page.locator("[data-site-menu]");
        const nav = page.locator("#site-nav");
        await expect(async () => {
          if ((await button.getAttribute("aria-expanded")) !== "true") await button.press("Enter");
          await expect(nav.locator(":focus")).toHaveCount(1, { timeout: 500 });
        }).toPass();
        await page.evaluate(() => window.scrollTo({ top: 400, behavior: "instant" }));
        const scrolled = await page.evaluate(() => window.scrollY);
        const group = nav.locator("[data-nav-group] > button").first();
        await group.press("Enter");
        await expect(group).toHaveAttribute("aria-expanded", "true");
        const stops = await nav.evaluate(
          (node) => [...node.querySelectorAll("a[href], button")].filter((item) => item.offsetParent).length + 1
        );
        for (const key of ["Tab", "Shift+Tab"])
          for (let step = 0; step < stops; step += 1) {
            await page.keyboard.press(key);
            expect(await page.evaluate(focusOnScreen), `${key} at ${width}x${height}`).toBe("");
          }
        expect(await page.evaluate(() => window.scrollY), `page scroll at ${width}x${height}`).toBe(scrolled);
        if ((await group.getAttribute("aria-expanded")) !== "true") await group.press("Enter");
        await nav.locator("[data-nav-group]").first().locator("a").last().focus();
        await page.keyboard.press("Escape");
        await expect(group, `${width}x${height}`).toBeFocused();
        expect(await page.evaluate(focusOnScreen), `Escape at ${width}x${height}`).toBe("");
      }
    });
