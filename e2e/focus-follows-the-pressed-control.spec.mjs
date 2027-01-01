import { expect, test, typeLikeAPerson, uniqueEmail } from "./fixtures.mjs";
import { busyReport, reportMenu, seed, signIn } from "./support/report-session.mjs";

/** @param {import("@playwright/test").Page} page */
const board = (page) => page.locator(".team-repair-panel");

/** @param {import("@playwright/test").Page} page */
const focusIsOnThePage = (page) => page.evaluate(() => document.activeElement === document.body);

/** @param {import("@playwright/test").Page} page @param {import("@playwright/test").APIRequestContext} request
 * @param {import("@playwright/test").TestInfo} testInfo @param {string} label */
async function wordPressReport(page, request, testInfo, label) {
  const email = await signIn(page, request, testInfo, label);
  const site = `https://${email
    .split("@")[0]
    .replace(/[^a-z0-9-]/g, "-")
    .slice(-50)}.wp.example`;
  const id = await seed(request, {
    ownerEmail: email,
    reportUrl: `${site}/`,
    pages: [{ url: `${site}/`, static: { generator: "WordPress 6.5.2" } }]
  });
  await request.post("/__e2e/paid-fix-pack", { data: { ownerEmail: email, reportId: id, siteUrl: `${site}/` } });
  await page.route(`${site}/wp-admin/authorize-application.php*`, (route) => {
    const success = new URL(new URL(route.request().url()).searchParams.get("success_url"));
    success.searchParams.set("site_url", site);
    success.searchParams.set("user_login", "editor");
    success.searchParams.set("password", "abcd efgh ijkl");
    return route.fulfill({
      status: 302,
      headers: { location: new URL(success.pathname + success.search, page.url()).href }
    });
  });
  await page.goto(`/beta/reports/${id}?look=new`);
  await reportMenu(page, "Repair board");
  const panel = page.getByRole("region", { name: "Apply fixes in your CMS" });
  await panel.getByRole("button", { name: "Connect WordPress" }).click();
  await expect(panel.getByText(/Connected to WordPress/)).toBeVisible();
  return panel;
}

test("returning from the WordPress connect focuses the connected status, and the next Tab reaches Preview", async ({
  page,
  request
}, testInfo) => {
  const panel = await wordPressReport(page, request, testInfo, "cms-return-focus");
  const status = panel.getByRole("status").filter({ hasText: "Access approved." });
  await expect(status).toBeFocused();
  await expect(status).toBeInViewport();
  await page.keyboard.press("Tab");
  await expect(panel.getByRole("button", { name: /^Preview \d+ fix/ })).toBeFocused();
});

test("previewing CMS fixes with Enter moves focus into the preview instead of dropping it", async ({
  page,
  request
}, testInfo) => {
  const panel = await wordPressReport(page, request, testInfo, "cms-preview-focus");
  await panel.getByRole("button", { name: /^Preview \d+ fix/ }).focus();
  await page.keyboard.press("Enter");
  await expect(panel.getByRole("button", { name: /^Apply \d+ change/ })).toBeVisible();
  const preview = panel.getByRole("group", { name: /^Preview of \d+ change/ });
  await expect(preview).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(preview.locator(".cms-rows").getByRole("checkbox").first()).toBeFocused();
});

test("Select all on the Repair board keeps focus on the button as it becomes Clear selection, then on the checkbox", async ({
  page,
  request
}, testInfo) => {
  await busyReport(page, request, testInfo, "board-select-focus");
  await reportMenu(page, "Repair board");
  const selectAll = board(page).locator(".issue-board-select-all");
  await selectAll.getByRole("checkbox").check();
  await selectAll.getByRole("button", { name: "Select all 100" }).focus();
  await page.keyboard.press("Enter");
  const clear = selectAll.getByRole("button", { name: "Clear selection" });
  await expect(clear).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(selectAll.getByRole("checkbox")).not.toBeChecked();
  await expect(selectAll.getByRole("checkbox")).toBeFocused();
});

test("selecting every fix on the Repair board is announced politely", async ({ page, request }, testInfo) => {
  await busyReport(page, request, testInfo, "board-select-announce");
  await reportMenu(page, "Repair board");
  const selectAll = board(page).locator(".issue-board-select-all");
  const said = selectAll.locator("[aria-live=polite]");
  await expect(said).toHaveText("Select all");
  await selectAll.getByRole("checkbox").check();
  await expect(said).toHaveText("12 selected");
  await selectAll.getByRole("button", { name: "Select all 100" }).click();
  await expect(said).toHaveText("All 100 selected");
});

test("after a bulk action on the Repair board, focus returns to the select-all checkbox", async ({
  page,
  request
}, testInfo) => {
  await busyReport(page, request, testInfo, "board-bulk-focus");
  await reportMenu(page, "Repair board");
  const selectAll = board(page).locator(".issue-board-select-all");
  await selectAll.getByRole("checkbox").check();
  const bar = page.getByRole("toolbar", { name: "12 problems selected" });
  if (testInfo.project.name === "mobile") await bar.getByRole("button", { name: "Actions" }).click();
  await bar.getByLabel("Status").focus();
  await bar.getByLabel("Status").selectOption("in_progress");
  await expect(bar).toBeHidden();
  await expect(selectAll.getByRole("checkbox")).toBeFocused();
  expect(await focusIsOnThePage(page)).toBe(false);
});

