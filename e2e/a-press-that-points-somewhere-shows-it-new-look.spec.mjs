import { expect, test } from "./fixtures.mjs";
import { busyReport, seed, signIn } from "./support/report-session.mjs";

/** @description A short window, so what the press points at starts below the fold. */
async function shorten(page) {
  await page.setViewportSize({ width: page.viewportSize().width, height: 480 });
}

test("History in the score card brings the History tab into view", async ({ page, request }, testInfo) => {
  const email = await signIn(page, request, testInfo, "points-history");
  const reportUrl = "https://orbitbikes.example/";
  await seed(request, { ownerEmail: email, busy: true, reportUrl, daysAgo: 8, score: 50 });
  const id = await seed(request, { ownerEmail: email, busy: true, reportUrl, score: 60 });
  await page.goto(`/beta/reports/${id}?look=new`);
  await shorten(page);
  await page.getByRole("button", { name: "History", exact: true }).filter({ visible: true }).first().click();
  const tab = page.getByRole("tab", { name: /^History/, selected: true });
  await expect(tab).toBeVisible();
  await expect
    .poll(async () => (await tab.boundingBox())?.y, { message: "the tabs are scrolled to the top" })
    .toBeLessThan(240);
  await expect(tab, "focus follows to the tab, not left on the link above the window").toBeFocused();
});

test("Get the fix files pressed on another tab brings the Fix Pack card into view", async ({
  page,
  request
}, testInfo) => {
  await busyReport(page, request, testInfo, "points-fix-pack");
  await page.getByRole("tab", { name: /^Pages/ }).click();
  await expect(page.getByRole("tab", { name: /^Pages/, selected: true })).toBeVisible();
  await shorten(page);
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.getByRole("button", { name: "Get the fix files" }).click();
  await expect(page.getByRole("tab", { name: /^To fix/, selected: true })).toBeVisible();
  await expect(page.locator("#fix-pack-buy")).toBeFocused();
  await expect(page.locator("#fix-pack")).toBeInViewport({ ratio: 0.5 });
});
