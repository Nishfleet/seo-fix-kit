import { expect, test } from "./fixtures.mjs";
import { busyReport, reportMenu } from "./support/report-session.mjs";

/** @description Before the app loads, records on every animation frame whether the Repair board shows and where the
 *   page is scrolled, so a frame that draws the board at the report's offset can be found afterwards.
 * @param {import("@playwright/test").Page} page */
async function recordScrollFrames(page) {
  await page.addInitScript(() => {
    /** @type {{ board: boolean, y: number }[]} */
    const frames = [];
    Object.defineProperty(window, "scrollFrames", { value: frames });
    const frame = () => {
      const board = document.getElementById("report-panel-repair");
      frames.push({ board: Boolean(board && board.getClientRects().length > 0), y: Math.round(window.scrollY) });
      window.requestAnimationFrame(frame);
    };
    window.requestAnimationFrame(frame);
  });
}

test("Back from the Repair board never draws the board at the report's scroll, and the report comes back where it was left", async ({
  page,
  request
}, testInfo) => {
  await recordScrollFrames(page);
  await busyReport(page, request, testInfo, "view-back-scroll");
  await page.evaluate(() => window.scrollTo(0, 500));
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(400);
  const left = await page.evaluate(() => window.scrollY);
  await page.evaluate(() => {
    window.location.hash = "repair";
  });
  await expect(page.getByRole("heading", { level: 1, name: "Repair board", exact: true })).toBeVisible();
  expect(await page.evaluate(() => window.scrollY), "the board opens at the top").toBe(0);

  await page.evaluate(() => {
    /** @type {any} */ (window).scrollFrames.length = 0;
  });
  await page.goBack();
  await expect(page.locator(".report-header")).toBeVisible();
  await page.evaluate(() => new Promise((resolve) => window.requestAnimationFrame(() => resolve(null))));
  const frames = await page.evaluate(() => /** @type {any} */ (window).scrollFrames.slice());
  expect(
    frames.filter((/** @type {{ board: boolean, y: number }} */ frame) => frame.board && frame.y > 0),
    "frames that draw the board scrolled"
  ).toEqual([]);
  expect(
    Math.abs((await page.evaluate(() => window.scrollY)) - left),
    "the report keeps where it was left"
  ).toBeLessThan(8);
});

test("leaving a view focuses a control on screen, even when the report's tabs sit below the fold", async ({
  page,
  request
}, testInfo) => {
  const { width } = page.viewportSize() || { width: 390 };
  await page.setViewportSize({ width, height: 640 });
  await busyReport(page, request, testInfo, "view-leave-focus");
  await page.evaluate(() => window.scrollTo(0, 0));
  await reportMenu(page, "Repair board");
  await expect(page.getByRole("heading", { level: 1, name: "Repair board", exact: true })).toBeFocused();
  await page.getByRole("navigation", { name: "Breadcrumb" }).getByRole("link", { name: "orbitbikes.example" }).click();
  await expect(page.locator(".report-header")).toBeVisible();
  const focused = page.locator(":focus");
  await expect(focused).toHaveCount(1);
  await expect(focused, "the focused control is on screen").toBeInViewport({ ratio: 0.9 });
});
