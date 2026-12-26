import { expect, test } from "./fixtures.mjs";
import { seed, signIn } from "./support/report-session.mjs";

test("on a phone the open bulk bar sits whole above the tab bar with the board at its top, Clear due's reason in view", async ({
  page,
  request,
  isMobile
}, testInfo) => {
  test.skip(!isMobile, "the tab bar and the bar's Actions sheet are the phone's");
  await page.setViewportSize({ width: 390, height: 844 });
  const email = await signIn(page, request, testInfo, "phone-bar-tabbar");
  await request.post("/__e2e/plan", { data: { ownerEmail: email, offerKey: "agency_workspace" } });
  const id = await seed(request, { ownerEmail: email, busy: true, reportUrl: "https://orbitbikes.example/" });
  await page.goto(`/beta/reports/${id}?look=new#repair`);
  const rows = page.locator(".team-repair-panel .issue-board-row");
  await rows.nth(0).getByRole("checkbox").check();
  await rows.nth(1).getByRole("checkbox").check();
  const bar = page.getByRole("toolbar", { name: "2 problems selected" });
  await page.evaluate(() => window.scrollTo(0, 0));
  await bar.getByRole("button", { name: "Actions" }).click();
  const clearDue = bar.getByRole("button", { name: "Clear due" });
  await expect(clearDue).toBeDisabled();

  const boxes = await page.evaluate(() => {
    const box = (selector) => document.querySelector(selector)?.getBoundingClientRect();
    return { bar: box(".bulk-bar"), tabs: box(".app-tabbar") };
  });
  expect(boxes.bar.top, "the bar starts on screen").toBeGreaterThanOrEqual(0);
  expect(boxes.bar.bottom, "the bar ends above the tab bar").toBeLessThanOrEqual(boxes.tabs.top);
  const reason = bar.getByText("None of the picked problems has a due date.");
  await reason.scrollIntoViewIfNeeded();
  await expect(reason).toBeInViewport({ ratio: 1 });
  const covered = await reason.evaluate((node) => {
    const box = node.getBoundingClientRect();
    const top = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
    return !node.contains(top);
  });
  expect(covered, "nothing covers Clear due's reason").toBe(false);
});
