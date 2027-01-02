import { expect, test } from "./fixtures.mjs";
import { bulkAction } from "./support/bulk-bar.mjs";
import { reportMenu, seed, signIn } from "./support/report-session.mjs";

const PLAN_STEP = "Add an FAQ page for buyers";

/** @param {import("@playwright/test").Page} page @param {import("@playwright/test").TestInfo} testInfo */
async function openBoard(page, testInfo) {
  const email = await signIn(page, page.request, testInfo, "bulk-reach");
  const id = await seed(page.request, {
    ownerEmail: email,
    repairPlan: [{ title: PLAN_STEP, pageLabel: "Home", severity: "warning", fix: "Write the FAQ." }]
  });
  await page.goto(`/beta/reports/${id}?look=new`);
  await reportMenu(page, "Repair board");
  const rows = page.locator(".team-repair-panel .issue-board-row");
  await expect(rows.filter({ hasText: PLAN_STEP })).toHaveCount(1);
  return rows;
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

/** @param {import("@playwright/test").Page} page */
const badColour = (page) =>
  page.evaluate(() => {
    const probe = document.createElement("span");
    probe.style.color = "var(--bad)";
    document.querySelector(".app-shell")?.append(probe);
    const colour = getComputedStyle(probe).color;
    probe.remove();
    return colour;
  });

test("the bulk bar's Actions toggle exists only in the phone layout, and the desktop bar is one row", async ({
  page
}, testInfo) => {
  const rows = await openBoard(page, testInfo);
  await rows.nth(0).getByRole("checkbox").check();
  const bar = page.getByRole("toolbar", { name: "1 problem selected" });
  await expect(bar).toBeVisible();
  const toggle = bar.getByRole("button", { name: /^(Actions|Hide actions)$/ });
  if (testInfo.project.name === "mobile") {
    await expect(toggle).toBeVisible();
    const clear = await bar.getByRole("button", { name: "Clear", exact: true }).boundingBox();
    expect(clear?.height, "Clear is as tall as the controls beside it").toBeGreaterThanOrEqual(40);
    return;
  }
  await expect(toggle).toHaveCount(0);
  await expect(bar.getByLabel("Assign")).toBeVisible();
  const tops = await bar
    .locator("select, input, button")
    .evaluateAll((controls) => controls.map((control) => Math.round(control.getBoundingClientRect().top)));
  expect(Math.max(...tops) - Math.min(...tops), "every control sits on one row").toBeLessThanOrEqual(4);
});

test("bulk Ignore offers only the problems it can ignore, says why, and Undo puts them back", async ({
  page
}, testInfo) => {
  const rows = await openBoard(page, testInfo);
  const total = await rows.count();
  const sent = bulkRequests(page);
  await page.getByLabel("Select all").check();
  const bar = page.getByRole("toolbar", { name: `${total} problems selected` });
  await openBulkActions(bar, testInfo);
  const why = "Assign, Due and Ignore skip 1 fix: plan steps or an older check, not problems in this report.";
  await expect(bar).toContainText(why);
  const ignore = await bulkAction(bar, testInfo, `Ignore ${total - 1} problems`);
  await expect(ignore).toHaveAccessibleDescription(why);
  await ignore.click();
  const confirm = await bulkAction(bar, testInfo, `Ignore ${total - 1} problems`);
  await expect(confirm).toBeFocused();
  await expect(confirm).toHaveCSS("color", await badColour(page));
  await confirm.click();

  const notices = page.getByRole("region", { name: "Notifications" });
  await expect(notices).toContainText(`Ignored ${total - 1} problems. They drop out of future reports.`);
  await expect(notices).not.toContainText("skipped");
  expect(sent.at(-1)).toMatchObject({ action: "ignore" });
  expect(sent.at(-1).issueIds).toHaveLength(total - 1);
  await notices.getByRole("button", { name: "Undo" }).click();
  await expect(notices).toContainText(`Put back ${total - 1} problems. Future reports list them again.`);
  expect(sent.slice(-2), "Undo drops the ignore rules and puts the board status back").toEqual([
    expect.objectContaining({ action: "unignore" }),
    expect.objectContaining({ action: "status", status: "open" })
  ]);

  await rows.filter({ hasText: PLAN_STEP }).getByRole("checkbox").check();
  const one = page.getByRole("toolbar", { name: "1 problem selected" });
  await openBulkActions(one, testInfo);
  const ignoreOne = await bulkAction(one, testInfo, "Ignore");
  await expect(ignoreOne).toBeDisabled();
  await expect(ignoreOne).toHaveAccessibleDescription(
    "Assign, Due and Ignore skip 1 fix: plan steps or an older check, not problems in this report."
  );
  await expect(one.getByLabel("Due date")).toBeDisabled();
});

test("an armed bulk Ignore disarms when you click elsewhere", async ({ page }, testInfo) => {
  const rows = await openBoard(page, testInfo);
  await rows.nth(0).getByRole("checkbox").check();
  const bar = page.getByRole("toolbar", { name: "1 problem selected" });
  await openBulkActions(bar, testInfo);
  await (await bulkAction(bar, testInfo, "Ignore")).click();
  await expect(await bulkAction(bar, testInfo, "Ignore 1 problem")).toBeFocused();
  await page.getByRole("heading", { level: 1, name: "Repair board" }).click();
  await expect(bar.getByRole("button", { name: "Ignore 1 problem" })).toHaveCount(0);
  await expect(bar.getByRole("menuitem", { name: "Ignore 1 problem" })).toHaveCount(0);
  await openBulkActions(bar, testInfo);
  await expect(await bulkAction(bar, testInfo, "Ignore")).toBeVisible();
});

test("the bulk bar draws in the same frame as the first checked row", async ({ page }, testInfo) => {
  const rows = await openBoard(page, testInfo);
  await page.waitForLoadState("networkidle");
  await page.evaluate(() => {
    const frames = /** @type {boolean[]} */ ([]);
    Object.assign(window, { barFrames: frames });
    document.addEventListener(
      "change",
      () => {
        const sample = () => {
          frames.push(Boolean(document.querySelector(".bulk-bar")));
          if (frames.length < 5) window.requestAnimationFrame(sample);
        };
        window.requestAnimationFrame(sample);
      },
      { once: true, capture: true }
    );
  });
  await rows.nth(0).getByRole("checkbox").check();
  await expect(page.getByRole("toolbar", { name: "1 problem selected" })).toBeVisible();
  await expect.poll(() => page.evaluate(() => /** @type {any} */ (window).barFrames.length)).toBe(5);
  expect(await page.evaluate(() => /** @type {any} */ (window).barFrames)).toEqual([true, true, true, true, true]);
});

test("Set due with no date says so beside the field, marks it and keeps the selection", async ({ page }, testInfo) => {
  const rows = await openBoard(page, testInfo);
  const sent = bulkRequests(page);
  await rows.nth(0).getByRole("checkbox").check();
  const bar = page.getByRole("toolbar", { name: "1 problem selected" });
  await openBulkActions(bar, testInfo);
  await bar.getByRole("button", { name: "Set due" }).click();
  const due = bar.getByLabel("Due date");
  await expect(due).toBeFocused();
  await expect(due).toHaveAttribute("aria-invalid", "true");
  await expect(due).toHaveAccessibleDescription("Pick a due date first.");
  await expect(bar.getByText("Pick a due date first.")).toBeInViewport();
  await expect(due).toHaveCSS("border-top-color", await badColour(page));
  expect(sent).toEqual([]);
  await due.fill("2030-01-15");
  await expect(due).not.toHaveAttribute("aria-invalid", "true");
});

test("Clear due date counts only the picked rows that had a date", async ({ page }, testInfo) => {
  const rows = await openBoard(page, testInfo);
  const notices = page.getByRole("region", { name: "Notifications" });
  await rows.nth(0).getByRole("checkbox").check();
  const one = page.getByRole("toolbar", { name: "1 problem selected" });
  await openBulkActions(one, testInfo);
  const clearNone = await bulkAction(one, testInfo, "Clear due");
  await expect(clearNone).toBeDisabled();
  await expect(clearNone, "a disabled Clear due says why").toHaveAccessibleDescription(
    "None of the picked problems has a due date."
  );
  await one.getByLabel("Due date").fill("2030-01-15");
  await one.getByRole("button", { name: "Set due" }).click();
  await expect(notices).toContainText("Set the due date on 1 problem.");

  await rows.nth(0).getByRole("checkbox").check();
  await rows.nth(1).getByRole("checkbox").check();
  const two = page.getByRole("toolbar", { name: "2 problems selected" });
  await openBulkActions(two, testInfo);
  await (await bulkAction(two, testInfo, "Clear 1 due date")).click();
  await expect(notices).toContainText("Cleared the due date on 1 problem.");
});

test("bulk Ignore takes the rows out of the Active view like Status Ignored, even after a reload", async ({
  page
}, testInfo) => {
  const rows = await openBoard(page, testInfo);
  const total = await rows.count();
  await rows.nth(0).getByRole("checkbox").check();
  await rows.nth(1).getByRole("checkbox").check();
  const bar = page.getByRole("toolbar", { name: "2 problems selected" });
  await openBulkActions(bar, testInfo);
  await (await bulkAction(bar, testInfo, "Ignore")).click();
  await (await bulkAction(bar, testInfo, "Ignore 2 problems")).click();
  const notices = page.getByRole("region", { name: "Notifications" });
  await expect(notices).toContainText("Ignored 2 problems.");
  await expect(rows).toHaveCount(total - 2);
  await page.reload();
  await reportMenu(page, "Repair board");
  await expect(rows, "still out of the Active view after a reload").toHaveCount(total - 2);
});
