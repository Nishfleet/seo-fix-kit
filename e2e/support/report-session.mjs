import { expect, signInLinkFor, typeLikeAPerson, uniqueEmail } from "../fixtures.mjs";

/**
 * Signs a fresh account in through the new look and waits for Home.
 * @param {import("@playwright/test").Page} page
 * @param {import("@playwright/test").APIRequestContext} request
 * @param {import("@playwright/test").TestInfo} testInfo
 * @param {string} label
 * @returns {Promise<string>} the account's email
 */
export async function signIn(page, request, testInfo, label) {
  const email = uniqueEmail(testInfo, label);
  await page.goto("/beta?look=new");
  await page.getByLabel("Email").fill(email);
  await typeLikeAPerson(page);
  await page.getByRole("button", { name: "Email me a sign-in link" }).click();
  await page.goto(await signInLinkFor(request, email));
  await expect(page.getByRole("heading", { level: 1, name: "Home" })).toBeVisible();
  return email;
}

/**
 * Stores a report through the e2e server.
 * @param {import("@playwright/test").APIRequestContext} request
 * @param {object} data
 * @returns {Promise<string>} the report id
 */
export async function seed(request, data) {
  return (await (await request.post("/__e2e/reports", { data })).json()).id;
}

/**
 * Signs in, stores the busy fixture report and opens it in the new look.
 * @param {import("@playwright/test").Page} page
 * @param {import("@playwright/test").APIRequestContext} request
 * @param {import("@playwright/test").TestInfo} testInfo
 * @param {string} label
 * @returns {Promise<string>} the report id
 */
export async function busyReport(page, request, testInfo, label) {
  const email = await signIn(page, request, testInfo, label);
  const id = await seed(request, { ownerEmail: email, busy: true, reportUrl: "https://orbitbikes.example/" });
  await page.goto(`/beta/reports/${id}?look=new`);
  await expect(page.locator(".rnl-bands .nl-map-key")).toBeVisible();
  return id;
}

/**
 * Picks an item from the report header's More actions menu. A reload on a new-look sub-view lands on that view, which
 * has no report header, so when the view is already open there is nothing to pick.
 * @param {import("@playwright/test").Page} page
 * @param {string} item
 */
export async function reportMenu(page, item) {
  const header = page.locator(".report-header");
  const openView = page.getByRole("heading", { level: 1, name: item, exact: true });
  await expect(header.or(openView).first()).toBeVisible();
  if (await openView.isVisible()) return;
  await header.getByLabel("More actions").click();
  await page.locator(".report-menu-panel").getByRole("button", { name: item, exact: true }).click();
}

/**
 * Opens one tool's folded section in the new-look Insights view by its summary line, the way a person would.
 * @param {import("@playwright/test").Page} page
 * @param {string} name the tool's name on its summary line
 * @returns {Promise<import("@playwright/test").Locator>} the open section
 */
export async function openInsight(page, name) {
  const section = page
    .locator("#report-panel-insights .nl-insight")
    .filter({ has: page.locator("> summary > .nl-insight-label").getByText(name, { exact: true }) });
  const summary = section.locator("> summary");
  await expect(summary).toBeVisible();
  if ((await section.getAttribute("open")) === null) await summary.click();
  await expect(section).toHaveAttribute("open", "");
  return section;
}
