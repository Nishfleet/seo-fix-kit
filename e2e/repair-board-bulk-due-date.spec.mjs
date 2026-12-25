import { expect, test } from "./fixtures.mjs";
import { bulkAction } from "./support/bulk-bar.mjs";
import { busyReport, reportMenu } from "./support/report-session.mjs";

/** @param {import("@playwright/test").Page} page */
const board = (page) => page.locator(".team-repair-panel");

/**
 * @param {import("@playwright/test").Page} page
 * @param {import("@playwright/test").TestInfo} testInfo
 * @param {number} picked
 */
async function pickRows(page, testInfo, picked) {
  await busyReport(page, page.request, testInfo, `board-due-${picked}`);
  await reportMenu(page, "Repair board");
  const rows = board(page).locator(".issue-board-row");
  for (let at = 0; at < picked; at += 1) await rows.nth(at).getByRole("checkbox").check();
  const bar = page.getByRole("toolbar", { name: `${picked} problems selected` });
  await expect(bar).toBeVisible();
  return { rows, bar };
}

/** @param {import("@playwright/test").Locator} bar @param {import("@playwright/test").TestInfo} testInfo */
async function openBulkActions(bar, testInfo) {
  if (testInfo.project.name === "mobile") await bar.getByRole("button", { name: "Actions" }).click();
}

/** @param {import("@playwright/test").Page} page */
function bulkRequests(page) {
  const sent = [];
  page.on("request", (sentRequest) => {
    if (sentRequest.method() === "POST" && /\/bulk$/.test(new URL(sentRequest.url()).pathname))
      sent.push(sentRequest.postDataJSON());
  });
  return sent;
}

test("typing a bulk due date saves nothing until it is set", async ({ page }, testInfo) => {
  const { rows, bar } = await pickRows(page, testInfo, 2);
  const sent = bulkRequests(page);
  await openBulkActions(bar, testInfo);
  const due = bar.getByLabel("Due date");
  await due.focus();
  await due.pressSequentially("01052027", { delay: 30 });
  await expect(due).toHaveValue("2027-01-05");
  await expect(bar, "typing keeps the selection").toBeVisible();
  expect(sent, "no partial date is saved while typing").toEqual([]);

  await bar.getByRole("button", { name: "Set due" }).click();
  await expect(page.getByText(/^Set the due date on /)).toBeVisible();
  expect(sent).toHaveLength(1);
  expect(sent[0]).toMatchObject({ action: "due", dueOn: "2027-01-05" });
  expect(sent[0].issueIds).toHaveLength(2);
  await expect(rows.locator(".due-chip").filter({ hasText: "Jan 5" }), "both picked fixes take the date").toHaveCount(
    2
  );
});

test("a bulk due date far in the past is refused in the bar and keeps the selection", async ({ page }, testInfo) => {
  const { bar } = await pickRows(page, testInfo, 2);
  const sent = bulkRequests(page);
  await openBulkActions(bar, testInfo);
  const due = bar.getByLabel("Due date");
  await due.focus();
  await due.pressSequentially("01050002", { delay: 30 });
  await due.press("Enter");
  await expect(page.getByText(/^Pick a due date between /)).toBeVisible();
  await expect(bar).toBeVisible();
  expect(sent).toEqual([]);
});

test("clearing the due date in bulk empties it on every selected fix, and Undo puts the dates back", async ({
  page
}, testInfo) => {
  const { rows, bar } = await pickRows(page, testInfo, 2);
  const sent = bulkRequests(page);
  const notices = page.getByRole("region", { name: "Notifications" });
  const chips = rows.locator(".due-chip");
  await openBulkActions(bar, testInfo);
  await bar.getByLabel("Due date").fill("2027-01-05");
  await bar.getByRole("button", { name: "Set due" }).click();
  await expect(notices).toContainText(/Set the due date on /);
  const dated = chips.filter({ hasText: "Jan 5" });
  await expect(dated).not.toHaveCount(0);
  const datedCount = await dated.count();

  for (let at = 0; at < 2; at += 1) await rows.nth(at).getByRole("checkbox").check();
  const again = page.getByRole("toolbar", { name: "2 problems selected" });
  await openBulkActions(again, testInfo);
  await (await bulkAction(again, testInfo, "Clear due")).click();
  await expect(notices).toContainText(`Cleared the due date on ${datedCount} problem`);
  await expect(chips).toHaveCount(0);
  expect(sent.at(-1)).toMatchObject({ action: "due", dueOn: null });
  expect(sent.at(-1).issueIds).toHaveLength(2);

  await notices.getByRole("button", { name: "Undo" }).click();
  await expect(notices).toContainText(`Put back the due date on ${datedCount} problem`);
  await expect(dated).toHaveCount(datedCount);
});

test("the phone bulk bar is one short row and steps aside for the Invite form", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "mobile", "phone layout");
  const { bar } = await pickRows(page, testInfo, 2);
  const closed = await bar.boundingBox();
  const viewport = page.viewportSize();
  expect(closed && viewport && closed.height <= viewport.height * 0.1, "the closed bar is one short row").toBe(true);
  await expect(bar.getByRole("button", { name: "Clear" })).toBeVisible();
  await expect(bar.getByLabel("Due date")).toBeHidden();

  await page.getByRole("button", { name: "Invite", exact: true }).click();
  const email = page.locator("#team-email");
  await expect(email).toBeFocused();
  await email.pressSequentially("mia@example.com");
  const field = await email.boundingBox();
  const shown = await bar.boundingBox();
  const covers =
    field && shown && shown.y < field.y + field.height && shown.y + shown.height > field.y && (await bar.isVisible());
  expect(covers, "the bar does not cover the field being typed in").toBeFalsy();
});
