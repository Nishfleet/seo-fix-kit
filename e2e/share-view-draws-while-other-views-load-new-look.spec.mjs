import { expect, signIn, test, uniqueEmail } from "./fixtures.mjs";
import { holdRequests } from "./layout-shift.mjs";

/**
 * @param {import("@playwright/test").Page} page
 * @returns {Promise<{ start: () => void, release: () => void }>} holds every script the page asks for between `start`
 *   and `release`, as a slow connection holds the code of the report's other views
 */
async function holdLaterScripts(page) {
  let holding = false;
  /** @type {(() => void)[]} */
  const held = [];
  await page.route(/\/assets\/[\w-]+\.js$/, async (route) => {
    if (holding) await new Promise((resolve) => held.push(() => resolve(undefined)));
    await route.continue();
  });
  return {
    start: () => (holding = true),
    release: () => {
      holding = false;
      held.splice(0).forEach((release) => release());
    }
  };
}

test("in the new look the Share view draws its send form and sharing list while the report's other views are still fetching their code", async ({
  page,
  request,
  browser
}, testInfo) => {
  const email = uniqueEmail(testInfo, "share-other-views");
  await signIn(page, request, email, { look: "new" });
  await request.post("/__e2e/plan", { data: { ownerEmail: email, offerKey: "agency_workspace" } });
  const { id } = await (
    await request.post("/__e2e/reports", {
      data: { ownerEmail: email, busy: true, reportUrl: "https://orbitbikes.example/" }
    })
  ).json();
  await request.post("/__e2e/paid-fix-pack", { data: { ownerEmail: email, reportId: id } });
  const context = await browser.newContext({ ...testInfo.project.use, serviceWorkers: "block" });
  await context.addCookies(await page.context().cookies());
  const fresh = await context.newPage();
  await fresh.addInitScript(() => localStorage.setItem("seofixkit-look", "new"));
  const scripts = await holdLaterScripts(fresh);
  const releaseReport = await holdRequests(fresh, new RegExp(`/api/reports/${id}$`));
  const viewCode = fresh.waitForResponse(/\/assets\/ReportView-[\w-]+\.js$/);
  await fresh.goto(`/beta/reports/${id}#share`);
  await viewCode;
  scripts.start();
  releaseReport();
  await expect(fresh.getByRole("button", { name: "Create link" })).toBeVisible();
  await expect(fresh.getByRole("heading", { name: "More ways to share" })).toBeVisible();
  await expect(fresh.locator(".share-nl-row-state").first()).not.toBeEmpty();
  scripts.release();
  await context.close();
});
