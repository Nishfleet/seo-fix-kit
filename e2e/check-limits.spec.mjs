import { expect, test } from "./fixtures.mjs";

const RESULT = {
  ok: true,
  cached: true,
  checkedUrl: "https://example.com/",
  finalUrl: "https://example.com/",
  engineVersion: "e2e",
  score: 72,
  measured: {},
  issues: { critical: 0, warnings: 0, notices: 0, guardedFalsePositives: 0 },
  guards: [],
  findings: [],
  nextStep: "Create a free account.",
  boundary: "One page at scan time."
};

test("a page check that gets no answer for 90 seconds stops with a retry button that runs it again", async ({
  page
}) => {
  let calls = 0;
  await page.route("**/api/public-check", (route) => {
    calls += 1;
    if (calls === 1) return;
    return route.fulfill({ json: { ...RESULT, cached: false, scannedAt: new Date().toISOString() } });
  });
  await page.goto("/check");
  await page.getByLabel("Public page URL").fill("example.com");
  await page.getByRole("button", { name: "Check this page" }).click();
  await expect(page.locator(".loading-card")).toBeVisible();
  await page.clock.runFor(91_000);
  const card = page.locator("main .result .error-box");
  await expect(card.getByText("The check took too long")).toBeVisible();
  await expect(card.getByText(/stopped waiting after 90 seconds/)).toBeVisible();
  await card.getByRole("button", { name: "Try again" }).click();
  await expect(page.getByRole("heading", { level: 2, name: "example.com" })).toBeVisible();
  expect(calls).toBe(2);
});

test("a result served from a recent check of the same page says how old it is", async ({ page }) => {
  await page.goto("/check");
  const scannedAt = await page.evaluate(() => new Date(Date.now() - 4 * 60_000).toISOString());
  await page.route("**/api/public-check", (route) => route.fulfill({ json: { ...RESULT, scannedAt } }));
  await page.getByLabel("Public page URL").fill("example.com");
  await page.getByRole("button", { name: "Check this page" }).click();
  await expect(page.getByText("Result from a check of this page 4 minutes ago.", { exact: false })).toBeVisible();
});

test.describe("paused checks", () => {
  test.use({ allowFailedRequests: true });

  test("when free checks are paused the visitor reads why and when, with no retry button", async ({ page }) => {
    await page.route("**/api/public-check", (route) =>
      route.fulfill({
        status: 503,
        json: {
          ok: false,
          code: "CHECKS_PAUSED",
          title: "Free checks are paused for now",
          error: "Free checks have reached today's overall limit, so they are paused until midnight UTC.",
          nextStep: "Try again tomorrow. This didn't use up any of your checks.",
          retryable: false
        }
      })
    );
    await page.goto("/check");
    await page.getByLabel("Public page URL").fill("example.com");
    await page.getByRole("button", { name: "Check this page" }).click();
    const card = page.locator("main .result .error-box");
    await expect(card.getByText("Free checks are paused for now")).toBeVisible();
    await expect(card.getByText(/paused until midnight UTC/)).toBeVisible();
    await expect(card.getByText(/didn't use up any of your checks/)).toBeVisible();
    await expect(card.getByRole("button", { name: "Try again" })).toHaveCount(0);
  });
});

test("a live tool check can be cancelled while it runs, and the page is ready to check again", async ({ page }) => {
  await page.route("**/api/tools/live", () => {});
  await page.goto("/tools/redirect-checker");
  const cancel = page.getByRole("button", { name: "Cancel" });
  await expect(cancel).toBeHidden();
  await page.getByLabel("Page URL").fill("https://shop.example/old");
  await page.getByRole("button", { name: "Check", exact: true }).click();
  await expect(page.getByRole("button", { name: "Checking…" })).toBeDisabled();
  await cancel.click();
  await expect(cancel).toBeHidden();
  await expect(page.getByRole("button", { name: "Check", exact: true })).toBeEnabled();
  await expect(page.locator("[data-tool-live]")).toHaveText("Check cancelled.");
});

test("a live tool check with no answer for 60 seconds stops and says so", async ({ page }) => {
  await page.route("**/api/tools/live", () => {});
  await page.goto("/tools/redirect-checker");
  await page.getByLabel("Page URL").fill("https://shop.example/old");
  await page.getByRole("button", { name: "Check", exact: true }).click();
  await expect(page.getByRole("button", { name: "Checking…" })).toBeDisabled();
  await page.clock.runFor(61_000);
  await expect(page.locator("[data-tool-output]").getByText(/longer than 60 seconds/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Check", exact: true })).toBeEnabled();
  await expect(page.getByRole("button", { name: "Cancel" })).toBeHidden();
});
