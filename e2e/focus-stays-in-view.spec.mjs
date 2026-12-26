import { expect, test } from "./fixtures.mjs";
import { busyReport } from "./support/report-session.mjs";

/** @param {import("@playwright/test").Locator} locator @returns {Promise<boolean>} whether its middle is what a tap
 * there would reach */
const uncovered = (locator) =>
  locator.evaluate((element) => {
    const box = element.getBoundingClientRect();
    const hit = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
    return Boolean(hit) && (element === hit || element.contains(hit));
  });

test("on a phone, tabbing through a report never leaves focus under the tab bar", async ({
  page,
  request,
  isMobile
}, testInfo) => {
  test.skip(!isMobile, "the tab bar is a phone layout");
  await page.setViewportSize({ width: 390, height: 664 });
  await busyReport(page, request, testInfo, "focus-tabbar");
  await expect(page.locator(".finding-row-button").first()).toBeVisible();
  const covered = [];
  for (let step = 0; step < 40; step += 1) {
    await page.keyboard.press("Tab");
    const under = await page.evaluate(() => {
      const active = document.activeElement;
      const bar = document.querySelector(".app-tabbar").getBoundingClientRect();
      if (!active || active === document.body || active.closest(".app-tabbar")) return "";
      return active.getBoundingClientRect().bottom > bar.top + 1 ? active.textContent.trim().slice(0, 40) : "";
    });
    if (under) covered.push(under);
  }
  expect(covered).toEqual([]);
});

test("the first Tab on an app page shows the skip link over the shell", async ({ page, request }, testInfo) => {
  await busyReport(page, request, testInfo, "focus-skip");
  await page.goto("/beta/reports?look=new");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  const skip = page.getByRole("link", { name: "Skip to content" });
  await page.keyboard.press("Tab");
  await expect(skip).toBeFocused();
  await expect.poll(() => uncovered(skip)).toBe(true);
});

test("on a phone a toast never covers the control holding focus", async ({ page, request, isMobile }, testInfo) => {
  test.skip(!isMobile, "toasts span the screen on a phone");
  await page.setViewportSize({ width: 390, height: 664 });
  await busyReport(page, request, testInfo, "focus-toast");
  await page.goto("/beta/settings?look=new");
  const form = page.locator("form.regional-form");
  const format = form.getByLabel("Date format in emails");
  await expect(format).toBeVisible();
  const options = await format.locator("option").evaluateAll((items) => items.map((item) => item.value));
  const current = await format.inputValue();
  await format.selectOption(options.find((value) => value !== current));
  const save = form.getByRole("button", { name: "Save language and region" });
  await save.evaluate((element) => {
    element.scrollIntoView({ block: "end" });
    window.scrollBy(0, element.getBoundingClientRect().bottom - (window.innerHeight - 90));
  });
  await save.focus();
  await page.keyboard.press("Enter");
  await expect(page.locator(".toast")).toBeVisible();
  await expect(save).toBeFocused();
  await page.evaluate(
    () => new Promise((drawn) => window.requestAnimationFrame(() => window.requestAnimationFrame(drawn)))
  );
  expect(await uncovered(save), "while the toast still shows").toBe(true);
});
