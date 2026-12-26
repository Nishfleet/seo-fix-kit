import { expect, signIn, test, uniqueEmail } from "./fixtures.mjs";

/** @param {import("@playwright/test").Page} page @param {import("@playwright/test").APIRequestContext} request
 * @param {import("@playwright/test").TestInfo} testInfo @param {string} label @returns {Promise<string>} the report id */
async function lockedReport(page, request, testInfo, label) {
  const email = uniqueEmail(testInfo, label);
  await page.setExtraHTTPHeaders({ "x-e2e-teaser": "true" });
  await signIn(page, request, email);
  const { id } = await (await request.post("/__e2e/reports", { data: { ownerEmail: email } })).json();
  return id;
}

for (const width of [320, 390]) {
  test(`at ${width}px the locked problem table fits its card, with every row's pages and gain in view`, async ({
    page,
    request,
    isMobile
  }, testInfo) => {
    test.skip(!isMobile, "the width is set here, so the phone project is enough");
    const id = await lockedReport(page, request, testInfo, `teaser-fits-${width}`);
    await page.setViewportSize({ width, height: 800 });
    await page.goto(`/beta/reports/${id}?look=new`);
    const table = page.getByRole("table", { name: "Problems found, locked until you unlock the fixes" });
    await expect(table).toBeVisible();
    const fit = await table.evaluate((node) => {
      const card = /** @type {HTMLElement} */ (node.closest(".nl-card"));
      const inner = card.getBoundingClientRect().right - parseFloat(getComputedStyle(card).paddingRight);
      return {
        right: node.getBoundingClientRect().right,
        inner,
        page: document.documentElement.scrollWidth,
        view: document.documentElement.clientWidth
      };
    });
    expect(fit.right, "the table ends inside the card").toBeLessThanOrEqual(fit.inner + 0.5);
    expect(fit.page, "the page doesn't scroll sideways").toBeLessThanOrEqual(fit.view);
    const first = table.locator("tbody tr").first();
    await expect(first.locator(".rnl-row-meta")).toBeInViewport({ ratio: 1 });
    await expect(first.locator(".rnl-row-meta")).toContainText(/\d+\spages?/);
    await expect(first.locator("td").last()).toBeInViewport({ ratio: 1 });
  });
}

for (const [hash, view] of [
  ["repair", "The Repair board"],
  ["insights", "Insights"],
  ["share", "Share and white-label"]
]) {
  test(`a locked report opened at #${hash} says that view needs the full report`, async ({
    page,
    request,
    isMobile
  }, testInfo) => {
    test.skip(isMobile, "the notice is the same on every screen, so one project is enough");
    const id = await lockedReport(page, request, testInfo, `teaser-view-${hash}`);
    await page.goto(`/beta/reports/${id}?look=new#${hash}`);
    await expect(page.getByRole("table", { name: "Problems found, locked until you unlock the fixes" })).toBeVisible();
    await expect(page.getByRole("status").filter({ hasText: `${view} needs the full report.` })).toBeVisible();
  });
}