test("signing in with the emailed code lands focus on the Home heading", async ({ page, request }, testInfo) => {
  const email = uniqueEmail(testInfo, "code-home-focus");
  await page.goto("/beta?look=new");
  await page.getByLabel("Email").fill(email);
  await typeLikeAPerson(page);
  await page.getByRole("button", { name: "Email me a sign-in link" }).click();
  let code = "";
  await expect
    .poll(async () => {
      const messages = await (await request.get(`/__e2e/emails?to=${encodeURIComponent(email)}`)).json();
      code = messages.at(-1)?.text.match(/\b(\d{6})\b/)?.[1] || "";
      return code;
    })
    .not.toBe("");
  await page.locator("#signin-code").fill(code);
  await page.locator("#signin-code").press("Enter");
  await expect(page.getByRole("heading", { level: 1, name: "Home" })).toBeFocused();
});

test("opening a report straight at #share lands focus on the Share heading", async ({ page, request }, testInfo) => {
  const email = await signIn(page, request, testInfo, "share-deep-focus");
  const id = await seed(request, { ownerEmail: email, reportUrl: "https://fernway.example/" });
  await page.goto(`/beta/reports/${id}?look=new#share`);
  await expect(page.getByRole("heading", { level: 1, name: "Share and white-label" })).toBeFocused();
});

test("pressing Continue on a new sign-in email moves focus to the code field it is replaced by", async ({
  page,
  request
}, testInfo) => {
  await signIn(page, request, testInfo, "email-change-focus");
  await page.goto("/beta/settings");
  const card = page.locator("section", { has: page.getByRole("heading", { name: "Sign-in email" }) });
  await card.getByLabel("New email").fill(uniqueEmail(testInfo, "email-change-next"));
  await card.getByRole("button", { name: "Continue" }).focus();
  await page.keyboard.press("Enter");
  await expect(card.getByLabel(/^Code sent to/)).toBeFocused();
});

test("a Repair board filter with no rows keeps the live count and announces that nothing matches", async ({
  page,
  request
}, testInfo) => {
  await busyReport(page, request, testInfo, "board-empty-announce");
  await reportMenu(page, "Repair board");
  const live = board(page).locator(".issue-board-column > p[aria-live=polite]");
  await expect(live).toHaveText("Showing 1–12 of 100 page fixes");
  const region = await live.elementHandle();
  await board(page).getByRole("combobox", { name: "View" }).selectOption("regressed");
  await expect(board(page).getByText("No fixes with this status.")).toBeVisible();
  expect(await region.evaluate((element) => element.isConnected), "the same live region stays in the page").toBe(true);
  expect(await region.textContent()).toBe("No page fixes match");
});

test("connecting GitLab from the Repair board focuses its connected status instead of dropping focus", async ({
  page,
  request
}, testInfo) => {
  const email = await signIn(page, request, testInfo, "board-gitlab-connected");
  const id = await seed(request, { ownerEmail: email, busy: true, reportUrl: "https://orbitbikes.example/" });
  await request.post("/__e2e/paid-fix-pack", { data: { ownerEmail: email, reportId: id } });
  let saved = false;
  await page.route("**/api/trackers", (route) => {
    if (route.request().method() !== "POST") return route.fallback();
    saved = true;
    return route.fulfill({ json: { ok: true } });
  });
  await page.route("**/gitlab-mr", async (route) => {
    if (!saved || route.request().method() !== "GET") return route.fallback();
    return route.fulfill({ json: { ok: true, connected: "orbit/site", mergeRequests: [] } });
  });
  await page.goto(`/beta/reports/${id}?look=new`);
  await reportMenu(page, "Repair board");
  const section = page.getByRole("region", { name: "Get the fixes as a pull request" });
  await section.getByRole("button", { name: "Connect GitLab", exact: true }).click();
  const form = section.getByRole("group", { name: "Connect GitLab" });
  await form.getByLabel("Access token").fill("glpat-example");
  await form.getByLabel("GitLab project").fill("orbit/site");
  await form.getByLabel("Access token").press("Enter");
  const status = section.getByRole("status").filter({ hasText: "GitLab is connected." });
  await expect(status).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(section.getByRole("button", { name: "Open a GitLab merge request" })).toBeFocused();
});

test("undoing applied CMS changes focuses the entry's headline and drops the live check it no longer has", async ({
  page,
  request
}, testInfo) => {
  const panel = await wordPressReport(page, request, testInfo, "cms-undo-focus");
  await panel.getByRole("button", { name: /^Preview \d+ fix/ }).click();
  await panel.getByRole("button", { name: /^Apply \d+ change/ }).click();
  await panel.getByRole("button", { name: "Check it worked" }).click();
  await expect(panel.getByText(/fields show on the live page/)).toBeVisible();

  const undo = panel.getByRole("button", { name: "Undo" });
  await expect(undo).toBeEnabled();
  await undo.focus();
  await page.keyboard.press("Enter");
  const headline = panel.locator(".cms-application > p").first();
  await expect(headline).toContainText("Undone");
  await expect.soft(headline).toBeFocused();
  await expect(panel.getByText(/fields show on the live page/)).toHaveCount(0);
  await expect(panel.getByRole("button", { name: "Run the check again" })).toHaveCount(0);
});
