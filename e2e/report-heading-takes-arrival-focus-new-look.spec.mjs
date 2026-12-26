import { expect, test } from "./fixtures.mjs";
import { seed, signIn } from "./support/report-session.mjs";

test("opening a report from the Reports list puts focus on its heading, and Back returns it to the list's heading", async ({
  page,
  request
}, testInfo) => {
  const email = await signIn(page, request, testInfo, "report-arrival-focus");
  await seed(request, { ownerEmail: email, busy: true, reportUrl: "https://arrival.example/" });

  await page.goto("/beta/reports?look=new");
  const listHeading = page.getByRole("heading", { level: 1, name: "Reports" });
  await expect(listHeading).toBeVisible();
  await expect(listHeading, "the first load leaves focus alone").not.toBeFocused();

  await page
    .getByRole("link", { name: /arrival\.example/ })
    .first()
    .click();
  await expect(page).toHaveURL(/\/beta\/reports\/[^/?#]+/);
  const reportHeading = page.locator(".report-header h1");
  await expect(reportHeading).toContainText("arrival.example");
  await expect(reportHeading).toBeFocused();

  await page.goBack();
  await expect(listHeading).toBeFocused();
});

test("Back after moving between pages from the sidebar puts focus on the page's heading, not the old nav link", async ({
  page,
  request
}, testInfo) => {
  test.skip(testInfo.project.name === "mobile", "the sidebar is the phone tab bar and More sheet there");
  await signIn(page, request, testInfo, "sidebar-back-focus");
  await page.goto("/beta/reports?look=new");
  const reportsHeading = page.getByRole("heading", { level: 1, name: "Reports" });
  await expect(reportsHeading).toBeVisible();

  await page.locator(".app-sidebar").getByRole("link", { name: "Sites" }).click();
  const sitesHeading = page.getByRole("heading", { level: 1, name: "Sites" });
  await expect(sitesHeading, "a nav click lands on the new page's heading").toBeFocused();

  await page.goBack();
  await expect(reportsHeading).toBeFocused();
});

test("choosing a settings tab by arrow key keeps focus on the tab, not the heading", async ({
  page,
  request
}, testInfo) => {
  await signIn(page, request, testInfo, "settings-tab-focus");
  await page.goto("/beta/settings?look=new");
  const general = page.getByRole("tab", { name: "General" });
  await expect(general).toHaveAttribute("aria-selected", "true");
  await general.focus();
  await page.keyboard.press("ArrowRight");
  const next = page.locator('[role="tab"][aria-selected="true"]');
  await expect(next).not.toHaveText("General");
  await expect(next).toBeFocused();
});
