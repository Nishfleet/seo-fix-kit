import { expect, test } from "./fixtures.mjs";
import { busyReport } from "./support/report-session.mjs";

const modal = "dialog:modal";

test("a report shortcut pressed over an open drawer leaves the drawer in charge of the page", async ({
  page,
  request,
  isMobile
}, testInfo) => {
  test.skip(isMobile, "report shortcuts need a keyboard");
  const id = await busyReport(page, request, testInfo, "drawer-shortcut");
  const toFix = page.getByRole("tab", { name: /^To fix/ });
  const drawers = [
    [() => page.locator(".finding-row-button").first().click(), "dialog.problem-panel"],
    [() => page.goto(`/beta/reports/${id}?look=new&panel=branding#share`), "dialog.share-nl-panel"]
  ];

  for (const [open, selector] of /** @type {[() => Promise<unknown>, string][]} */ (drawers)) {
    await open();
    await expect(page.locator(selector)).toBeVisible();
    const address = page.url();
    for (const key of ["p", "b", "i"]) {
      await page.keyboard.press("g");
      await page.keyboard.press(key);
      expect(page.url()).toBe(address);
    }
    await page.keyboard.press("Escape");
    await expect(page.locator(modal)).toHaveCount(0);
  }

  await page.keyboard.press("g");
  await page.keyboard.press("f");
  await expect(toFix).toHaveAttribute("aria-selected", "true");
});

test("a drawer closes properly when its report view is switched away from under it", async ({
  page,
  request,
  isMobile
}, testInfo) => {
  test.skip(isMobile, "the jump menu opens from a keyboard here");
  await busyReport(page, request, testInfo, "drawer-jump");
  await page.locator(".finding-row-button").first().click();
  await expect(page.locator("dialog.problem-panel")).toBeVisible();

  await page.keyboard.press("ControlOrMeta+k");
  await page.getByRole("combobox", { name: "Jump to a client, site, report or page" }).fill("Pages");
  await page
    .getByRole("option", { name: /^Pages/ })
    .first()
    .click();

  const pages = page.getByRole("tab", { name: /^Pages/ });
  await expect(pages).toHaveAttribute("aria-selected", "true");
  await expect(page.locator(modal)).toHaveCount(0);
  await expect(page).not.toHaveURL(/problem=/);
  await page.getByRole("tab", { name: /^To fix/ }).click();
  await expect(page.locator(".finding-row-button").first()).toBeVisible();
  await expect(page.locator("dialog.problem-panel")).toHaveCount(0);
});

test("going Back past a report view closes the drawer open inside it", async ({ page, request }, testInfo) => {
  await busyReport(page, request, testInfo, "drawer-back-past-view");
  await page.locator(".report-header").getByLabel("More actions").click();
  await page.locator(".report-menu-panel").getByRole("button", { name: "Share and white-label" }).click();
  await page.locator(".share-nl-row").first().click();
  await expect(page.locator("dialog.share-nl-panel")).toBeVisible();

  await page.evaluate(() => window.history.go(-2));

  const toFix = page.getByRole("tab", { name: /^To fix/ });
  await expect(toFix).toHaveAttribute("aria-selected", "true");
  await expect(page.locator(modal)).toHaveCount(0);
  await page.getByRole("tab", { name: /^Pages/ }).click();
  await expect(page.getByRole("tab", { name: /^Pages/ })).toHaveAttribute("aria-selected", "true");
});
