import { expect, signIn as signInWith, test, uniqueEmail } from "./fixtures.mjs";
import { reportMenu, seed, signIn } from "./support/report-session.mjs";

test.use({ allowFailedRequests: true });

/** @param {import("@playwright/test").Page} page */
const notices = (page) => page.getByRole("region", { name: "Notifications" });

/** @param {import("@playwright/test").Page} page @param {import("@playwright/test").APIRequestContext} request
 * @param {import("@playwright/test").TestInfo} testInfo @param {string} label */
async function paidBoard(page, request, testInfo, label) {
  const email = await signIn(page, request, testInfo, label);
  const id = await seed(request, { ownerEmail: email, busy: true, reportUrl: "https://orbitbikes.example/" });
  await request.post("/__e2e/paid-fix-pack", { data: { ownerEmail: email, reportId: id } });
  await page.goto(`/beta/reports/${id}?look=new`);
  await reportMenu(page, "Repair board");
  return email;
}

test("a repair board save that fails says so on screen, from the row that was saved", async ({
  page,
  request
}, testInfo) => {
  await paidBoard(page, request, testInfo, "row-save-fails");
  await page.route("**/repair-queue", (route) =>
    route.request().method() === "GET"
      ? route.continue()
      : route.fulfill({ status: 500, json: { error: "The queue is busy. Try again." } })
  );
  const row = page.locator(".issue-board-row").nth(3);
  await row.locator(".issue-board-summary").click();
  const save = row.getByRole("button", { name: "Save", exact: true });
  await save.scrollIntoViewIfNeeded();
  await save.click();
  await expect(notices(page).getByText("The queue is busy. Try again.")).toBeInViewport();
  await expect(page.locator(".team-repair-panel .form-message")).toHaveCount(0);
});

test("an invite the board's server refuses is named on the Email field", async ({ page, request }, testInfo) => {
  const email = await paidBoard(page, request, testInfo, "board-invite-own-email");
  const card = page.locator(".team-member-card");
  await card.getByRole("button", { name: "Invite", exact: true }).click();
  const field = card.getByLabel("Email");
  await field.fill(email);
  await page.route("**/api/team/members", (route) =>
    route.fulfill({ status: 400, json: { error: "You can’t invite your own email." } })
  );
  await card.getByRole("button", { name: "Send invite" }).click();
  await expect(field).toBeFocused();
  await expect(field).toHaveAttribute("aria-invalid", "true");
  await expect(field).toHaveAccessibleDescription("You can’t invite your own email.");
  await expect(field).toBeInViewport();
});

test("the invite form and the invited teammate read the same in Team settings and on the board", async ({
  page,
  request
}, testInfo) => {
  const email = uniqueEmail(testInfo, "one-invite-form");
  await signInWith(page, request, email, { look: "new" });
  await request.post("/__e2e/plan", { data: { ownerEmail: email, offerKey: "agency_workspace", subscription: true } });
  await page.goto("/beta/settings/team?look=new");
  await page.getByRole("button", { name: "Invite", exact: true }).click();
  const form = page.locator("form.settings-form");
  await expect(form.getByLabel("Name (optional)")).toBeVisible();
  await expect(form.getByRole("group", { name: "Sites" })).toBeVisible();
  const cancel = await form.getByRole("button", { name: "Cancel" }).boundingBox();
  const send = await form.getByRole("button", { name: "Send invite" }).boundingBox();
  expect(cancel.x, "Cancel sits before Send invite").toBeLessThan(send.x);
  await form.getByLabel("Email").fill(uniqueEmail(testInfo, "invited-mate"));
  await form.getByRole("button", { name: "Send invite" }).click();
  await expect(notices(page).getByText("Invite sent.")).toBeVisible();
  await expect(page.locator(".settings-list .team-seat-tag")).toHaveText("Invited, not joined yet");
});

test("adding a site that is already there says so", async ({ page, request }, testInfo) => {
  const email = uniqueEmail(testInfo, "add-site-twice");
  await signInWith(page, request, email, { look: "new" });
  await request.post("/__e2e/site", { data: { ownerEmail: email, host: "orbitbikes.example" } });
  await page.goto("/beta/sites?look=new");
  await page.getByRole("button", { name: "Add a site", exact: true }).click();
  await page.getByLabel("Domain").fill("orbitbikes.example");
  await page.getByRole("button", { name: "Add site", exact: true }).click();
  await expect(notices(page)).toContainText("orbitbikes.example is already in your sites.");
});

test("the focus ring of a scrolling tab strip's first and last tabs is not cut off", async ({
  page,
  request,
  isMobile
}, testInfo) => {
  test.skip(!isMobile, "tab rows only scroll on a phone");
  await signInWith(page, request, uniqueEmail(testInfo, "tab-ring"), { look: "new" });
  await page.setViewportSize({ width: 320, height: 640 });
  await page.goto("/beta/settings/general");
  const strip = page.getByRole("tablist", { name: "Settings" });
  await expect(strip).toHaveAttribute("data-more", /end/);
  const tabs = strip.getByRole("tab");
  const count = await tabs.count();
  await tabs.first().focus();
  for (let index = 0; index < count; index += 1) {
    if (index) await page.keyboard.press("ArrowRight");
    if (index && index < count - 1) continue;
    const tab = tabs.nth(index);
    await tab.focus();
    await expect
      .poll(() =>
        tab.evaluate((node) => {
          const ring = getComputedStyle(node, "::after");
          const box = node.getBoundingClientRect();
          const around = node.closest('[role="tablist"]').getBoundingClientRect();
          const left = box.left + parseFloat(ring.left) - 2;
          const right = box.right - parseFloat(ring.right) + 2;
          return Math.max(around.left - left, right - around.right);
        })
      )
      .toBeLessThanOrEqual(0.5);
  }
});
