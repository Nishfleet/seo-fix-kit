import { expect, test } from "./fixtures.mjs";
import { seed, signIn } from "./support/report-session.mjs";

/** @param {import("@playwright/test").Page} page @param {string} key the tab the address names
 *   the tabs are on screen, as high as the page can bring them */
async function expectOnTabs(page, key) {
  await expect(page.locator(`#report-tab-${key}`)).toHaveAttribute("aria-selected", "true");
  const strip = page.getByRole("tablist", { name: "Report sections" });
  await expect(strip).toBeInViewport({ ratio: 1 });
  const short = () =>
    strip.evaluate((node) => {
      const left = document.documentElement.scrollHeight - window.innerHeight - window.scrollY;
      return Math.max(0, Math.min(left, node.getBoundingClientRect().top - window.innerHeight / 4));
    });
  await expect.poll(short, "the page is scrolled to the tabs").toBeLessThanOrEqual(1);
}

/** @param {import("@playwright/test").Page} page @param {import("@playwright/test").APIRequestContext} request
 * @param {import("@playwright/test").TestInfo} testInfo @param {string} label */
async function busy(page, request, testInfo, label) {
  const email = await signIn(page, request, testInfo, label);
  return seed(request, { ownerEmail: email, busy: true, reportUrl: "https://orbitbikes.example/" });
}

for (const key of ["history", "pages", "fixed"]) {
  test(`a cold-opened and a reloaded #${key} link land on the report’s tabs`, async ({ page, request }, testInfo) => {
    const id = await busy(page, request, testInfo, `land-${key}`);
    await page.goto(`/beta/reports/${id}?look=new#${key}`);
    await expectOnTabs(page, key);
    await page.mouse.wheel(0, -4000);
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
    await page.reload();
    await expectOnTabs(page, key);
  });
}

test("a report opened without a tab in its address stays at the top", async ({ page, request }, testInfo) => {
  const id = await busy(page, request, testInfo, "land-plain");
  await page.goto(`/beta/reports/${id}?look=new`);
  await expect(page.locator(".rnl-hero")).toBeVisible();
  await page.waitForLoadState("networkidle");
  expect(await page.evaluate(() => window.scrollY)).toBe(0);
});
