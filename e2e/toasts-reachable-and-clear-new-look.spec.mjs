import { expect, signIn, test, uniqueEmail } from "./fixtures.mjs";
import { settle } from "./layout-shift.mjs";
import { busyReport, reportMenu, seed, signIn as signInTo } from "./support/report-session.mjs";

/** @param {import("@playwright/test").Page} page */
const notices = (page) => page.getByRole("region", { name: "Notifications" });

/** @param {import("@playwright/test").Page} page */
async function saveRegional(page) {
  await page.goto("/beta/settings?look=new");
  const form = page.locator("form.regional-form");
  const format = form.getByLabel("Date format in emails");
  await expect(format).toBeVisible();
  const options = await format.locator("option").evaluateAll((items) => items.map((item) => item.value));
  const current = await format.inputValue();
  await format.selectOption(options.find((value) => value !== current));
  const save = form.getByRole("button", { name: "Save language and region" });
  await save.focus();
  await page.keyboard.press("Enter");
  return { form, save };
}

test("a keyboard user reaches a toast's Undo with one shortcut, the toast waits while focused, and Undo puts focus back", async ({
  page,
  request
}, testInfo) => {
  await busyReport(page, request, testInfo, "toast-undo-keys");
  await reportMenu(page, "Repair board");
  const board = page.locator(".team-repair-panel");
  const rows = board.locator(".issue-board-row");
  await expect(rows).toHaveCount(12);
  await rows.nth(0).getByRole("checkbox").check();
  await rows.nth(1).getByRole("checkbox").check();
  const bar = page.getByRole("toolbar", { name: "2 problems selected" });
  if (testInfo.project.name === "mobile") await bar.getByRole("button", { name: "Actions" }).click();
  await bar.getByLabel("Status").selectOption("in_progress");
  await expect(notices(page)).toContainText("Updated 2 problems.");
  await expect(notices(page), "the region names its shortcut").toHaveAttribute("aria-keyshortcuts", "Alt+T");

  const selectAll = board.locator(".issue-board-select-all input[type=checkbox]");
  await selectAll.focus();
  await page.keyboard.press("Alt+T");
  const undo = notices(page).getByRole("button", { name: "Undo" });
  await expect(undo, "one key press reaches Undo").toBeFocused();

  await page.clock.runFor(30_000);
  await expect(undo, "a toast with focus in it stays").toBeVisible();

  await page.keyboard.press("Enter");
  await expect(notices(page)).toContainText("Put back the status on 2 problems.");
  await expect(selectAll, "focus goes back to where it was before the toast").toBeFocused();
  await expect(rows.nth(0).locator(".issue-board-meta .status-pill")).toHaveText(/open/i);
});

test("a toast with Undo stays longer than a plain one, and Esc in a toast closes it and returns focus", async ({
  page,
  request
}, testInfo) => {
  await busyReport(page, request, testInfo, "toast-undo-time");
  await reportMenu(page, "Repair board");
  const board = page.locator(".team-repair-panel");
  const rows = board.locator(".issue-board-row");
  await expect(rows).toHaveCount(12);
  await rows.nth(0).getByRole("checkbox").check();
  const bar = page.getByRole("toolbar", { name: "1 problem selected" });
  if (testInfo.project.name === "mobile") await bar.getByRole("button", { name: "Actions" }).click();
  await bar.getByLabel("Status").selectOption("in_progress");
  const undo = notices(page).getByRole("button", { name: "Undo" });
  await expect(undo).toBeVisible();
  await page.clock.runFor(8_000);
  await expect(undo, "still there after a plain toast would have gone").toBeVisible();

  const selectAll = board.locator(".issue-board-select-all input[type=checkbox]");
  await selectAll.focus();
  await page.keyboard.press("Alt+T");
  await expect(undo).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(undo).toHaveCount(0);
  await expect(selectAll).toBeFocused();
});

test("saving Settings confirms in the shared toast, keeps focus on Save, and the toast is cleared on leaving the page", async ({
  page,
  request
}, testInfo) => {
  await signIn(page, request, uniqueEmail(testInfo, "settings-toast"), { look: "new" });
  const { form, save } = await saveRegional(page);
  await expect(notices(page)).toContainText("Saved. Scheduled emails now follow this time zone.");
  await expect(form.getByRole("status"), "no inline line beside the toast").toHaveCount(0);
  await expect(save, "focus stays on the button that saved").toBeFocused();

  await page.getByRole("link", { name: "Home", exact: true }).filter({ visible: true }).first().click();
  await expect(page.getByRole("heading", { level: 1, name: "Home" })).toBeVisible();
  await expect(notices(page).locator(".toast"), "the Settings toast doesn't follow to Home").toHaveCount(0);
});

