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

  test("a Tab pressed before the new home mounts lands on its skip link", async ({ page }) => {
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

  test("a Tab pressed before the home falls back to today's page lands on that page's skip link", async ({ page }) => {
    await page.route(/\/assets\/NewHomePage-[^/]*\.js$/, (route) =>
      route.fulfill({ status: 404, contentType: "text/javascript", body: "" })
    );
    await page.clock.install();
    await page.goto("/?look=new", { waitUntil: "load" });
    await page.evaluate(() => {
      if (document.documentElement.getAttribute("data-boot") === "old")
        document.documentElement.setAttribute("data-boot", "new");
    });
    await page.keyboard.press("Tab");
    await expect(page.locator("html")).toHaveAttribute("data-held-tab", "");
    await page.clock.runFor(6_100);
    await expect(page.locator("html")).toHaveAttribute("data-boot", "old");
    await expect(page.locator("#root .site-skip").first()).toBeFocused();
  });
});
