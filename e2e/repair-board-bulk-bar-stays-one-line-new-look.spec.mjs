import { expect, test } from "./fixtures.mjs";
import { busyReport, reportMenu } from "./support/report-session.mjs";

test.use({ reducedMotion: "reduce" });

/** @param {import("@playwright/test").Page} page @param {import("@playwright/test").TestInfo} testInfo
 * @param {string} label @param {number} picked */
async function pickRows(page, testInfo, label, picked) {
  await busyReport(page, page.request, testInfo, label);
  await reportMenu(page, "Repair board");
  const rows = page.locator(".team-repair-panel .issue-board-row");
  for (let at = 0; at < picked; at += 1) await rows.nth(at).getByRole("checkbox").check();
  const bar = page.getByRole("toolbar", { name: `${picked} problems selected` });
  await expect(bar).toBeVisible();
  return { rows, bar };
}

/** @description The spread between the highest and lowest top edge of the bar's visible controls, in px.
 * @param {import("@playwright/test").Locator} bar */
const controlRowSpread = (bar) =>
  bar.evaluate((root) => {
    const tops = [...root.querySelectorAll("select, input, button")]
      .filter((control) => control.checkVisibility() && !control.closest("[role='menu']"))
      .map((control) => control.getBoundingClientRect())
      .map((box) => box.top + box.height / 2);
    return Math.round(Math.max(...tops) - Math.min(...tops));
  });

/** @description The pairs of the bar's visible controls that overlap side by side, by their text.
 * @param {import("@playwright/test").Locator} bar */
const crowdedControls = (bar) =>
  bar.evaluate((root) => {
    const boxes = [...root.querySelectorAll("select, input, button")]
      .filter((control) => control.checkVisibility() && !control.closest("[role='menu']"))
      .map((control) => ({
        name: control.getAttribute("aria-label") || control.textContent?.trim() || control.tagName,
        box: control.getBoundingClientRect()
      }))
      .sort((one, two) => one.box.left - two.box.left);
    return boxes.flatMap((item, at) =>
      at > 0 && item.box.left < boxes[at - 1].box.right - 1 ? [`${boxes[at - 1].name} / ${item.name}`] : []
    );
  });

/** @description The pairs of the bar's visible controls that overlap each other on any row, by their text.
 * @param {import("@playwright/test").Locator} bar */
const crowdedRows = (bar) =>
  bar.evaluate((root) => {
    const boxes = [...root.querySelectorAll("select, input, button")]
      .filter((control) => control.checkVisibility() && !control.closest("[role='menu']"))
      .map((control) => ({
        name: control.getAttribute("aria-label") || control.textContent?.trim() || control.tagName,
        box: control.getBoundingClientRect()
      }));
    return boxes.flatMap((item, at) =>
      boxes
        .slice(at + 1)
        .filter(
          (other) =>
            item.box.left < other.box.right - 1 &&
            other.box.left < item.box.right - 1 &&
            item.box.top < other.box.bottom - 1 &&
            other.box.top < item.box.bottom - 1
        )
        .map((other) => `${item.name} / ${other.name}`)
    );
  });

/** @param {import("@playwright/test").Locator} a @param {import("@playwright/test").Locator} b */
async function overlaps(a, b) {
  const [one, two] = [await a.boundingBox(), await b.boundingBox()];
  if (!one || !two) return false;
  return (
    one.x < two.x + two.width && two.x < one.x + one.width && one.y < two.y + two.height && two.y < one.y + one.height
  );
}

