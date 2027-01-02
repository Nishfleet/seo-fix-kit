import { expect, signIn, test, uniqueEmail } from "./fixtures.mjs";

const HOST = "shop-number-one-with-a-really-long-name.international-outdoor-equipment-collective.example";

/** @param {import("@playwright/test").Page} page @param {import("@playwright/test").APIRequestContext} request
 * @param {import("@playwright/test").TestInfo} testInfo @param {string} label */
async function signedIn(page, request, testInfo, label) {
  const email = uniqueEmail(testInfo, label);
  await signIn(page, request, email, { look: "new" });
  return email;
}

test("a narrow window beside the sidebar keeps page paths whole by dropping H1 and Words", async ({
  page,
  request,
  isMobile
}, testInfo) => {
  test.skip(isMobile, "phones have their own column rules");
  const email = await signedIn(page, request, testInfo, "narrow-pages");
  await request.post("/__e2e/site", { data: { ownerEmail: email, host: "rows.example" } });
  await request.post("/__e2e/reports", { data: { ownerEmail: email, reportUrl: "https://rows.example/" } });
  await page.setViewportSize({ width: 900, height: 900 });
  await page.goto("/beta/sites/rows.example?look=new#pages");
  const table = page.getByRole("table", { name: "Pages in the latest audit" });
  await expect(table).toBeVisible();
  await expect(table.getByRole("columnheader", { name: "H1" })).toBeHidden();
  await expect(table.getByRole("columnheader", { name: "Words" })).toBeHidden();
  await page.setViewportSize({ width: 1024, height: 900 });
  await expect(table.getByRole("columnheader", { name: "H1" })).toBeVisible();
});

test("a very long hostname title starts each part after the last one, not on a line of its own", async ({
  page,
  request,
  isMobile
}, testInfo) => {
  test.skip(isMobile, "a phone title has room for about one part a line");
  const email = await signedIn(page, request, testInfo, "long-title");
  await request.post("/__e2e/site", { data: { ownerEmail: email, host: HOST } });
  await page.setViewportSize({ width: 900, height: 900 });
  await page.goto(`/beta/sites/${HOST}?look=new`);
  const title = page.getByRole("heading", { level: 1 });
  await expect(title).toContainText("collective");
  const lines = await title.evaluate((node) =>
    Math.round(node.getBoundingClientRect().height / parseFloat(getComputedStyle(node).lineHeight))
  );
  expect(lines).toBeLessThanOrEqual(3);
});

test("the note about Google's numbers is a link by more than its colour", async ({ page, request }, testInfo) => {
  await signedIn(page, request, testInfo, "google-note");
  await page.goto("/beta/sites?look=new");
  await page.locator(".sites-accounts summary").first().click();
  const link = page.getByRole("link", { name: "Why numbers can differ from Google" }).first();
  await expect(link).toHaveCSS("text-decoration-line", "underline");
});

test("the empty Home's sample site name is whole beside the sidebar", async ({ page, request, isMobile }, testInfo) => {
  test.skip(isMobile, "phones give the name its own row");
  await signedIn(page, request, testInfo, "sample-name");
  await page.setViewportSize({ width: 880, height: 900 });
  await page.goto("/beta?look=new");
  const name = page.locator(".nl-home-example .nl-host-cell");
  await expect(name).toHaveText("sample-store.example");
  expect(await name.evaluate((node) => node.scrollWidth - node.clientWidth)).toBeLessThanOrEqual(0);
});

test("the stacked list of signed-in devices has no lone column heading", async ({ page, request }, testInfo) => {
  await signedIn(page, request, testInfo, "lone-device");
  if (page.viewportSize().width > 600) await page.setViewportSize({ width: 900, height: 900 });
  await page.goto("/beta/settings/security?look=new");
  const sessions = page.getByRole("table", { name: "Active sessions" });
  await expect(sessions.getByText("This device", { exact: true })).toBeVisible();
  await expect(sessions.getByText("Device", { exact: true })).toBeHidden();
});
