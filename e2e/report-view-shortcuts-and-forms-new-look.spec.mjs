import { expect, test } from "./fixtures.mjs";
import { reportMenu, seed, signIn } from "./support/report-session.mjs";

/** @param {import("@playwright/test").Page} page @param {import("@playwright/test").APIRequestContext} request
 * @param {import("@playwright/test").TestInfo} testInfo @param {string} label */
async function openReport(page, request, testInfo, label) {
  const email = await signIn(page, request, testInfo, label);
  await request.post("/__e2e/plan", { data: { ownerEmail: email, offerKey: "proof_monitoring" } });
  const id = await seed(request, { ownerEmail: email, busy: true, reportUrl: "https://orbitbikes.example/" });
  await request.post("/__e2e/paid-fix-pack", { data: { ownerEmail: email, reportId: id } });
  await page.goto(`/beta/reports/${id}?look=new`);
  await expect(page.getByRole("tablist", { name: "Report sections" })).toBeVisible();
  return id;
}

/** @param {import("@playwright/test").Locator} locator */
async function box(locator) {
  await expect(locator).toBeVisible();
  return locator.evaluate((node) => node.getBoundingClientRect().toJSON());
}

for (const [key, name] of [
  ["b", "Repair board"],
  ["i", "Insights"]
]) {
  test(`G then ${key.toUpperCase()} after a mouse click shows a ring on the ${name} heading`, async ({
    page,
    request,
    isMobile
  }, testInfo) => {
    test.skip(isMobile, "keyboard shortcuts need a keyboard");
    await openReport(page, request, testInfo, `shortcut-ring-${key}`);
    await page.mouse.click(700, 8);
    await page.keyboard.press("g");
    await page.keyboard.press(key);
    const heading = page.getByRole("heading", { level: 1, name });
    await expect(heading).toBeFocused();
    await expect(heading).toHaveCSS("outline-style", "solid");
  });
}

test("a lone CMS to connect and the AI-written fixes keep the width and card of their neighbours", async ({
  page,
  request
}, testInfo) => {
  const id = await openReport(page, request, testInfo, "repair-cards");
  await page.goto(`/beta/reports/${id}?look=new#repair`);
  const panel = page.locator("#report-panel-repair");
  const neighbour = await box(panel.locator(".assistant-panel"));
  const wordpress = await box(panel.locator(".cms-connect-wordpress > .cms-connect > .cms-connect-option"));
  const fixes = panel.locator(".ai-fixes-panel");
  const written = await box(fixes);
  expect(Math.abs(wordpress.width - neighbour.width), "WordPress card width").toBeLessThan(2);
  expect(Math.abs(written.width - neighbour.width), "AI fixes width").toBeLessThan(2);
  await expect(fixes).toHaveCSS("border-top-style", "solid");
});

test("a goal form's labels sit closer to their own field than to the one before", async ({
  page,
  request
}, testInfo) => {
  await openReport(page, request, testInfo, "goal-labels");
  await reportMenu(page, "Insights");
  const metric = await box(page.locator("#goal-metric"));
  const label = await box(page.locator('label[for="goal-target"]'));
  const target = await box(page.locator("#goal-target"));
  const below = target.top - label.bottom;
  expect(below, "label to its field").toBeLessThanOrEqual(8);
  expect(label.top - metric.bottom, "previous field to the label").toBeGreaterThanOrEqual(below + 8);
});
