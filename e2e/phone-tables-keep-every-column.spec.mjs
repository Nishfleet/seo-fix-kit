import { expect, signIn, test, uniqueEmail } from "./fixtures.mjs";

test.use({ serviceWorkers: "block" });

/** @param {import("@playwright/test").Locator} row @returns {Promise<string[]>} the cells of the row that draw nothing */
const missingCells = (row) =>
  row
    .getByRole("cell")
    .evaluateAll((cells) =>
      cells.filter((cell) => !cell.getClientRects().length).map((cell) => cell.textContent || "empty")
    );

/** @param {import("@playwright/test").Locator} row @returns {Promise<string[]>} the column names the row draws
 *   beside its values */
const labels = (row) =>
  row.getByRole("cell").evaluateAll((cells) =>
    cells
      .filter((cell) => getComputedStyle(cell, "::before").content !== "none")
      .map((cell) => cell.getAttribute("data-label") || "")
      .filter(Boolean)
  );

for (const look of ["old", "new"]) {
  test(`a phone shows an API key's prefix, last use and usage and can set its cap, ${look} look`, async ({
    page,
    request,
    isMobile
  }, testInfo) => {
    test.skip(!isMobile, "the stacked rows are a phone layout");
    await signIn(page, request, uniqueEmail(testInfo, `phone-keys-${look}`), look === "new" ? { look } : {});
    await page.goto("/beta/developers");
    await page.getByRole("button", { name: "Create API key" }).click();
    await page.getByLabel("Name (optional)").fill("Zapier");
    await page.getByRole("button", { name: "Create API key" }).click();
    const keys = page.getByRole("table", { name: "API keys" });
    const row = keys.getByRole("row").filter({ hasText: "Zapier" });
    await expect(row).toBeVisible();
    for (const width of [320, 390]) {
      await page.setViewportSize({ width, height: 844 });
      expect(await missingCells(row), `cells not drawn at ${width}px`).toEqual([]);
      expect(await labels(row), `labels drawn at ${width}px`).toEqual(["Key", "Last used", "This month"]);
      const spill = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      expect(spill, `the page scrolls sideways at ${width}px`).toBeLessThanOrEqual(0);
    }
    await row.getByRole("button", { name: "Set cap" }).click();
    await row.getByLabel("Monthly API units for Zapier").fill("500");
    await row.getByRole("button", { name: "Save" }).click();
    await expect(row.getByText("0 of 500")).toBeVisible();

    await page.goto("/beta/developers/webhooks");
    await page.getByLabel("Chat webhook or endpoint URL").fill("https://discord.com/api/webhooks/0000/phone-alerts");
    await page.getByRole("button", { name: "Add", exact: true }).click();
    const hook = page.getByRole("table", { name: "Webhook endpoints" }).getByRole("row").first();
    await expect(hook).toBeVisible();
    expect(await missingCells(hook)).toEqual([]);
  });
}

test("a phone shows a saved report's page count and date in the reports list @old-look", async ({
  page,
  request,
  isMobile
}, testInfo) => {
  test.skip(!isMobile, "the stacked rows are a phone layout");
  const email = uniqueEmail(testInfo, "phone-reports");
  await signIn(page, request, email);
  await request.post("/__e2e/reports", { data: { ownerEmail: email } });
  await page.goto("/beta/reports");
  const row = page.getByRole("table", { name: "Reports" }).getByRole("row").nth(1);
  await expect(row).toBeVisible();
  expect(await missingCells(row)).toEqual([]);
  expect(await labels(row)).toEqual(["Pages"]);
  await page.setViewportSize({ width: 1280, height: 800 });
  expect(await labels(row), "a wide screen has the column head instead").toEqual([]);
});

test("Developers holds its tab row and settings columns in place while its code is on the way", async ({
  page,
  request
}, testInfo) => {
  let release = () => {};
  const held = new Promise((resolve) => (release = () => resolve(undefined)));
  await page.route(/DeveloperApiPanel/, async (route) => {
    await held;
    await route.continue();
  });
  await signIn(page, request, uniqueEmail(testInfo, "developers-shape"), { look: "new" });
  await page.goto("/beta/developers");
  const places = () =>
    page.evaluate(() =>
      [
        ".settings-tabs > :first-child",
        ".settings-panel h2",
        ".settings-panel .app-card-subtle",
        ".developer-key-bar"
      ].map((selector) => {
        const box = document.querySelector(selector)?.getBoundingClientRect();
        return box ? [box.left, box.top, box.width, box.height].map(Math.round).join(" ") : selector;
      })
    );
  await expect(page.getByRole("status", { name: "Loading developer settings" })).toBeVisible();
  const before = await places();
  release();
  await expect(page.getByRole("tab", { name: "API keys" })).toBeVisible();
  await expect(page.getByText("0 of 5 keys")).toBeVisible();
  expect(await places()).toEqual(before);
});