test("toasts sit above the phone tab bar and their buttons are full-size targets", async ({
  page,
  request
}, testInfo) => {
  await signIn(page, request, uniqueEmail(testInfo, "toast-geometry"), { look: "new" });
  await saveRegional(page);
  const toast = notices(page).locator(".toast");
  await expect(toast).toBeVisible();
  await settle(page);
  const close = toast.getByRole("button", { name: "Dismiss" });
  const closeBox = await close.boundingBox();
  const toastBox = await toast.boundingBox();
  if (!closeBox || !toastBox) throw new Error("the toast has no box");
  if (testInfo.project.name === "mobile") {
    const tabbar = await page.locator(".app-tabbar").boundingBox();
    if (!tabbar) throw new Error("the phone tab bar has no box");
    expect(toastBox.y + toastBox.height, "the toast ends above the tab bar").toBeLessThanOrEqual(tabbar.y);
    expect(closeBox.height, "a touch-size target").toBeGreaterThanOrEqual(40);
    expect(closeBox.width).toBeGreaterThanOrEqual(40);
  } else {
    expect(closeBox.height, "one control high").toBeGreaterThanOrEqual(32);
    expect(closeBox.width).toBeGreaterThanOrEqual(32);
  }
});

test("revoking an API key confirms in a toast and moves focus to the next key's Revoke, then to Create API key", async ({
  page,
  request
}, testInfo) => {
  await signIn(page, request, uniqueEmail(testInfo, "key-revoke-focus"), { look: "new" });
  await page.goto("/beta/developers");
  const create = page.getByRole("button", { name: "Create API key" });
  for (const name of ["First key", "Second key"]) {
    await create.click();
    await page.getByLabel("Name (optional)").fill(name);
    await page.getByRole("button", { name: "Create API key" }).click();
    await expect(page.getByRole("row").filter({ hasText: name })).toBeVisible();
  }
  const rows = page.getByRole("table", { name: "API keys" }).getByRole("row").filter({ hasText: "key" });
  const row = (name) => rows.filter({ hasText: name });

  await row("First key").getByRole("button", { name: "Revoke" }).click();
  await page.keyboard.press("Enter");
  await expect(notices(page)).toContainText("API key revoked.");
  await expect(row("First key")).toHaveCount(0);
  await expect(row("Second key").getByRole("button", { name: "Revoke" }), "focus lands on the next row").toBeFocused();
  await expect(page.locator("main").getByText("API key revoked."), "no status line beside the toast").toHaveCount(0);

  await page.keyboard.press("Enter");
  await page.getByRole("button", { name: "Revoke key" }).press("Enter");
  await expect(row("Second key")).toHaveCount(0);
  await expect(create, "with no keys left focus goes to Create API key").toBeFocused();
});

test("removing a teammate moves focus to the next teammate's Remove, then to the list heading", async ({
  page,
  request
}, testInfo) => {
  const email = uniqueEmail(testInfo, "team-remove-focus");
  await signIn(page, request, email, { look: "new" });
  await request.post("/__e2e/plan", { data: { ownerEmail: email, offerKey: "agency_workspace", subscription: true } });
  const mates = [uniqueEmail(testInfo, "mate-a"), uniqueEmail(testInfo, "mate-b")];
  for (const mate of mates) {
    const added = await page.request.post("/api/team/members", { data: { email: mate, role: "editor" } });
    expect(added.ok()).toBe(true);
  }
  await page.goto("/beta/settings/team?look=new");
  const card = page.locator("section.app-card", { has: page.getByRole("heading", { name: "Teammates", exact: true }) });
  const item = (mate) => card.getByRole("listitem").filter({ hasText: mate });
  await expect(item(mates[1])).toBeVisible();

  await item(mates[0]).getByRole("button", { name: "Remove", exact: true }).click();
  await item(mates[0]).getByRole("button", { name: "Confirm remove", exact: true }).click();
  await expect(item(mates[0])).toHaveCount(0);
  await expect(item(mates[1]).getByRole("button", { name: "Remove", exact: true })).toBeFocused();

  await page.keyboard.press("Enter");
  await item(mates[1]).getByRole("button", { name: "Confirm remove", exact: true }).press("Enter");
  await expect(item(mates[1])).toHaveCount(0);
  await expect(card.getByRole("heading", { name: "Teammates", exact: true })).toBeFocused();
});

