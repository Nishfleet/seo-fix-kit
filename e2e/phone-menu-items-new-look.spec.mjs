import { expect, test } from "./fixtures.mjs";
import { trackedSite } from "./support/ai-visibility-site.mjs";
import { busyReport, reportMenu } from "./support/report-session.mjs";

test.skip(({ isMobile }) => !isMobile, "40px is the phone target");

/** @param {import("@playwright/test").Locator} menu @returns {Promise<string[]>} the menu's items under 40px high */
async function shortItems(menu) {
  await expect(menu).toBeVisible();
  return menu
    .locator('a, button, select, summary, label:has(input), [role^="menuitem"], [role="option"]')
    .evaluateAll((items) =>
      items
        .map((item) => ({ item, height: item.getBoundingClientRect().height }))
        .filter(({ height }) => height > 0 && height < 39.5)
        .map(({ item, height }) => `${item.className} "${item.textContent.trim().slice(0, 30)}" ${height}px`)
    );
}

test("on a phone every item of the report's menus and the search results is 40px high", async ({
  page,
  request
}, testInfo) => {
  const id = await busyReport(page, request, testInfo, "menu-targets");
  const open = page.locator(".report-menu-panel:visible, .menu-button-menu:visible");

  await page.locator(".report-header").getByLabel("More actions").click();
  expect.soft(await shortItems(open), "report actions").toEqual([]);
  await page.keyboard.press("Escape");

  await page.locator(".rnl-pill-summary").first().click();
  expect.soft(await shortItems(open), "filter").toEqual([]);
  await page.keyboard.press("Escape");

  await page.goto(`/beta/reports/${id}?look=new#pages`);
  await expect(page.locator(".page-summary-card").first()).toBeVisible();
  for (const summary of await page.locator("#report-panel-pages details.report-menu > summary:visible").all()) {
    await summary.click();
    expect.soft(await shortItems(open), `pages: ${await summary.textContent()}`).toEqual([]);
    await summary.click();
  }

  await page.goto(`/beta/reports/${id}?look=new`);
  await reportMenu(page, "Repair board");
  const board = page.locator(".team-repair-panel");
  await expect(board.locator(".issue-board-tick").first()).toBeVisible();
  for (const summary of await board.locator("details.report-menu > summary:visible").all()) {
    await summary.click();
    expect.soft(await shortItems(open), `board: ${await summary.textContent()}`).toEqual([]);
    await summary.click();
  }
  await page.goto("/beta?look=new");
  await page
    .getByRole("button", { name: /Search/ })
    .first()
    .click();
  const search = page.locator(".command-menu");
  await expect(search.getByRole("option").first()).toBeVisible();
  expect.soft(await shortItems(search), "search, resting").toEqual([]);
  await search.getByRole("combobox").fill("orbit");
  await expect(search.locator(".command-nl-sub").first()).toBeVisible();
  expect.soft(await shortItems(search), "search, sites").toEqual([]);
});

test("on a phone every item of the AI visibility menu is 40px high", async ({ page, request }, testInfo) => {
  await trackedSite(page, request, testInfo, "menu-targets-ai");
  await page.getByRole("button", { name: "More actions" }).click();
  expect(await shortItems(page.locator(".menu-button-menu"))).toEqual([]);
});
