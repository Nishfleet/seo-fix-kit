import { expect, test } from "./fixtures.mjs";
import { busyReport, reportMenu } from "./support/report-session.mjs";

test("the bulk bar's selects show their whole words at every width, the bar wrapping when short of room", async ({
  page,
  request,
  isMobile
}, testInfo) => {
  test.skip(isMobile, "the phone bar stacks its selects full width");
  await busyReport(page, request, testInfo, "bulk-select-words");
  await reportMenu(page, "Repair board");
  const rows = page.locator(".issue-board-row");
  await rows.nth(0).getByRole("checkbox").check();
  await rows.nth(1).getByRole("checkbox").check();
  const bar = page.getByRole("toolbar", { name: "2 problems selected" });
  for (const width of [721, 768, 800, 850, 861, 900, 960, 1024, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    for (const name of ["Assign", "Status"]) {
      const short = await bar.getByLabel(name).evaluate((select) => {
        const whole = select.cloneNode(false);
        whole.append(select.selectedOptions[0].cloneNode(true));
        whole.style.position = "absolute";
        select.parentElement.append(whole);
        const missing = whole.getBoundingClientRect().width - select.getBoundingClientRect().width;
        whole.remove();
        return missing;
      });
      expect.soft(short, `${name} at ${width}`).toBeLessThanOrEqual(1);
    }
    const spill = await bar.evaluate((node) => {
      const edge = node.getBoundingClientRect().right;
      return Math.max(
        ...[...node.querySelectorAll("button, select, input")].map((item) => item.getBoundingClientRect().right - edge)
      );
    });
    expect.soft(spill, `controls inside the bar at ${width}`).toBeLessThanOrEqual(0);
  }
});
