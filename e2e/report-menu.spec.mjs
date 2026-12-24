import { expect, test } from "./fixtures.mjs";
import { busyReport, reportMenu } from "./support/report-session.mjs";

test("the report menu names each Excel download, groups its items and stays inside the screen", async ({
  page,
  request,
  isMobile
}, testInfo) => {
  await busyReport(page, request, testInfo, "r4-menu");
  const trigger = page.locator(".report-header").getByLabel("More actions");
  const panel = page.locator(".report-header .report-menu-panel");
  await trigger.click();
  await expect(panel).toBeVisible();
  await expect(panel.getByRole("link", { name: "Download report (Excel)", exact: true })).toHaveCount(1);
  await expect(panel.getByRole("button", { name: "Download this list (Excel)", exact: true })).toHaveCount(1);
  await expect(panel.getByText("Download Excel", { exact: true })).toHaveCount(0);
  for (const label of ["Views", "Whole report", "This list"])
    await expect(panel.getByText(label, { exact: true })).toBeVisible();
  await expect(panel).toHaveCSS("overflow-y", "auto");
  const viewport = page.viewportSize() || { width: 0, height: 0 };
  const box = (await panel.boundingBox()) || { x: 0, y: 0, width: 0, height: 99999 };
  expect(box.y + box.height).toBeLessThanOrEqual(viewport.height);
  expect(box.x + box.width).toBeLessThanOrEqual(viewport.width);
  const scrim = page.locator(".report-header .report-menu-scrim");
  if (isMobile) {
    const bar = (await page.locator(".app-tabbar").boundingBox()) || { y: 0 };
    expect(box.y + box.height).toBeLessThanOrEqual(bar.y);
    await expect(scrim).toBeVisible();
    expect(await scrim.evaluate((element) => getComputedStyle(element).backgroundColor)).not.toBe("rgba(0, 0, 0, 0)");
    const last = panel.locator(".report-menu-field").last();
    await last.scrollIntoViewIfNeeded();
    const lastBox = (await last.boundingBox()) || { y: 99999, height: 0 };
    expect(lastBox.y + lastBox.height).toBeLessThanOrEqual(bar.y + 1);
  } else {
    await expect(scrim).toBeHidden();
  }

  await page.keyboard.press("Escape");
  await expect(panel).toBeHidden();
  await expect(trigger).toBeFocused();

  await trigger.click();
  await expect(panel).toBeVisible();
  if (isMobile) {
    await page.mouse.click(Math.round(viewport.width / 2), 20);
    await expect(panel).toBeHidden();
    await expect(trigger).toBeFocused();
  } else {
    await page.locator(".report-header h1").click();
    await expect(panel).toBeHidden();
  }
});

test("the report menu fills the room under its button and arrow keys move through its items", async ({
  page,
  request,
  isMobile
}, testInfo) => {
  await busyReport(page, request, testInfo, "r5-menu");
  const trigger = page.locator(".report-header").getByLabel("More actions");
  const panel = page.locator(".report-header .report-menu-panel");
  await trigger.focus();
  await page.keyboard.press("Enter");
  await expect(panel).toBeVisible();
  const items = panel.locator("a[href], button:not([disabled]), select:not([disabled])");
  await expect(items.first(), "opening from the keyboard focuses the first item").toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(items.nth(1)).toBeFocused();
  await page.keyboard.press("ArrowUp");
  await expect(items.first()).toBeFocused();
  await page.keyboard.press("ArrowUp");
  await expect(items.last()).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(items.first()).toBeFocused();
  await page.keyboard.press("End");
  await expect(items.last()).toBeFocused();
  await page.keyboard.press("Home");
  await expect(items.first()).toBeFocused();
  if (!isMobile) {
    const viewport = page.viewportSize() || { width: 0, height: 0 };
    const box = (await panel.boundingBox()) || { y: 0, height: 0 };
    expect(box.y + box.height).toBeLessThanOrEqual(viewport.height);
    expect(box.y + box.height).toBeGreaterThan(viewport.height - 24);
    expect(await panel.evaluate((element) => element.scrollHeight > element.clientHeight)).toBe(true);
  }
  await page.keyboard.press("Escape");
  await expect(panel).toBeHidden();
  await expect(trigger).toBeFocused();
});

test("Share and white-label keeps one green button: the header download turns secondary", async ({
  page,
  request
}, testInfo) => {
  await busyReport(page, request, testInfo, "r6-share-green");
  const header = page.locator(".report-header-actions > .app-button").first();
  await expect(header).toBeVisible();
  const green = await header.evaluate((element) => getComputedStyle(element).backgroundColor);
  await reportMenu(page, "Share and white-label");
  await expect(page.getByRole("heading", { level: 2, name: "Share and white-label", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Create link" })).toHaveCSS("background-color", green);
  await expect(header).not.toHaveCSS("background-color", green);
});

test("the shortcuts sheet names the Repair board and Insights views without calling them tabs", async ({
  page,
  request,
  isMobile
}, testInfo) => {
  test.skip(isMobile, "keyboard shortcuts are for desktop");
  await busyReport(page, request, testInfo, "r6-shortcuts");
  await page.locator("body").press("?");
  const sheet = page.getByRole("dialog", { name: "Keyboard shortcuts" });
  await expect(sheet).toBeVisible();
  await expect(sheet.getByText("Repair board", { exact: true })).toBeVisible();
  await expect(sheet.getByText("Insights", { exact: true })).toBeVisible();
  await expect(sheet.getByText(/Repair board tab|Insights tab/)).toHaveCount(0);
});
