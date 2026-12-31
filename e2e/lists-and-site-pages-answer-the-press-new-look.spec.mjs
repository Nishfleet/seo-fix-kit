import { expect, signIn, test, uniqueEmail } from "./fixtures.mjs";

const HOST = "rows.example";

/** @param {import("@playwright/test").Page} page @param {import("@playwright/test").APIRequestContext} request
 * @param {import("@playwright/test").TestInfo} testInfo @param {string} label */
async function auditedSite(page, request, testInfo, label) {
  const email = uniqueEmail(testInfo, label);
  await signIn(page, request, email, { look: "new" });
  await request.post("/__e2e/site", { data: { ownerEmail: email, host: HOST } });
  await request.post("/__e2e/reports", { data: { ownerEmail: email, reportUrl: `https://${HOST}/` } });
}

/** @param {import("@playwright/test").Page} page */
async function claimUnverified(page) {
  const status = await page.evaluate(() =>
    fetch("/api/sites/claim", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ host: "newshop.example" })
    }).then((response) => response.status)
  );
  expect(status).toBeLessThan(300);
}

test("a list search box draws one focus ring, its own", async ({ page, request }, testInfo) => {
  await auditedSite(page, request, testInfo, "one-ring");
  await page.goto("/beta/reports?look=new");
  const field = page.getByRole("searchbox", { name: "Search reports" });
  await field.focus();
  await expect(field).toHaveCSS("outline-style", "none");
  await expect(page.locator(".rl-search")).not.toHaveCSS("box-shadow", "none");
});

test("a site’s report row opens its report from any cell", async ({ page, request }, testInfo) => {
  await auditedSite(page, request, testInfo, "row-opens");
  await page.goto(`/beta/sites/${HOST}?look=new#reports`);
  const row = page.getByRole("table", { name: "Reports for this site" }).locator("tbody tr").first();
  await row.locator("td").nth(1).click();
  await expect(page).toHaveURL(/\/beta\/reports\/.+/);
});

test("Verify answers under the header, beside the button that was pressed", async ({ page, request }, testInfo) => {
  await signIn(page, request, uniqueEmail(testInfo, "verify-answer"), { look: "new" });
  await claimUnverified(page);
  await page.setViewportSize({ width: 390, height: 700 });
  await page.goto("/beta/sites/newshop.example?look=new");
  await expect(page.getByRole("heading", { name: "Verify that you own it" })).toBeVisible();
  await page.getByRole("button", { name: "Verify", exact: true }).first().click();
  const answer = page.locator("main .form-message.error");
  await expect(answer).toBeVisible();
  await expect(answer).toBeInViewport({ ratio: 1 });
});

test("a site’s page-map key shows no counts until the pages arrive", async ({ page, request }, testInfo) => {
  await auditedSite(page, request, testInfo, "no-false-zero");
  let release = () => {};
  const held = new Promise((resolve) => (release = resolve));
  await page.route(/\/api\/reports\/[^/?]+$/, async (route) => {
    await held;
    await route.continue();
  });
  await page.goto(`/beta/sites/${HOST}?look=new`);
  const key = page.getByRole("list", { name: "Key" });
  await expect(key).toContainText("Critical");
  await expect(key.locator(".nl-map-key-count")).toHaveCount(0);
  release();
  await expect(key.locator(".nl-map-key-count").first()).toBeVisible();
});

test("a closed audit drawer stays closed after a reload", async ({ page, request }, testInfo) => {
  await auditedSite(page, request, testInfo, "drawer-closed");
  await page.goto("/beta?look=new#new-audit");
  const drawer = page.getByRole("dialog", { name: "New audit" });
  await expect(drawer).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(drawer).toHaveCount(0);
  await expect(page).not.toHaveURL(/#new-audit/);
  await page.reload();
  await expect(
    page
      .getByRole("button", { name: "Run an audit" })
      .or(page.getByRole("link", { name: "Run an audit" }))
      .first()
  ).toBeVisible();
  await expect(drawer).toHaveCount(0);
});

test("phone webhook site choices and the Large crawl row are 40 px to press", async ({
  page,
  request,
  isMobile
}, testInfo) => {
  test.skip(!isMobile, "phone targets");
  const email = uniqueEmail(testInfo, "phone-targets-rows");
  await signIn(page, request, email, { look: "new" });
  await request.post("/__e2e/plan", { data: { ownerEmail: email, offerKey: "agency_workspace" } });
  for (const host of ["one-rows.example", "two-rows.example"])
    await request.post("/__e2e/site", { data: { ownerEmail: email, host } });
  await page.goto("/beta/developers/webhooks?look=new");
  const choice = page.getByRole("group", { name: "Only for these sites" }).locator("label").first();
  await expect(choice).toBeVisible();
  expect((await choice.boundingBox()).height).toBeGreaterThanOrEqual(40);
  await page.goto("/beta/sites/one-rows.example?look=new#settings");
  const crawl = page.locator("summary").filter({ hasText: "Large crawl" });
  await expect(crawl).toBeVisible();
  expect((await crawl.boundingBox()).height).toBeGreaterThanOrEqual(40);
});
