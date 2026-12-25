import { expect, test } from "./fixtures.mjs";
import { busyReport, reportMenu } from "./support/report-session.mjs";

/** @param {import("@playwright/test").Locator} locator */
const box = async (locator) => {
  const found = await locator.boundingBox();
  if (!found) throw new Error("not laid out");
  return found;
};

test("a Repair board row's Save sits right under its last field, at the form's edge and one control high", async ({
  page,
  request
}, testInfo) => {
  await busyReport(page, request, testInfo, "board-row-save");
  await reportMenu(page, "Repair board");
  const row = page.locator(".team-repair-panel .issue-board-row").first();
  await row.locator("summary").click();
  const fields = row.locator(".issue-board-controls");
  const lastField = fields.getByRole("textbox", { name: "Note" });
  const save = row.getByRole("button", { name: "Save", exact: true });
  await expect(lastField).toBeVisible();
  await expect(save).toBeVisible();

  const field = await box(lastField);
  const button = await box(save);
  const form = await box(fields);
  const beside = button.y < field.y + field.height && button.x >= field.x + field.width;
  const gapBelow = button.y - (field.y + field.height);
  expect(
    beside || (gapBelow >= 0 && gapBelow <= 24),
    `Save is beside or right under the last field (gap ${Math.round(gapBelow)} px)`
  ).toBe(true);
  expect(
    Math.min(Math.abs(button.x - form.x), Math.abs(button.x + button.width - (form.x + form.width))),
    "Save lines up with an edge of the form"
  ).toBeLessThanOrEqual(1);
  const select = await box(fields.getByRole("combobox", { name: "Status" }));
  expect(Math.round(button.height), "Save is one control high, like the fields").toBe(Math.round(select.height));
});
