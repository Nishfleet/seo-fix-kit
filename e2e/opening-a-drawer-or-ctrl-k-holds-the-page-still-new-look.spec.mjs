import { expect, signIn, test, uniqueEmail } from "./fixtures.mjs";

test.use({ launchOptions: { ignoreDefaultArgs: ["--hide-scrollbars"] } });

/** @param {import("@playwright/test").Page} page @param {import("@playwright/test").APIRequestContext} request
 * @param {import("@playwright/test").TestInfo} testInfo @returns {Promise<string>} a report's id */
async function signedInReport(page, request, testInfo) {
  const email = uniqueEmail(testInfo, "lane");
  await signIn(page, request, email, { look: "new" });
  const { id } = await (await request.post("/__e2e/reports", { data: { ownerEmail: email, busy: true } })).json();
  return id;
}

/** @param {import("@playwright/test").Page} page where the page's right-hand things sit */
const places = (page) =>
  page.evaluate(() =>
    [".report-header-actions", ".app-main", ".app-main h1"].map((selector) => {
      const box = document.querySelector(selector).getBoundingClientRect();
      return [Math.round(box.left), Math.round(box.right)];
    })
  );

const laneWidth = (page) => page.evaluate(() => window.innerWidth - document.documentElement.clientWidth);

/** @param {import("@playwright/test").Locator} dialog */
const reachOf = (dialog) =>
  dialog.evaluate(async (element) => {
    await Promise.all(element.getAnimations().map((animation) => animation.finished));
    return Math.round(window.innerWidth - element.getBoundingClientRect().right);
  });

test.beforeEach(({ isMobile }) => {
  test.skip(isMobile, "phones draw overlay scrollbars, which take no room");
});

test("opening and closing Ctrl K or a problem’s drawer moves nothing on a page with a classic scrollbar", async ({
  page,
  request
}, testInfo) => {
  const id = await signedInReport(page, request, testInfo);
  await page.goto(`/beta/reports/${id}#problems`);
  await expect(page.locator(".report-header-actions")).toBeVisible();
  const row = page.locator("[data-shortcut-row]").first();
  await expect(row).toBeVisible();
  expect(await laneWidth(page), "this browser draws a scrollbar that takes room").toBeGreaterThan(0);
  const before = await places(page);

  await page.keyboard.press("ControlOrMeta+k");
  await expect(page.locator("dialog[open]")).toBeVisible();
  expect(await places(page), "Ctrl K open").toEqual(before);
  await page.keyboard.press("Escape");
  await expect(page.locator("dialog[open]")).toHaveCount(0);
  expect(await places(page), "Ctrl K closed").toEqual(before);

  await page.keyboard.press("j");
  await page.keyboard.press("Enter");
  const drawer = page.locator("dialog.side-panel[open]");
  await expect(drawer).toBeVisible();
  expect(await reachOf(drawer), "the drawer reaches the window's edge").toBe(0);
  expect(await places(page), "drawer open").toEqual(before);
  await page.keyboard.press("Escape");
  await expect(page.locator("dialog[open]")).toHaveCount(0);
  expect(await places(page), "drawer closed").toEqual(before);
});

test("a report opened on a problem’s address doesn’t shift when the drawer arrives", async ({
  page,
  request
}, testInfo) => {
  const id = await signedInReport(page, request, testInfo);
  await page.goto(`/beta/reports/${id}#problems`);
  await page.keyboard.press("j");
  await expect(page.locator("[data-shortcut-row]").first()).toBeVisible();
  await page.keyboard.press("j");
  await page.keyboard.press("Enter");
  await expect(page.locator("dialog.side-panel[open]")).toBeVisible();
  const address = page.url();
  expect(address).toContain("problem=");
  await page.addInitScript(() => {
    const seen = (window.shifts = []);
    new window.PerformanceObserver((list) => {
      for (const entry of list.getEntries()) if (!entry.hadRecentInput) seen.push(entry.value);
    }).observe({ type: "layout-shift", buffered: true });
  });
  await page.goto("/beta/reports");
  await page.goto(address);
  const drawer = page.locator("dialog.side-panel[open]");
  await expect(drawer).toBeVisible();
  expect(await reachOf(drawer)).toBe(0);
  const total = await page.evaluate(
    () =>
      new Promise((resolve) =>
        window.requestAnimationFrame(() =>
          window.requestAnimationFrame(() => resolve(window.shifts.reduce((a, b) => a + b, 0)))
        )
      )
  );
  expect(total, "layout shift while the report and its drawer arrive").toBeLessThan(0.01);
});
