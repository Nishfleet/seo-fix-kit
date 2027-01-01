import { expect, signIn, test, uniqueEmail } from "./fixtures.mjs";
import { openView, trackedSite } from "./support/ai-visibility-site.mjs";

/** @param {import("@playwright/test").Page} page
 * @param {import("@playwright/test").APIRequestContext} request
 * @param {import("@playwright/test").TestInfo} testInfo */
async function shareView(page, request, testInfo) {
  const email = uniqueEmail(testInfo, "share-drawer-reload");
  await signIn(page, request, email, { look: "new" });
  await request.post("/__e2e/plan", { data: { ownerEmail: email, offerKey: "agency_workspace" } });
  const { id } = await (await request.post("/__e2e/reports", { data: { ownerEmail: email } })).json();
  await page.goto(`/beta/reports/${id}?look=new#share`);
}

for (const name of ["Client summary", "Proposal", "Branding", "Score badge"]) {
  test(`in the new look the ${name} share drawer survives a reload and stays closed once closed`, async ({
    page,
    request
  }, testInfo) => {
    await shareView(page, request, testInfo);
    await page.locator(".share-nl-row", { hasText: name }).click();
    const drawer = page.getByRole("dialog", { name });
    await expect(drawer).toBeVisible();
    await page.reload();
    await expect(drawer).toBeVisible();
    await drawer.getByRole("button", { name: "Close" }).click();
    await expect(drawer).toHaveCount(0);
    await expect(page).not.toHaveURL(/panel=/);
    await page.reload();
    await expect(page.locator(".share-nl-row", { hasText: name })).toBeVisible();
    await expect(drawer).toHaveCount(0);
  });
}

test("in the new look a segmented control that does not fit keeps to one line on the narrowest phones", async ({
  page,
  request
}, testInfo) => {
  await trackedSite(page, request, testInfo, "intent-narrow");
  await page.setViewportSize({ width: 320, height: 800 });
  const view = await openView(page, "Scores and trend");
  const filter = view.locator('.severity-filter[aria-label="Intent"]');
  await expect(filter).toBeVisible();
  const rows = await filter.evaluate(
    (node) =>
      new Set([...node.querySelectorAll("button")].map((button) => Math.round(button.getBoundingClientRect().top))).size
  );
  expect(rows).toBe(1);
  const last = filter.getByRole("button").last();
  await last.click();
  await expect(last).toHaveAttribute("aria-pressed", "true");
  const past = await last.evaluate(
    (button) => button.getBoundingClientRect().right - button.parentElement.getBoundingClientRect().right
  );
  expect(past).toBeLessThanOrEqual(1);
});

test("in the new look an empty record of fix verdicts draws the product like the other empty states", async ({
  page,
  request
}, testInfo) => {
  await trackedSite(page, request, testInfo, "verdicts-empty");
  await page.route("**/api/ai-visibility/fix-verdicts**", (route) =>
    route.fulfill({ json: { ok: true, windowDays: 28, verdicts: [] } })
  );
  const view = await openView(page, "Did a change move AI answers");
  await expect(view.getByText("No fixes or notes in the last 180 days.")).toBeVisible();
  await expect(view.locator('.app-empty-art[data-kind="answers"]')).toBeVisible();
});
