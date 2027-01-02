import { expect, signIn, test, uniqueEmail } from "./fixtures.mjs";

const HOST = "shapes.example";

/** @param {import("@playwright/test").Page} page @param {string | RegExp} url */
async function hold(page, url) {
  let release = () => {};
  const held = new Promise((resolve) => (release = resolve));
  await page.route(url, async (route) => {
    await held;
    await route.continue();
  });
  return release;
}

/** @param {import("@playwright/test").Page} page @param {import("@playwright/test").APIRequestContext} request
 * @param {import("@playwright/test").TestInfo} testInfo @param {string} label */
async function account(page, request, testInfo, label) {
  const email = uniqueEmail(testInfo, label);
  await signIn(page, request, email, { look: "new" });
  await request.post("/__e2e/site", { data: { ownerEmail: email, host: HOST } });
  await request.post("/__e2e/reports", { data: { ownerEmail: email, reportUrl: `https://${HOST}/` } });
}

test("a site’s Reports and Pages tabs load as tables", async ({ page, request }, testInfo) => {
  await account(page, request, testInfo, "shape-site-tables");
  const releaseList = await hold(page, /\/api\/reports\?host=/);
  const releaseReport = await hold(page, /\/api\/reports\/[^/?]+$/);
  await page.goto(`/beta/sites/${HOST}?look=new#reports`);
  const reports = page.getByRole("status", { name: "Loading this site’s reports" });
  await expect(reports.locator("table thead th")).toHaveCount(5);
  releaseList();
  await expect(reports).toHaveCount(0);
  await page.getByRole("tab", { name: "Pages" }).click();
  const pages = page.getByRole("status", { name: "Loading pages" });
  await expect(pages.locator("table thead th")).toHaveCount(5);
  await expect(pages.locator(".rl-search")).toHaveCount(1);
  releaseReport();
  await expect(pages).toHaveCount(0);
});

test("Billing and Privacy load in as many groups and rows as they show", async ({ page, request }, testInfo) => {
  await account(page, request, testInfo, "shape-settings");
  const releaseBilling = await hold(page, "**/api/billing/summary");
  await page.goto("/beta/settings/billing?look=new");
  await expect(page.locator("#settings-panel .nl-skel-section")).toHaveCount(5);
  releaseBilling();
  const releaseSharing = await hold(page, "**/api/account/search-term-sharing");
  await page.goto("/beta/settings/privacy?look=new");
  const loading = page.getByRole("status", { name: "Loading privacy and data" });
  await expect(page.locator("#settings-panel > .nl-skel-section .email-updates-row")).toHaveCount(3);
  releaseSharing();
  await expect(loading).toHaveCount(0);
});

test("API keys and Webhooks with nothing yet load as their empty drawings", async ({ page, request }, testInfo) => {
  await signIn(page, request, uniqueEmail(testInfo, "shape-developers"), { look: "new" });
  for (const [tab, name] of [
    ["keys", "Loading API keys"],
    ["webhooks", "Loading webhooks"]
  ]) {
    const release = await hold(page, "**/api/developer");
    await page.goto(`/beta/developers/${tab}?look=new`);
    const loading = page.getByRole("status", { name });
    await expect(loading.locator(".app-empty-art")).toHaveCount(1);
    release();
    await expect(loading).toHaveCount(0);
    await page.unrouteAll({ behavior: "ignoreErrors" });
  }
});
