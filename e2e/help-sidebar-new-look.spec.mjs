import { expect, test } from "./fixtures.mjs";
import { swipeMovesPage, wheelMovesPage } from "./support/scroll-over.mjs";

test.describe("help article sidebar in the new look", () => {
  test.use({ allowFailedRequests: true });

  test("shows from the server with the preview script blocked and never fetches the help index @old-look", async ({
    page,
    isMobile
  }) => {
    test.skip(isMobile, "phones keep the breadcrumb and related list instead");
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.route("**/new-look-site.js", (route) => route.abort());
    const indexFetches = [];
    page.on("request", (request) => {
      if (new URL(request.url()).pathname === "/docs" && request.resourceType() !== "document")
        indexFetches.push(request.url());
    });

    await page.goto("/docs/first-audit?look=new");
    await expect(page.locator("html")).toHaveAttribute("data-look", "new");
    const nav = page.getByRole("navigation", { name: "Help centre" });
    await expect(nav).toBeVisible();
    await expect(nav.locator('a[aria-current="page"]')).toHaveText("Run your first audit");
    expect(await nav.locator("li a").count()).toBeGreaterThan(20);
    const shown = await page.locator("main .side-layout").evaluate((layout) => ({
      visibility: getComputedStyle(layout).visibility,
      waiting: layout.getAnimations().some((animation) => animation.animationName === "nl-show")
    }));
    expect(shown).toEqual({ visibility: "visible", waiting: false });
    await expect(page.locator("html")).not.toHaveClass(/nl-ready/);

    await page.goto("/docs/sign-in");
    await expect(nav.locator('a[aria-current="page"]')).toHaveText("Sign in and keep your account safe");
    await page.waitForLoadState("networkidle");
    expect(indexFetches).toEqual([]);

    await page.goto("/docs/first-audit?look=old");
    await expect(page.locator("html")).not.toHaveAttribute("data-look", "new");
    await expect(nav).toHaveCount(0);
  });
});

test.describe("help article sidebar and the page around it", () => {
  test.use({ hasTouch: true });

  for (const [width, height] of [
    [1440, 900],
    [1024, 768]
  ]) {
    test(`the page scrolls with the wheel and a swipe over the help sidebar, ${width}px wide`, async ({
      page,
      isMobile
    }) => {
      test.skip(isMobile, "the widths are set here");
      await page.setViewportSize({ width, height });
      await page.goto("/docs/first-audit?look=new");
      await expect(page.locator("html")).toHaveClass(/nl-ready/);
      await wheelMovesPage(page, "main .side-help");
      await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
      await swipeMovesPage(page, "main .side-help");
    });
  }
});
