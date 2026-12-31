import { expect, test } from "./fixtures.mjs";

const holdScript = async (page, pattern) => {
  let release;
  const held = new Promise((resolve) => (release = resolve));
  await page.route(pattern, async (route) => {
    await held;
    await route.continue();
  });
  return release;
};

test.describe("keyboard focus while the home preview mounts", () => {
  test.use({ allowFailedRequests: true });

  test("a Tab pressed before the new home mounts lands on its skip link @old-look", async ({ page }) => {
    await page.goto("/?look=new");
    const release = await holdScript(page, /\/assets\/NewHomePage-[^/]*\.js$/);
    await page.goto("/", { waitUntil: "load" });
    await expect(page.locator(".nh")).toHaveCount(0);
    await page.keyboard.press("Tab");
    await expect.poll(() => page.evaluate(() => document.activeElement === document.body)).toBe(true);
    release();
    await expect(page.locator(".nh .site-skip")).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(page.locator(".nh .site-header .brand")).toBeFocused();
  });

  test("every Tab and Shift+Tab pressed before the new home mounts moves focus once it mounts, as if the page had been ready @old-look", async ({
    page
  }) => {
    const label = () =>
      page.evaluate(() => {
        const active = document.activeElement;
        return active === document.body
          ? "body"
          : `${active.tagName} ${active.getAttribute("href") || ""} ${active.textContent.trim()}`;
      });
    await page.goto("/?look=new");
    await page.goto("/", { waitUntil: "load" });
    await expect(page.locator(".nh .site-skip")).toHaveCount(1);
    await page.evaluate(() => document.activeElement?.blur?.());
    for (let press = 0; press < 4; press += 1) await page.keyboard.press("Tab");
    const fourth = await label();
    await page.keyboard.press("Shift+Tab");
    const third = await label();
    expect(fourth).not.toBe(third);

    const release = await holdScript(page, /\/assets\/NewHomePage-[^/]*\.js$/);
    await page.goto("/", { waitUntil: "load" });
    await expect(page.locator(".nh")).toHaveCount(0);
    for (let press = 0; press < 4; press += 1) await page.keyboard.press("Tab");
    await expect(page.locator("html")).toHaveAttribute("data-held-tab", "4");
    await page.keyboard.press("Shift+Tab");
    await expect(page.locator("html")).toHaveAttribute("data-held-tab", "3");
    release();
    await expect(page.locator(".nh")).toHaveCount(1);
    await expect.poll(label).toBe(third);
    await expect(page.locator("html")).not.toHaveAttribute("data-held-tab", /.*/);
  });

  test("four Tabs pressed before the home falls back to today's page land on that page's fourth stop @old-look", async ({
    page
  }) => {
    await page.goto("/?look=old");
    await page.goto("/", { waitUntil: "load" });
    await page.evaluate(() => document.activeElement?.blur?.());
    for (let press = 0; press < 4; press += 1) await page.keyboard.press("Tab");
    const fourth = await page.evaluate(() => document.activeElement.outerHTML.slice(0, 120));
    await page.goto("/?look=new");
    await page.route(/\/assets\/NewHomePage-[^/]*\.js$/, () => {});
    await page.clock.install();
    await page.goto("/", { waitUntil: "load" });
    for (let press = 0; press < 4; press += 1) await page.keyboard.press("Tab");
    await expect(page.locator("html")).toHaveAttribute("data-held-tab", "4");
    await page.clock.runFor(6_100);
    await expect(page.locator("html")).toHaveAttribute("data-boot", "old");
    await expect.poll(() => page.evaluate(() => document.activeElement.outerHTML.slice(0, 120))).toBe(fourth);
  });

  test("a Tab pressed before the home falls back to today's page lands on that page's skip link @old-look", async ({
    page
  }) => {
    await page.goto("/?look=new");
    await page.route(/\/assets\/NewHomePage-[^/]*\.js$/, () => {});
    await page.clock.install();
    await page.goto("/", { waitUntil: "load" });
    await expect(page.locator("html")).not.toHaveAttribute("data-boot", "old");
    await page.keyboard.press("Tab");
    await expect(page.locator("html")).toHaveAttribute("data-held-tab", "1");
    await page.clock.runFor(6_100);
    await expect(page.locator("html")).toHaveAttribute("data-boot", "old");
    await expect(page.locator("#root .site-skip").first()).toBeFocused();
  });
});
