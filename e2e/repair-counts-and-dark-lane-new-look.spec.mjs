import { expect, signIn, test, uniqueEmail } from "./fixtures.mjs";
import { busyReport, reportMenu } from "./support/report-session.mjs";

test.use({ reducedMotion: "reduce" });

test("the Repair board's five counts stay in one row at narrow desktop widths", async ({
  page,
  request,
  isMobile
}, testInfo) => {
  test.skip(isMobile, "the phone rule has its own test widths");
  await busyReport(page, request, testInfo, "board-counts-row");
  await page.setViewportSize({ width: 900, height: 900 });
  await reportMenu(page, "Repair board");
  const counts = page.locator(".team-board-summary > div:not(.team-board-zero)");
  await expect(counts).toHaveCount(5);
  const tops = await counts.evaluateAll((cells) => cells.map((cell) => Math.round(cell.getBoundingClientRect().top)));
  expect(new Set(tops).size).toBe(1);
});

test("a dark app page paints its kept scrollbar lane in the page's own colour", async ({ page, request }, testInfo) => {
  await signIn(page, request, uniqueEmail(testInfo, "dark-lane"), { look: "new" });
  await page.addInitScript(() => localStorage.setItem("seofixkit-appearance", "dark"));
  await page.goto("/beta/settings?look=new");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  const colours = () =>
    page.evaluate(() => [
      getComputedStyle(document.documentElement).backgroundColor,
      getComputedStyle(document.body).backgroundColor
    ]);
  await expect.poll(colours).toEqual(["rgb(11, 19, 30)", "rgb(11, 19, 30)"]);
});
