import { expect, test } from "./fixtures.mjs";

test.use({ allowFailedRequests: true });

test("a live tool keeps focus on Check while it runs and its result panel says what is happening", async ({ page }) => {
  let answer;
  const answered = new Promise((resolve) => (answer = resolve));
  await page.route("**/api/tools/live", async (route) => {
    await answered;
    await route.fulfill({ status: 422, json: { error: "We could not reach that URL. Check the address." } });
  });
  await page.goto("/tools/redirect-checker?look=new");
  const field = page.getByLabel("Page URL");
  await expect(field).toHaveValue("");
  await expect(field).toHaveAttribute("placeholder", "https://example.com/page");
  const status = page.locator("[data-tool-output] .tool-status");
  await expect(status).toHaveText("Ready to check");
  await field.fill("https://shop.example/gone");
  const button = page.getByRole("button", { name: "Check", exact: true });
  await button.focus();
  await page.keyboard.press("Enter");
  const running = page.getByRole("button", { name: "Checking…" });
  await expect(running).toHaveAttribute("aria-disabled", "true");
  await expect(running).toBeFocused();
  await expect(status).toHaveText("Checking…");
  await page.keyboard.press("Enter");
  answer();
  await expect(status).toHaveText("Couldn’t check that address");
  await expect(page.locator(".tool-field-error")).toBeHidden();
  await expect(field).not.toHaveAttribute("aria-invalid", "true");
  await expect(status).toHaveClass(/is-failed/);
  await expect(button).not.toHaveAttribute("aria-disabled", "true");
  await expect(button).toBeFocused();
});

test("a live tool sends one check however often Check is pressed while one runs", async ({ page }) => {
  let sent = 0;
  let answer;
  const answered = new Promise((resolve) => (answer = resolve));
  await page.route("**/api/tools/live", async (route) => {
    sent += 1;
    await answered;
    await route.fulfill({
      json: { url: "https://shop.example/", finalUrl: "https://shop.example/", status: 200, chain: [], headers: {} }
    });
  });
  await page.goto("/tools/redirect-checker?look=new");
  await page.getByLabel("Page URL").fill("https://shop.example/");
  const button = page.getByRole("button", { name: "Check", exact: true });
  await button.click();
  await expect(page.getByRole("button", { name: "Checking…" })).toHaveAttribute("aria-disabled", "true");
  await page.getByRole("button", { name: "Checking…" }).click({ force: true });
  await page.getByRole("button", { name: "Example" }).click();
  answer();
  await expect(page.locator("[data-tool-output] .tool-status")).toHaveText("Checked");
  expect(sent).toBe(1);
});

test("the free check shows a plain message, never the server's own words, when the server fails", async ({ page }) => {
  await page.route("**/api/public-check", (route) =>
    route.fulfill({ status: 500, json: { error: "Internal error", code: "INTERNAL_ERROR" } })
  );
  await page.goto("/check?look=new");
  await page.getByLabel("Public page URL").fill("https://shop.example/");
  await page.getByRole("button", { name: "Check this page" }).click();
  const result = page.locator("#result");
  await expect(result).toContainText("The check couldn’t run right now.");
  await expect(result).toContainText("Try again in a minute.");
  await expect(result).not.toContainText("Internal error");
});
