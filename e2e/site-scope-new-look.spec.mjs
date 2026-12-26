import { expect, test } from "./fixtures.mjs";

test.describe("the new look's site rules hook in the markup", () => {
  test.beforeEach(async ({ context, baseURL }, testInfo) => {
    test.skip(testInfo.project.name !== "desktop", "the hook does not depend on the width");
    await context.addCookies([{ name: "sfk_look", value: "new", url: baseURL }]);
  });

  test("a server page with the site header marks its body and gets the site rules", async ({ page }) => {
    await page.goto("/security");
    await expect(page.locator("html")).toHaveAttribute("data-look-final", "");
    await expect(page.locator("body")).toHaveAttribute("data-site-header", "");
    expect(await page.evaluate(() => getComputedStyle(document.body).getPropertyValue("--container"))).toContain(
      "1136px"
    );
  });

  test("the API reference marks its body and runs wider than the other pages on a wide screen", async ({ page }) => {
    await page.goto("/docs/api");
    await expect(page.locator("body")).toHaveAttribute("data-site-header", "");
    await expect(page.locator("body")).toHaveAttribute("data-wide", "");
    expect(await page.evaluate(() => getComputedStyle(document.body).getPropertyValue("--container"))).toContain(
      "1360px"
    );
  });

  test("the new home marks its body once it is drawn", async ({ page }) => {
    await page.goto("/");
    await expect(page.locator(".site-header")).toBeVisible();
    await expect(page.locator(".nh").first()).toBeVisible();
    await expect(page.locator("body")).toHaveAttribute("data-site-header", "");
  });

  test("the sign-in screen, which has no site header, leaves its body unmarked", async ({ page }) => {
    await page.goto("/beta");
    await expect(page.getByLabel("Email")).toBeVisible();
    await expect(page.locator(".site-header")).toHaveCount(0);
    await expect(page.locator("body")).not.toHaveAttribute("data-site-header");
  });
});
