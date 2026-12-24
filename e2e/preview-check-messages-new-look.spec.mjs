import { expect, test } from "./fixtures.mjs";

const LIMIT = { error: "You have used your free checks for today.", resetAt: "2026-12-25T00:00:00Z" };

test.describe("check and tool messages in the preview", () => {
  test.use({ allowFailedRequests: true });

  test("a failed live check keeps Try again readable on a 320px phone", async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 700 });
    await page.route("**/api/tools/live", (route) =>
      route.fulfill({ status: 500, json: { error: "Something broke on our side." } })
    );
    await page.goto("/tools/redirect-checker?look=new");
    await page.getByLabel("Page URL").fill("https://shop.example/");
    await page.getByRole("button", { name: "Check", exact: true }).click();
    const again = page.getByRole("button", { name: "Try again" });
    await expect(again).toBeVisible();
    const size = await again.evaluate((node) => ({
      width: node.getBoundingClientRect().width,
      height: node.getBoundingClientRect().height,
      wraps: node.scrollWidth > node.clientWidth
    }));
    expect(size.width).toBeGreaterThanOrEqual(80);
    expect(size.height).toBeLessThanOrEqual(48);
    expect(size.wraps).toBe(false);
  });

  test("a used-up free check limit shows in the result, and the address stays valid", async ({ page }) => {
    await page.route("**/api/public-check", (route) => route.fulfill({ status: 429, json: LIMIT }));
    await page.goto("/check?look=new");
    const field = page.getByLabel("Public page URL");
    await field.fill("https://shop.example/");
    await field.press("Enter");
    const card = page.locator("main .result .error-box");
    await expect(card).toContainText("You’ve reached the limit for free checks");
    await expect(card).toContainText(LIMIT.error);
    await expect(page.locator("#url-field-error")).toBeHidden();
    await expect(field).not.toHaveAttribute("aria-invalid", "true");
  });

  test("a check that fails on our side is read out once: the card takes focus, with no alert role and an empty live region", async ({
    page
  }) => {
    await page.route("**/api/public-check", (route) =>
      route.fulfill({ status: 500, json: { code: "CHECK_FAILED", error: "The check failed on our side." } })
    );
    await page.goto("/check?look=new");
    const field = page.getByLabel("Public page URL");
    await field.fill("https://shop.example/");
    await field.press("Enter");
    const card = page.locator("main .result .error-box");
    await expect(card).toBeVisible();
    await expect(card).toBeFocused();
    await expect(page.locator('main .result [role="alert"]')).toHaveCount(0);
    await expect(card).not.toHaveAttribute("role", /.*/);
    await page.clock.runFor(200);
    await expect(page.locator("#check-live")).toHaveText("");
  });

  test("a live tool's rate limit shows in the result, with no retry and no field error", async ({ page }) => {
    await page.route("**/api/tools/live", (route) =>
      route.fulfill({ status: 429, json: { error: "Too many checks from here. Try again in an hour." } })
    );
    await page.goto("/tools/http-header-checker?look=new");
    const field = page.getByLabel("Page URL");
    await field.fill("https://shop.example/");
    await page.getByRole("button", { name: "Check", exact: true }).click();
    const output = page.locator("[data-tool-output]");
    await expect(output.locator(".tool-status")).toHaveText("The check didn’t run");
    await expect(output).toContainText("Too many checks from here. Try again in an hour.");
    await expect(output.getByRole("button", { name: "Try again" })).toHaveCount(0);
    await expect(page.locator(".tool-field-error")).toBeHidden();
    await expect(field).not.toHaveAttribute("aria-invalid", "true");
  });

  test("a wrong address on the page check is still marked on the field", async ({ page }) => {
    await page.route("**/api/public-check", (route) =>
      route.fulfill({ status: 400, json: { error: "Enter a valid public website URL." } })
    );
    await page.goto("/check?look=new");
    const field = page.getByLabel("Public page URL");
    await field.fill("https://shop.example/");
    await field.press("Enter");
    await expect(page.locator("#url-field-error")).toHaveText(/valid public website URL/);
    await expect(field).toHaveAttribute("aria-invalid", "true");
  });

  test("a 300-character address in a check error wraps inside the page on a 320px phone", async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 700 });
    const long = `https://shop.example/${"a".repeat(279)}`;
    expect(long).toHaveLength(300);
    await page.route("**/api/public-check", (route) =>
      route.fulfill({ status: 400, json: { error: `We couldn't check ${long} because it isn't a public page.` } })
    );
    await page.goto("/check?look=new");
    await page.getByLabel("Public page URL").fill(long);
    await page.getByLabel("Public page URL").press("Enter");
    const error = page.locator("#url-field-error");
    await expect(error).toContainText(long.slice(0, 40));
    expect(await error.evaluate((node) => node.scrollWidth <= node.clientWidth)).toBe(true);
    const box = await error.boundingBox();
    expect(box.x + box.width).toBeLessThanOrEqual(320);
  });
});

test.describe("smaller preview details", () => {
  test("section names in the sample report read in full on a phone", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 800 });
    await page.goto("/demo?look=new");
    const names = page.locator(".demo-band-name");
    await expect(names.first()).toBeVisible();
    const cut = await names.evaluateAll((nodes) =>
      nodes.filter((node) => node.scrollWidth > node.clientWidth).map((node) => node.textContent)
    );
    expect(cut).toEqual([]);
    await expect(names.filter({ hasText: "/integrations" })).toHaveCount(1);
  });

  test("the API reference's tabs, folds and endpoint filter are tall enough to tap", async ({ page, isMobile }) => {
    test.skip(!isMobile, "touch screens only");
    await page.goto("/docs/api?look=new");
    await expect(page.locator("main .api-tabs button").first()).toBeAttached();
    const measured = await page.evaluate(() =>
      [
        ...document.querySelectorAll(
          "main .api-tabs button, main .api-fold > summary, main .side-api .list-filter input"
        )
      ]
        .filter((node) => node.getClientRects().length)
        .map((node) => node.getBoundingClientRect().height)
    );
    expect(measured.length).toBeGreaterThan(0);
    const short = measured.filter((height) => height < 40);
    expect(short).toEqual([]);
  });

  test("the skip link moves focus into the page", async ({ page, isMobile }) => {
    test.skip(isMobile, "no hardware keyboard on the phone profile");
    await page.goto("/pricing?look=new");
    await page.keyboard.press("Tab");
    await expect(page.getByRole("link", { name: "Skip to content" })).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(page.locator("main#main")).toBeFocused();
    await page.keyboard.press("Tab");
    expect(await page.evaluate(() => Boolean(document.activeElement.closest("main")))).toBe(true);
  });
});
