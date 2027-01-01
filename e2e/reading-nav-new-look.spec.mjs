import { expect, test } from "./fixtures.mjs";

const open = async (page, path) => {
  await page.goto("/?look=new");
  await page.goto(path);
  await expect(page.locator("html")).toHaveAttribute("data-look-final", "");
};

for (const width of [320, 390, 820]) {
  test.describe(`API reference read on a ${width}px touch screen`, () => {
    test.use({ viewport: { width, height: 800 }, hasTouch: true, isMobile: true });

    test("the endpoint picker and its search can be reached from the middle of the page", async ({ page }) => {
      await open(page, "/docs/api");
      const nav = page.getByRole("navigation", { name: "API sections" });
      await expect(nav.locator(".list-filter")).toHaveClass(/is-wired/);
      const toggle = nav.locator("details.api-jump > summary");
      await page.evaluate(() => document.querySelector("#tag-sites article:nth-of-type(3)").scrollIntoView());
      await expect(toggle).toBeInViewport({ ratio: 1 });
      await expect(toggle).toContainText("Sites");
      const under = await page.evaluate(() => {
        const bar = document.querySelector("main .api-jump > summary").getBoundingClientRect();
        return bar.top - document.querySelector(".site-header").getBoundingClientRect().bottom;
      });
      expect(under).toBeGreaterThanOrEqual(0);
      expect(under).toBeLessThan(16);

      const before = await page.evaluate(() => window.scrollY);
      await toggle.tap();
      const search = nav.getByRole("searchbox", { name: "Find an endpoint" });
      await expect(search).toBeInViewport({ ratio: 1 });
      await toggle.tap();
      await expect(search).toBeHidden();
      expect(Math.abs((await page.evaluate(() => window.scrollY)) - before)).toBeLessThanOrEqual(1);

      await toggle.tap();
      await search.fill("/v1/audits/{audit_id}/issues");
      await nav.getByRole("link", { name: /List an audit/ }).tap();
      await expect(search).toBeHidden();
      await expect(page).toHaveURL(/#getAuditIssues$/);
      const clear = () =>
        page.evaluate(() => {
          const heading = document.querySelector("#getAuditIssues h3").getBoundingClientRect();
          return heading.top - document.querySelector("main .side-api").getBoundingClientRect().bottom;
        });
      await expect.poll(clear).toBeGreaterThanOrEqual(0);
      await expect.poll(clear).toBeLessThan(120);
      await expect(toggle).toContainText("Audits");
    });

    test("Escape or tabbing out of the endpoint picker closes it", async ({ page }) => {
      await open(page, "/docs/api");
      const menu = page.locator("main details.api-jump");
      const toggle = menu.locator("> summary");
      await toggle.click();
      await page.keyboard.press("Escape");
      await expect(menu).not.toHaveAttribute("open", "");
      await expect(toggle).toBeFocused();
      await toggle.click();
      await page.locator("main #start a").first().focus();
      await expect(menu).not.toHaveAttribute("open", "");
    });
  });
}

test.describe("short links that stand on their own on a touch screen", () => {
  test.use({ viewport: { width: 320, height: 800 }, hasTouch: true, isMobile: true });

  for (const path of [
    "/best-seo-tools-for-agencies",
    "/shopify-seo-audit",
    "/security",
    "/about",
    "/terms",
    "/docs/first-audit"
  ]) {
    test(`are at least 44px tall on ${path}`, async ({ page }) => {
      await open(page, path);
      const heights = await page
        .locator("main a.keep-whole")
        .evaluateAll((links) =>
          links.filter((link) => link.checkVisibility()).map((link) => link.getBoundingClientRect().height)
        );
      expect(heights.length).toBeGreaterThan(0);
      expect(Math.min(...heights)).toBeGreaterThanOrEqual(44);
    });
  }
});

for (const width of [820, 960, 1024, 1440]) {
  test.describe(`prompt library at ${width}px`, () => {
    test.use({ viewport: { width, height: 800 } });

    test("prompt rows run as far right as the section dividers", async ({ page }) => {
      await open(page, "/ai-prompts");
      const short = await page.evaluate(() =>
        [...document.querySelectorAll("main .prompt-group")].map((group) => {
          const edge = group.getBoundingClientRect().right - parseFloat(getComputedStyle(group).paddingRight);
          return Math.round(edge - group.querySelector(".prompt-list > li").getBoundingClientRect().right);
        })
      );
      expect(short.length).toBeGreaterThan(0);
      expect(Math.max(...short)).toBeLessThanOrEqual(1);
    });
  });
}
