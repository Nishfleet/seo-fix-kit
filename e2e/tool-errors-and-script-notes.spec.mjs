import { expect, test } from "./fixtures.mjs";
import { FREE_TOOLS } from "../shared/free-tools/catalog.js";

test("a UTM link with parts still missing cannot be copied, and can once they are filled in", async ({ page }) => {
  await page.goto("/tools/utm-builder?look=new");
  await page.getByRole("button", { name: "Clear" }).click();
  await page.locator("#tool-url").fill("https://a.example/x");
  const output = page.locator("[data-tool-output]");
  await expect(output.locator(".tool-status")).toHaveText("3 things to fix");
  await expect(output.getByRole("button", { name: "Copy" })).toBeDisabled();
  await page.locator("#tool-source").fill("newsletter");
  await page.locator("#tool-medium").fill("email");
  await page.locator("#tool-campaign").fill("spring");
  await expect(output.getByRole("button", { name: "Copy" })).toBeEnabled();
});

test.describe("a redirects script that never arrives", () => {
  test.use({ allowFailedRequests: true });

  for (const look of ["new", "old"]) {
    test(`the redirect tool keeps saying it could not load however the form is changed, in the ${look} look`, async ({
      page
    }) => {
      await page.goto(`/?look=${look}`);
      await page.route(/\/redirects-[^/]*\.js$/, (route) => route.abort());
      await page.goto("/tools/redirects");
      const output = page.locator("[data-tool-output]");
      const message = output.getByRole("alert").filter({ hasText: "This tool could not load." });
      await expect(message).toBeVisible();
      const changes = [
        () => page.locator("#tool-rules").pressSequentially("/old /new"),
        () => page.locator("#tool-platform").selectOption("nginx"),
        () => page.getByRole("button", { name: "Clear" }).click(),
        () => page.getByRole("button", { name: "Example" }).click()
      ];
      for (const change of changes) {
        await change();
        await page.waitForTimeout(250);
        await expect(message).toBeVisible();
        await expect(output).not.toContainText("Loading…");
      }
    });
  }
});

const GENERATORS = FREE_TOOLS.filter((tool) => !tool.live && !tool.checklist).map((tool) => tool.slug);

for (const look of ["new", "old"]) {
  test(`without JavaScript every in-browser tool says so above its form on the first phone screen, in the ${look} look`, async ({
    browser,
    baseURL
  }) => {
    const context = await browser.newContext({
      baseURL,
      javaScriptEnabled: false,
      viewport: { width: 390, height: 844 }
    });
    const page = await context.newPage();
    await page.goto(`/?look=${look}`);
    for (const slug of GENERATORS) {
      await page.goto(`/tools/${slug}`);
      const note = page.locator(".tool-panel .no-script-note");
      await expect(note, slug).toBeVisible();
      const box = await note.boundingBox();
      const form = await page.locator("[data-tool-form]").boundingBox();
      expect(box.y + box.height, `${slug}: above the form`).toBeLessThanOrEqual(form.y);
      expect(box.y + box.height, `${slug}: on the first screen`).toBeLessThanOrEqual(844);
    }
    await context.close();
  });
}
