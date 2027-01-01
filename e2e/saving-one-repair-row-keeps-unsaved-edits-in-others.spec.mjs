import { expect, test } from "./fixtures.mjs";
import { busyReport, reportMenu } from "./support/report-session.mjs";

/** @param {import("@playwright/test").Page} page @param {import("@playwright/test").APIRequestContext} request
 *  @param {import("@playwright/test").TestInfo} testInfo @param {string} name */
async function twoOpenRows(page, request, testInfo, name) {
  await busyReport(page, request, testInfo, name);
  await reportMenu(page, "Repair board");
  const all = page.locator(".team-repair-panel .issue-board-row");
  await expect(all.first()).toBeVisible();
  const found = [all.nth(0), all.nth(1)];
  for (const row of found) await row.locator("summary").click();
  for (const row of found) await expect(row.getByRole("textbox", { name: "Note" })).toBeVisible();
  return found;
}

test("saving one Repair board row keeps the unsaved edits in another row and in its own", async ({
  page,
  request
}, testInfo) => {
  const [first, second] = await twoOpenRows(page, request, testInfo, "board-keeps-edits");
  const note = (row) => row.getByRole("textbox", { name: "Note" });
  await note(second).fill("Ask Sam about this one.");
  await second.getByRole("combobox", { name: "Who fixes it" }).selectOption("fix_pack");
  await note(first).fill("Ship on Monday.");

  let release = () => {};
  const held = new Promise((resolve) => (release = () => resolve(undefined)));
  let writes = 0;
  await page.route(/\/collaboration$/, async (route) => {
    if (route.request().method() === "GET") return route.fallback();
    writes += 1;
    await held;
    await route.fallback();
  });
  const reloaded = page.waitForResponse(
    (response) => response.request().method() === "GET" && /\/repair-queue$/.test(response.url())
  );
  await first.getByRole("button", { name: "Save", exact: true }).click();
  await expect.poll(() => writes).toBe(1);
  await note(first).fill("Ship on Monday. Tell the client.");
  release();
  await reloaded;
  await expect(first.getByRole("button", { name: "Save", exact: true })).toBeEnabled();

  await expect(note(second)).toHaveValue("Ask Sam about this one.");
  await expect(second.getByRole("combobox", { name: "Who fixes it" })).toHaveValue("fix_pack");
  await expect(note(first)).toHaveValue("Ship on Monday. Tell the client.");

  await page.reload();
  await reportMenu(page, "Repair board");
  await first.locator("summary").click();
  await expect(note(first)).toHaveValue("Ship on Monday.");
});

test("a bulk status change wins over an unsaved status and keeps the row's unsaved note", async ({
  page,
  request
}, testInfo) => {
  const [first] = await twoOpenRows(page, request, testInfo, "board-bulk-over-edit");
  const status = first.getByRole("combobox", { name: "Status" });
  const note = first.getByRole("textbox", { name: "Note" });
  await page.getByRole("combobox", { name: "View" }).selectOption("all");
  await status.selectOption("in_progress");
  await note.fill("Keep this.");
  await first.locator(".issue-board-check").check();
  const bar = page.getByRole("toolbar", { name: "1 problem selected" });
  if (testInfo.project.name === "mobile") await bar.getByRole("button", { name: "Actions" }).click();
  await bar.getByRole("combobox", { name: "Status" }).selectOption("ignored");
  await expect(status).toHaveValue("ignored");
  await expect(note).toHaveValue("Keep this.");
});
