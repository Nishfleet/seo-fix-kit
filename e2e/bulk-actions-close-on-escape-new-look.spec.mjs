import { expect, test } from "./fixtures.mjs";
import { reportMenu, seed, signIn } from "./support/report-session.mjs";

test("the folded bulk Actions panel closes on Escape and on a click outside, back to its button", async ({
  page
}, testInfo) => {
  if (testInfo.project.name !== "mobile") await page.setViewportSize({ width: 1000, height: 800 });
  const email = await signIn(page, page.request, testInfo, "bulk-escape");
  const id = await seed(page.request, { ownerEmail: email });
  await page.goto(`/beta/reports/${id}?look=new`);
  await reportMenu(page, "Repair board");
  await page.locator(".team-repair-panel .issue-board-row").first().getByRole("checkbox").check();
  const bar = page.getByRole("toolbar", { name: "1 problem selected" });
  const toggle = bar.getByRole("button", { name: /^(Actions|Hide actions)$/ });
  const assign = bar.getByLabel("Assign");

  await toggle.click();
  await expect(assign).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(assign).toBeHidden();
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  await expect(toggle).toBeFocused();

  await toggle.click();
  await bar.getByLabel("Due date").focus();
  await page.keyboard.press("Escape");
  await expect(assign).toBeHidden();
  await expect(toggle).toBeFocused();

  await toggle.click();
  await expect(assign).toBeVisible();
  await page.getByRole("heading", { level: 1 }).click();
  await expect(assign).toBeHidden();
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
});
