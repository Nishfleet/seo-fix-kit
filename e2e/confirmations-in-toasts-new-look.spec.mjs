import { expect, signIn as signInWith, test, uniqueEmail } from "./fixtures.mjs";
import { settle } from "./layout-shift.mjs";
import { busyReport, reportMenu } from "./support/report-session.mjs";

/** @param {import("@playwright/test").Page} page */
const notices = (page) => page.getByRole("region", { name: "Notifications" });
/** @param {import("@playwright/test").Page} page */
const board = (page) => page.locator(".team-repair-panel");
/** @param {import("@playwright/test").Locator} locator */
const topOf = async (locator) => {
  await settle(locator.page());
  return locator.evaluate((element) => element.getBoundingClientRect().top + window.scrollY);
};

test("creating a client link confirms in a toast without moving the form", async ({ page, request }, testInfo) => {
  const email = uniqueEmail(testInfo, "share-toast");
  await signInWith(page, request, email, { look: "new" });
  await request.post("/__e2e/plan", { data: { ownerEmail: email, offerKey: "agency_workspace" } });
  const { id } = await (
    await request.post("/__e2e/reports", { data: { ownerEmail: email, reportUrl: "https://fernway.example/" } })
  ).json();
  await page.goto(`/beta/reports/${id}?look=new#share`);
  const send = page
    .locator(".share-nl")
    .locator("section", { has: page.getByRole("heading", { name: "Send this report to a client" }) });
  const create = send.getByRole("button", { name: "Create link" });
  await expect(send.getByText("No client links yet.")).toBeVisible();
  const before = await topOf(create);

  await create.click();
  await expect(notices(page)).toContainText("Client link created.");
  await expect(send.locator(".client-share-row")).toHaveCount(1);
  await expect(send.locator(".form-message"), "nothing is inserted above the form").toHaveCount(0);
  expect(await topOf(create)).toBe(before);
});

test("a bulk status change confirms in a toast without moving the list, and can be undone", async ({
  page,
  request
}, testInfo) => {
  await busyReport(page, request, testInfo, "bulk-status-undo");
  await reportMenu(page, "Repair board");
  const rows = board(page).locator(".issue-board-row");
  const pills = rows.locator(".issue-board-meta .status-pill");
  await expect(rows).toHaveCount(12);
  const firstRow = rows.first();
  const before = await topOf(firstRow);

  await rows.nth(0).getByRole("checkbox").check();
  await rows.nth(1).getByRole("checkbox").check();
  const bar = page.getByRole("toolbar", { name: "2 problems selected" });
  if (testInfo.project.name === "mobile") await bar.getByRole("button", { name: "Actions" }).click();
  await bar.getByLabel("Status").selectOption("in_progress");
  await expect(notices(page)).toContainText("Updated 2 problems.");
  await expect(pills.nth(0)).toHaveText(/in progress/i);
  await expect(pills.nth(1)).toHaveText(/in progress/i);
  await expect(board(page).locator(".form-message"), "nothing is inserted above the list").toHaveCount(0);
  expect(await topOf(firstRow)).toBe(before);

  await notices(page).getByRole("button", { name: "Undo" }).click();
  await expect(notices(page)).toContainText("Put back the status on 2 problems.");
  await expect(pills.nth(0)).toHaveText(/open/i);
  await expect(pills.nth(1)).toHaveText(/open/i);
});

test("bulk ignore asks in the bar instead of a browser dialog, and Esc or Cancel leaves every problem", async ({
  page,
  request
}, testInfo) => {
  await busyReport(page, request, testInfo, "bulk-ignore-asks");
  await reportMenu(page, "Repair board");
  const rows = board(page).locator(".issue-board-row");
  await expect(rows).toHaveCount(12);
  await rows.nth(0).getByRole("checkbox").check();
  await rows.nth(1).getByRole("checkbox").check();
  const bar = page.getByRole("toolbar", { name: "2 problems selected" });
  if (testInfo.project.name === "mobile") await bar.getByRole("button", { name: "Actions" }).click();
  let sent = 0;
  page.on("request", (sentRequest) => {
    if (sentRequest.url().endsWith("/bulk")) sent += 1;
  });
  const dialogs = [];
  page.on("dialog", (dialog) => {
    dialogs.push(dialog.message());
    dialog.dismiss();
  });

  if (testInfo.project.name === "mobile") {
    const ignore = bar.getByRole("button", { name: "Ignore", exact: true });
    const confirm = bar.getByRole("button", { name: "Ignore 2 problems" });
    await ignore.click();
    await expect(confirm, "focus lands on the confirm control").toBeFocused();
    await page.keyboard.press("Escape");
    await expect(confirm).toBeHidden();
    await expect(ignore, "Esc puts focus back on the opener").toBeFocused();

    await ignore.click();
    await bar.getByRole("button", { name: "Cancel" }).click();
    await expect(ignore, "Cancel puts focus back on the opener").toBeFocused();
    await expect(bar).toBeVisible();
    expect(sent).toBe(0);

    await ignore.click();
    await confirm.click();
  } else {
    const more = bar.getByRole("button", { name: "More actions" });
    const ignore = bar.getByRole("menuitem", { name: "Ignore", exact: true });
    const confirm = bar.getByRole("menuitem", { name: "Ignore 2 problems" });
    await more.click();
    await ignore.click();
    await expect(confirm, "focus lands on the confirm control").toBeFocused();
    await page.keyboard.press("Escape");
    await expect(confirm).toBeHidden();
    await expect(more, "Esc puts focus back on the menu's button").toBeFocused();

    await more.click();
    await ignore.click();
    await bar.getByRole("menuitem", { name: "Cancel" }).click();
    await expect(ignore, "Cancel goes back to Ignore in the menu").toBeFocused();
    await expect(bar).toBeVisible();
    expect(sent).toBe(0);

    await ignore.click();
    await confirm.click();
  }
  await expect(notices(page)).toContainText(/Ignored \d problems?\./);
  expect(sent).toBe(1);
  expect(dialogs, "no browser dialog is shown").toEqual([]);
});