test("the desktop bulk bar keeps its controls on one line wherever they fit whole, with a count, an error or an armed Ignore", async ({
  page
}, testInfo) => {
  test.skip(testInfo.project.name === "mobile", "the phone bar opens its fields below on purpose");
  const { bar } = await pickRows(page, testInfo, "bulk-one-line", 2);
  for (const width of [1440, 1366, 1280, 1060, 820]) {
    await page.setViewportSize({ width, height: 900 });
    expect(await controlRowSpread(bar), `one line of controls at ${width}`).toBeLessThanOrEqual(2);
    expect(await crowdedControls(bar), `no control sits on another at ${width}`).toEqual([]);
    const box = await bar.boundingBox();
    expect(box?.height, `one control high at ${width}`).toBeLessThanOrEqual(width > 860 ? 56 : 60);
    const word = await bar.getByText("selected", { exact: false }).boundingBox();
    expect(word?.width, `the count says what it counts at ${width}`).toBeGreaterThan(30);
  }

  for (const width of [1059, 1024, 1023, 960, 901]) {
    await page.setViewportSize({ width, height: 900 });
    expect(await controlRowSpread(bar), `one line of controls at ${width}`).toBeLessThanOrEqual(2);
    expect((await bar.boundingBox())?.height, `one control high at ${width}`).toBeLessThanOrEqual(56);
    await expect(bar.getByRole("button", { name: "Actions", exact: true })).toBeVisible();
    await expect(bar.getByRole("button", { name: "Clear", exact: true })).toBeVisible();
  }
  await bar.getByRole("button", { name: "Actions", exact: true }).click();
  await expect(bar.getByLabel("Due date")).toBeVisible();
  await expect(bar.getByRole("button", { name: "Set due" })).toBeVisible();
  await bar.getByRole("button", { name: "Hide actions" }).click();
  await expect(bar.getByLabel("Due date")).toBeHidden();

  await page.setViewportSize({ width: 721, height: 900 });
  const date = await bar.getByLabel("Due date").evaluate((input) => {
    const whole = /** @type {HTMLInputElement} */ (input.cloneNode());
    whole.style.cssText = "position:absolute;width:auto;min-width:0";
    input.parentElement.append(whole);
    const short = whole.getBoundingClientRect().width - input.getBoundingClientRect().width;
    whole.remove();
    return short;
  });
  expect(date, "the date field is as wide as a whole date at 721").toBeLessThanOrEqual(1);

  for (const width of [900, 721]) {
    await page.setViewportSize({ width, height: 900 });
    expect(await crowdedRows(bar), `no control sits on another at ${width}`).toEqual([]);
    const box = await bar.boundingBox();
    expect(box?.height, `two controls high at most at ${width}`).toBeLessThanOrEqual(108);
  }

  await page.setViewportSize({ width: 1060, height: 900 });
  await bar.getByRole("button", { name: "Set due" }).click();
  await expect(bar.getByText("Pick a due date first.")).toBeVisible();
  expect(await controlRowSpread(bar), "the due error sits on its own line under the controls").toBeLessThanOrEqual(2);

  await bar.getByRole("button", { name: "More actions" }).click();
  const menu = bar.getByRole("menu");
  await menu.getByRole("menuitem", { name: "Ignore", exact: true }).click();
  await expect(menu.getByRole("menuitem", { name: "Ignore 2 problems" })).toBeFocused();
  expect(await controlRowSpread(bar), "an armed Ignore never adds a row to the bar").toBeLessThanOrEqual(2);
});

test("the bulk bar's More menu works from the keyboard", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name === "mobile", "the phone bar lists every action once opened");
  const { bar } = await pickRows(page, testInfo, "bulk-more-keys", 2);
  const more = bar.getByRole("button", { name: "More actions" });
  await expect(more).toHaveAttribute("aria-haspopup", "menu");
  await expect(more).toHaveAttribute("aria-expanded", "false");
  await more.focus();
  await page.keyboard.press("ArrowDown");
  const menu = bar.getByRole("menu", { name: "More actions" });
  await expect(menu).toBeVisible();
  await expect(more).toHaveAttribute("aria-expanded", "true");
  const items = menu.getByRole("menuitem");
  const names = await items.allTextContents();
  expect(names).toEqual(expect.arrayContaining(["Draft fixes", "Ignore"]));
  const opensOn = menu.locator('[role="menuitem"]:not([aria-disabled="true"])').first();
  await expect(opensOn, "the menu opens on its first item that can be picked").toBeFocused();
  const at = await items.evaluateAll((all) => all.indexOf(/** @type {Element} */ (document.activeElement)));
  await page.keyboard.press("ArrowDown");
  await expect(items.nth(at + 1)).toBeFocused();
  await page.keyboard.press("End");
  await expect(items.last()).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(items.first(), "the arrows wrap round").toBeFocused();
  await page.keyboard.press("Escape");
  await expect(menu).toBeHidden();
  await expect(more).toBeFocused();
  await expect(bar, "Esc closes the menu, not the selection").toBeVisible();

  await page.keyboard.press("Enter");
  await expect(opensOn).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(menu, "Tab leaves the menu and closes it").toBeHidden();
});

test("a toast sits above the open bulk bar instead of over its actions, and clear of the sidebar", async ({
  page
}, testInfo) => {
  const { rows, bar } = await pickRows(page, testInfo, "bulk-toast-clear", 2);
  const openActions = async () => {
    if (testInfo.project.name === "mobile") await bar.getByRole("button", { name: "Actions" }).click();
  };
  await openActions();
  await bar.getByLabel("Due date").fill("2030-01-15");
  await bar.getByRole("button", { name: "Set due" }).click();
  const notices = page.getByRole("region", { name: "Notifications" });
  await expect(notices.getByText("Set the due date on 2 problems.")).toBeVisible();
  await expect(bar).toBeHidden();
  for (let at = 0; at < 2; at += 1) await rows.nth(at).getByRole("checkbox").check();
  await expect(bar).toBeVisible();
  await openActions();
  await expect(notices.getByText("Set the due date on 2 problems.")).toBeVisible();
  await expect.poll(() => overlaps(notices, bar), { message: "the toast never covers the bar" }).toBe(false);

  if (testInfo.project.name === "mobile") return;
  const sidebar = await page.locator(".app-sidebar").boundingBox();
  const shown = await notices.boundingBox();
  expect(shown && sidebar && shown.x, "the toast starts right of the sidebar").toBeGreaterThanOrEqual(
    (sidebar?.x || 0) + (sidebar?.width || 0)
  );
});
