import { expect, test } from "./fixtures.mjs";

const boxes = (page) =>
  page.evaluate(() => {
    const form = document.getElementById("get-started");
    const box = (selector) => form.querySelector(selector).getBoundingClientRect().toJSON();
    return { field: box("#email"), error: box(".field-error"), button: box('button[type="submit"]') };
  });

test.describe("the home sign-up error", { tag: "@public" }, () => {
  test.use({ allowFailedRequests: true });

  for (const width of [390, 1440]) {
    test(`at ${width}px sits under the email field, before and after the address is sent`, async ({ page }) => {
      await page.setViewportSize({ width, height: 844 });
      await page.route("**/api/access/request", (route) =>
        route.fulfill({ status: 400, json: { error: "Enter a valid email address." } })
      );
      await page.goto("/?look=new");
      await page.waitForFunction(() => document.querySelector(".nh") && document.querySelector("#site-nav[data-keys]"));
      const form = page.locator("#get-started");
      const submit = form.getByRole("button", { name: "Start free" });

      for (const [typed, message] of [
        ["", "Enter your email address to get a sign-in link."],
        ["a@b", "Enter a valid email address."]
      ]) {
        await form.locator("#email").fill(typed);
        await submit.click();
        await expect(form.locator(".field-error")).toHaveText(message);
        await expect(form.locator("#email")).toHaveAccessibleDescription(message);
        const at = await boxes(page);
        expect(at.error.top).toBeGreaterThanOrEqual(at.field.bottom);
        expect(at.error.left).toBeCloseTo(at.field.left, 0);
        if (width < 720) expect(at.error.bottom).toBeLessThanOrEqual(at.button.top);
        else expect(at.error.top - at.field.bottom).toBeLessThanOrEqual(16);
      }
    });
  }
});
