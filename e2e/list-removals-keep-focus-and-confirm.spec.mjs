import { expect, signIn, test, uniqueEmail } from "./fixtures.mjs";
import { busyReport, reportMenu } from "./support/report-session.mjs";

/** @param {import("@playwright/test").Page} page */
const notices = (page) => page.getByRole("region", { name: /Notifications/ });

test("deleting a comment confirms in a toast and moves focus to the next comment's Delete", async ({
  page,
  request
}, testInfo) => {
  const email = uniqueEmail(testInfo, "comment-removal");
  await signIn(page, request, email);
  const { id } = await (await request.post("/__e2e/reports", { data: { ownerEmail: email } })).json();
  await page.goto(`/beta/reports/${id}`);
  await page.locator(".report-header").getByLabel("More actions").click();
  await page.locator(".report-menu-panel").getByRole("button", { name: "Repair board" }).click();
  const card = page.locator(".issue-board-card").first();
  await card.locator("summary").click();
  const box = card.getByRole("combobox", { name: "Add a comment" });
  const comments = card.locator(".issue-comment");
  for (const [count, text] of [
    [1, "First note"],
    [2, "Second note"]
  ]) {
    await box.fill(text);
    await card.getByRole("button", { name: "Comment" }).click();
    await expect(comments).toHaveCount(count);
    await expect(box, "the form clears once the comment is posted").toHaveValue("");
  }

  const first = comments.first();
  await first.getByRole("button", { name: "Delete", exact: true }).click();
  await first.getByRole("button", { name: "Delete comment" }).click();
  await expect(comments).toHaveCount(1);
  await expect(notices(page)).toContainText("Comment deleted.");
  await expect(comments.first().getByRole("button", { name: "Delete", exact: true })).toBeFocused();

  await page.keyboard.press("Enter");
  await comments.first().getByRole("button", { name: "Delete comment" }).press("Enter");
  await expect(comments).toHaveCount(0);
  await expect(box, "the last comment gone, focus goes to the comment box").toBeFocused();
});

test("removing a client's portal login confirms in a toast and moves focus to the next login's Remove", async ({
  page,
  request
}, testInfo) => {
  const email = uniqueEmail(testInfo, "portal-removal");
  await signIn(page, request, email, { look: "new" });
  await request.post("/__e2e/plan", { data: { ownerEmail: email, offerKey: "agency_workspace" } });
  await request.post("/__e2e/reports", {
    data: { ownerEmail: email, score: 80, daysAgo: 1, reportUrl: "https://portalco.example/" }
  });
  for (const who of ["ana@portalco.example", "ben@portalco.example"]) {
    const added = await page.request.post("/api/agency/clients/portalco.example/portal-users", {
      data: { email: who }
    });
    expect(added.ok()).toBe(true);
  }
  await page.goto("/beta/agency?look=new");
  await page.getByRole("button", { name: "portalco.example" }).first().click();
  const panel = page.getByRole("dialog", { name: "portalco.example" });
  await panel.getByText("Portal logins").click();
  const logins = panel.getByRole("list", { name: "Portal logins" }).getByRole("listitem");
  await expect(logins).toHaveCount(2);

  const ana = logins.filter({ hasText: "ana@portalco.example" });
  await ana.getByRole("button", { name: "Remove", exact: true }).click();
  const confirm = ana.getByRole("button", { name: "Confirm remove", exact: true });
  await expect(confirm).toHaveAccessibleDescription("Removes the portal login for ana@portalco.example");
  await confirm.click();
  await expect(logins).toHaveCount(1);
  await expect(notices(page)).toContainText("Portal login removed.");
  await expect(logins.first().getByRole("button", { name: "Remove", exact: true })).toBeFocused();
});

test("Undo reached by Tab puts focus back where the action happened, with a ring that shows on the toast", async ({
  page,
  request
}, testInfo) => {
  await busyReport(page, request, testInfo, "undo-by-tab");
  await reportMenu(page, "Repair board");
  const rows = page.locator(".team-repair-panel .issue-board-row");
  await expect(rows).toHaveCount(12);
  await rows.nth(0).getByRole("checkbox").check();
  const bar = page.getByRole("toolbar", { name: "1 problem selected" });
  if (testInfo.project.name === "mobile") await bar.getByRole("button", { name: "Actions" }).click();
  const status = bar.getByLabel("Status");
  await status.selectOption("in_progress");
  await expect(notices(page)).toContainText("Updated 1 problem.");
  const inBoard = () => page.evaluate(() => Boolean(document.activeElement?.closest(".team-repair-panel")));
  await expect.poll(inBoard, "the change leaves focus on the board").toBe(true);

  const undo = notices(page).getByRole("button", { name: "Undo" });
  await page.evaluate(() => {
    const tabbable = [
      ...document.querySelectorAll('a[href], button:not([disabled]), input, select, textarea, summary, [tabindex="0"]')
    ].filter((element) => element.getClientRects().length > 0);
    const at = tabbable.findIndex((element) => element.closest(".toaster"));
    tabbable[at - 1].setAttribute("data-before-toasts", "");
    /** @type {HTMLElement} */ (tabbable[at - 1]).focus();
  });
  await page.keyboard.press("Tab");
  await expect(undo).toBeFocused();
  const ring = await undo.evaluate((button) => getComputedStyle(button).outlineColor);
  expect(ring, "the ring is white on the navy toast").toBe("rgb(255, 255, 255)");

  await page.keyboard.press("Enter");
  await expect(notices(page)).toContainText("Put back the status on 1 problem.");
  await expect(page.locator("[data-before-toasts]"), "focus does not land on the top bar").not.toBeFocused();
  await expect.poll(inBoard, "focus is back on the board, where the change came from").toBe(true);
});
