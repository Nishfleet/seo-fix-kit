import { expect, test } from "./fixtures.mjs";
import { FREE_TOOLS } from "../shared/free-tools/catalog.js";
import { LIVE_TOOL_SLUGS } from "../shared/free-tools/live-slugs.js";

const GENERATORS = FREE_TOOLS.filter((tool) => tool.generate && !LIVE_TOOL_SLUGS.includes(tool.slug)).map(
  (tool) => tool.slug
);

const recordAnnouncements = (page) =>
  page.evaluate(() => {
    const live = document.querySelector("[data-tool-live]");
    window.said = [];
    new window.MutationObserver(() => window.said.push(live.textContent)).observe(live, { childList: true });
  });

const said = (page) => page.evaluate(() => window.said.filter(Boolean));

test.use({ allowFailedRequests: true });

for (const look of ["new", "old"]) {
  test(`Clear leaves every generator without errors and announces that it cleared, ${look} look`, async ({ page }) => {
    test.slow();
    for (const slug of GENERATORS) {
      await page.goto(`/tools/${slug}?look=${look}`);
      await page.waitForLoadState("networkidle");
      await page.getByRole("button", { name: "Example", exact: true }).click();
      await page.getByRole("button", { name: "Clear", exact: true }).click();
      await expect(page.locator("[data-tool-live]"), slug).toHaveText("Cleared.");
      await expect(page.locator("[data-tool-output] :is(.has-errors, .note-error)"), slug).toHaveCount(0);
      await expect(page.locator("[data-tool-form] .tool-field-error:visible"), slug).toHaveCount(0);
    }
  });
}

test("a generator emptied by hand asks for details, and shows errors again once something is typed", async ({
  page
}) => {
  await page.goto("/tools/meta-tags?look=new");
  await page.waitForLoadState("networkidle");
  await page.getByRole("button", { name: "Clear", exact: true }).click();
  const status = page.locator("[data-tool-output] .tool-status");
  await expect(status).toHaveText("Waiting for input");
  await page.getByLabel("Page title").fill("Trail running shoes");
  await expect(status).toHaveText("1 thing to fix");
  await page.getByLabel("Page title").fill("");
  await expect(status).toHaveText("Waiting for input");
});

test("Copy is announced by every generator that offers it", async ({ page, context, isMobile }) => {
  test.skip(isMobile, "clipboard permissions are desktop-only in Playwright");
  test.slow();
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  let offered = 0;
  for (const slug of GENERATORS) {
    await page.goto(`/tools/${slug}?look=new`);
    await page.waitForLoadState("networkidle");
    await page.getByRole("button", { name: "Example", exact: true }).click();
    const copy = page.locator("[data-tool-output] [data-copy]");
    if (!(await copy.count())) continue;
    offered += 1;
    await copy.click();
    await expect(page.locator("[data-tool-live]"), slug).toHaveText("Copied");
  }
  expect(offered).toBeGreaterThanOrEqual(10);
});

for (const slug of LIVE_TOOL_SLUGS) {
  test(`${slug} announces Cleared on Clear and leaves a refused address to its field alert`, async ({ page }) => {
    await page.route("**/api/tools/live", (route) =>
      route.fulfill({ status: 400, json: { error: "That address can’t be checked." } })
    );
    await page.goto(`/tools/${slug}?look=new`);
    await page.waitForLoadState("networkidle");
    await recordAnnouncements(page);
    const address = page.locator("#tool-url");
    const alert = page.locator("#tool-url-error");
    const check = page.getByRole("button", { name: "Check", exact: true });

    await address.pressSequentially("not a url");
    await check.click();
    await expect(alert).toHaveText("Enter a valid public website URL.");
    await expect(page.locator("[data-tool-live]")).toHaveText("");
    expect(await said(page)).toEqual([]);

    await address.fill("https://shop.example/");
    await check.click();
    await expect(alert).toHaveText("That address can’t be checked.");
    await expect(page.locator("[data-tool-live]")).toHaveText("");
    expect((await said(page)).filter((text) => text !== "Checking…")).toEqual([]);

    await page.getByRole("button", { name: "Clear", exact: true }).click();
    await expect(page.locator("[data-tool-live]")).toHaveText("Cleared.");
    await expect(alert).toBeHidden();
    await expect(address).not.toHaveAttribute("aria-invalid", "true");
    expect(await said(page)).not.toContain("Updated.");
  });
}

test("the redirect generator copies the shown file while its code is still loading, then catches up", async ({
  page,
  context,
  isMobile
}) => {
  test.skip(isMobile, "clipboard permissions are desktop-only in Playwright");
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  let release;
  const held = new Promise((resolve) => (release = resolve));
  await page.route(/\/assets\/redirects-[^/]*\.js$/, async (route) => {
    await held;
    await route.continue();
  });
  await page.goto("/tools/redirects?look=new", { waitUntil: "commit" });
  await page.locator("[data-copy]").waitFor();
  const shown = await page.locator("[data-code]").textContent();
  await expect(async () => {
    await page.locator("[data-copy]").click();
    await expect(page.locator("[data-tool-live]")).toHaveText("Copied", { timeout: 500 });
  }).toPass();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(shown);
  await page.locator("[data-tool-form] textarea").fill("/held-back /caught-up");
  await expect(page.locator("[data-tool-output] .tool-status")).toHaveText("Loading…");
  await expect(page.locator("[data-copy]")).toBeDisabled();
  release();
  await expect(page.locator("[data-code]")).toContainText("caught-up");
});

test("the redirect generator says so when its code cannot load", async ({ page }) => {
  await page.route(/\/assets\/redirects-[^/]*\.js$/, (route) => route.abort());
  await page.goto("/tools/redirects?look=new");
  await expect(page.locator("[data-tool-output]")).toHaveText(/This tool could not load\. Reload the page\./);
});
