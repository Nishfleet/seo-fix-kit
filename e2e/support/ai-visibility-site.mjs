import { expect, signInLinkFor, test, typeLikeAPerson, uniqueEmail } from "../fixtures.mjs";

/**
 * Signs a fresh account in, subscribes it to AI visibility, starts tracking a site and waits for the first answers.
 * @param {import("@playwright/test").Page} page
 * @param {import("@playwright/test").APIRequestContext} request
 * @param {import("@playwright/test").TestInfo} testInfo
 * @param {string} tag
 * @param {{ host?: string, competitors?: string }} [site]
 * @returns {Promise<string>} the account's email
 */
export async function trackedSite(
  page,
  request,
  testInfo,
  tag,
  { host = "acme-widgets.example", competitors = "globex.com, initech.io" } = {}
) {
  test.slow();
  const email = uniqueEmail(testInfo, tag);
  await page.goto("/beta");
  await page.getByLabel("Email").fill(email);
  await typeLikeAPerson(page);
  await page.getByRole("button", { name: "Email me a sign-in link" }).click();
  await page.goto(await signInLinkFor(request, email));
  await expect(page.getByRole("heading", { level: 1, name: "Home" })).toBeVisible();
  await request.post("/__e2e/ai-visibility/subscribe", { data: { ownerEmail: email } });
  await request.post("/__e2e/reports", { data: { ownerEmail: email } });
  await page.goto("/beta/ai-visibility?look=new");
  await page.getByLabel("Your site").fill(host);
  await page.getByLabel(/Competitors/).fill(competitors);
  await page.getByRole("button", { name: "Start tracking" }).click();
  await expect(page.getByText(/First check starts within 15 minutes\./)).toBeVisible();
  for (let tick = 0; tick < 4; tick += 1)
    await request.post("/__e2e/ai-visibility/tick", { data: { ownerEmail: email } });
  await page.goto("/beta/ai-visibility?look=new");
  await expect(page.getByRole("table", { name: "Each question, per engine" })).toBeVisible();
  return email;
}

/**
 * Opens one of the Insights views from the More actions menu.
 * @param {import("@playwright/test").Page} page
 * @param {string} name
 * @returns {Promise<import("@playwright/test").Locator>} the view's dialog
 */
export async function openView(page, name) {
  await page.getByRole("button", { name: "More actions" }).click();
  await page.getByRole("menuitem", { name: "Insights" }).click();
  await page
    .getByRole("dialog", { name: "Insights" })
    .getByRole("button", { name: new RegExp(`^${name}`) })
    .click();
  const dialog = page.getByRole("dialog", { name });
  await expect(dialog).toBeVisible();
  return dialog;
}

/**
 * Tracks a site whose brand no AI answer names.
 * @param {import("@playwright/test").Page} page
 * @param {import("@playwright/test").APIRequestContext} request
 * @param {import("@playwright/test").TestInfo} testInfo
 * @param {string} tag
 */
export const unnamedSite = (page, request, testInfo, tag) =>
  trackedSite(page, request, testInfo, tag, { host: "orbitbikes.example", competitors: "Velocity Cycles, Trailhaus" });

/**
 * The widths a test walks through: two phone widths on the mobile project, the project's own width otherwise.
 * @param {boolean} isMobile
 */
export const phoneWidths = (isMobile) => (isMobile ? [412, 360] : [null]);

/**
 * Resizes the page to a width, or leaves it when the width is null.
 * @param {import("@playwright/test").Page} page
 * @param {number | null} width
 */
export async function atWidth(page, width) {
  if (width) await page.setViewportSize({ width, height: 860 });
}
