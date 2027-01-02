import { expect, signIn, test, uniqueEmail } from "./fixtures.mjs";
import { busyReport } from "./support/report-session.mjs";

test.use({ reducedMotion: "reduce" });

test("a section picked on the report's map stays picked through a reload, and clearing it leaves the address", async ({
  page,
  request
}, testInfo) => {
  await busyReport(page, request, testInfo, "section-in-address");
  const band = page.locator(".rnl-band-row").first();
  const label = (await band.locator(".rnl-band-name").textContent()).trim();
  await band.click();
  const pill = page.getByRole("button", { name: /Section/ }).first();
  await expect(pill).toContainText(label);
  await expect(page).toHaveURL(/[?&]section=/);
  await page.reload();
  await expect(pill).toContainText(label);
  await page.getByRole("button", { name: "Clear Section" }).click();
  await expect(page).not.toHaveURL(/[?&]section=/);
  await expect(page.getByRole("button", { name: /Section/ })).toHaveCount(0);
});

test("Tab goes round the shortcuts sheet's controls and never onto the sheet itself", async ({
  page,
  request,
  isMobile
}, testInfo) => {
  test.skip(isMobile, "a keyboard sheet");
  await signIn(page, request, uniqueEmail(testInfo, "sheet-tab-stop"), { look: "new" });
  await page.setViewportSize({ width: 1024, height: 600 });
  await page.goto("/beta?look=new");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await page.keyboard.press("?");
  const sheet = page.getByRole("dialog", { name: "Keyboard shortcuts" });
  await expect(sheet).toBeVisible();
  for (let press = 0; press < 8; press += 1) {
    await page.keyboard.press("Tab");
    expect(await sheet.evaluate((node) => document.activeElement === node)).toBe(false);
  }
});