test.describe("a toast raised while a drawer is open", () => {
  test.use({ allowFailedRequests: true });

  test("sits above the drawer's scrim, is reached by its shortcut and closes without closing the drawer", async ({
    page,
    request
  }, testInfo) => {
    const email = await signInTo(page, request, testInfo, "toast-over-drawer");
    await request.post("/__e2e/plan", {
      data: { ownerEmail: email, offerKey: "agency_workspace", subscription: true }
    });
    const id = await seed(request, { ownerEmail: email });
    await page.route("**/api/branding", (route) =>
      route.request().method() === "POST"
        ? route.fulfill({ status: 500, json: { error: "Branding didn’t save." } })
        : route.continue()
    );
    await page.goto(`/beta/reports/${id}?panel=branding#share`);
    const drawer = page.getByRole("dialog", { name: "Branding" });
    const region = drawer.getByRole("region", { name: "Notifications" });
    await expect(region, "the live region is in the drawer before anything is said").toBeAttached();
    await drawer.getByLabel("Agency name").fill("North Studio");
    const save = drawer.getByRole("button", { name: "Save branding" });
    await save.focus();
    await page.keyboard.press("Enter");
    await expect(region).toContainText("Branding didn’t save.");

    await page.keyboard.press("Alt+T");
    const dismiss = region.getByRole("button", { name: "Dismiss" });
    await expect(dismiss).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(dismiss).toHaveCount(0);
    await expect(drawer).toBeVisible();
    await expect(save).toBeFocused();

    const name = drawer.getByLabel("Agency name");
    await name.fill("South Studio");
    await save.click();
    await dismiss.click({ timeout: 5_000 });
    await expect(dismiss).toHaveCount(0);
    await expect(drawer).toBeVisible();

    await name.fill("East Studio");
    await save.click();
    await expect(region).toContainText("Branding didn’t save.");
    await drawer.getByRole("button", { name: "Close", exact: true }).click();
    await expect(drawer).toHaveCount(0);
    await expect(notices(page), "the toast stays on the page when the drawer closes").toContainText(
      "Branding didn’t save."
    );
    await notices(page).getByRole("button", { name: "Dismiss" }).click();
  });
});

test.describe("a toast that is already showing when a drawer opens or closes", () => {
  test.use({ allowFailedRequests: true });

  test("stays put instead of blinking in again, and the drawer's close button still returns focus to its row", async ({
    page,
    request
  }, testInfo) => {
    const email = await signInTo(page, request, testInfo, "toast-holds-over-drawer");
    await request.post("/__e2e/plan", {
      data: { ownerEmail: email, offerKey: "agency_workspace", subscription: true }
    });
    const id = await seed(request, { ownerEmail: email });
    await page.route("**/api/branding", (route) =>
      route.request().method() === "POST"
        ? route.fulfill({ status: 500, json: { error: "Branding didn’t save." } })
        : route.continue()
    );
    await page.goto(`/beta/reports/${id}?look=new#share`);
    const row = page.locator(".share-nl-row", { hasText: "Branding" });
    await row.click();
    const drawer = page.getByRole("dialog", { name: "Branding" });
    await drawer.getByLabel("Agency name").fill("North Studio");
    await drawer.getByRole("button", { name: "Save branding" }).click();
    const inDrawer = drawer.locator(".toast");
    await expect(inDrawer).toContainText("Branding didn’t save.");
    await settle(page);

    /** @param {import("@playwright/test").Locator} toast */
    const entrances = (toast) => toast.evaluate((element) => element.getAnimations().length);
    await drawer.getByRole("button", { name: "Close", exact: true }).click();
    await expect(drawer).toHaveCount(0);
    const onPage = notices(page).locator(".toast");
    await expect(onPage).toBeVisible();
    expect(await entrances(onPage), "no second entrance as the drawer closes").toBe(0);

    await row.click();
    await expect(inDrawer).toBeVisible();
    expect(await entrances(inDrawer), "no second entrance as the drawer opens").toBe(0);
    await drawer.getByRole("button", { name: "Close", exact: true }).click();
    await expect(drawer).toHaveCount(0);
    await expect(row).toBeFocused();
  });
});
