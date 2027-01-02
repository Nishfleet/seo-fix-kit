import { expect, signIn, test, uniqueEmail } from "./fixtures.mjs";
import { seedSite } from "./support/seed-site.mjs";

test("a link to another app page opens it without reloading the app and puts focus on its heading", async ({
  page,
  request
}, testInfo) => {
  const email = uniqueEmail(testInfo, "in-app-link");
  await signIn(page, request, email, { look: "new" });
  for (const host of ["one", "two", "three", "four", "five"])
    await seedSite(request, email, `${host}.example`, [60, 70]);

  await page.goto("/beta");
  const more = page.getByRole("link", { name: "1 more" });
  await expect(more).toBeVisible();
  await page.evaluate(() => Object.assign(window, { appStayedLoaded: true }));
  await more.click();

  await expect(page).toHaveURL(/\/beta\/sites$/);
  const heading = page.getByRole("heading", { level: 1, name: "Sites" });
  await expect(heading).toBeFocused();
  expect(await page.evaluate(() => Boolean(Reflect.get(window, "appStayedLoaded")))).toBe(true);
});

test("paging the Reports list keeps focus on the pager while it shows, and on the list once it scrolls away", async ({
  page,
  request
}, testInfo) => {
  const email = uniqueEmail(testInfo, "reports-pager-focus");
  await signIn(page, request, email, { look: "new" });
  for (let index = 0; index < 26; index += 1) {
    await request.post("/__e2e/reports", {
      data: { ownerEmail: email, score: 60, daysAgo: index, reportUrl: `https://pager-${index}.example/` }
    });
  }

  await page.goto("/beta/reports");
  await expect(page.getByText("1 – 25 of 26 reports")).toBeVisible();
  const previous = page.getByRole("button", { name: "Previous" });
  const next = page.getByRole("button", { name: "Next" });
  await expect(previous).toBeDisabled();
  await next.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByText("26 – 26 of 26 reports")).toBeVisible();
  await expect(next).toBeDisabled();
  await expect(next).toBeFocused();

  await page.keyboard.press("Enter");
  await expect(page.getByText("26 – 26 of 26 reports")).toBeVisible();
  await page.keyboard.press("Shift+Tab");
  await expect(previous).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.getByText("1 – 25 of 26 reports")).toBeVisible();
  await expect(previous).toBeDisabled();
  await expect(previous, "the longer first page pushes the pager off screen").not.toBeInViewport();
  const list = page.getByRole("group", { name: "Current page", exact: true });
  await expect(list).toBeFocused();
  await expect(list).toBeInViewport();
});

test("turning to the last page of the Clients list keeps focus on the pager", async ({ page, request }, testInfo) => {
  const email = uniqueEmail(testInfo, "clients-pager-focus");
  await signIn(page, request, email, { look: "new" });
  await request.post("/__e2e/plan", { data: { ownerEmail: email, offerKey: "agency_workspace" } });
  for (let index = 1; index <= 26; index += 1) {
    await request.post("/__e2e/reports", {
      data: { ownerEmail: email, score: 60, reportUrl: `https://client${String(index).padStart(2, "0")}.example/` }
    });
  }

  await page.goto("/beta/agency");
  const range = page.locator(".rl-foot .rl-range");
  await expect(range).toHaveText("1 – 25 of 26 clients");
  const next = page.getByRole("button", { name: "Next" });
  await next.focus();
  await page.keyboard.press("Enter");
  await expect(range).toHaveText("26 – 26 of 26 clients");
  await expect(next).toBeDisabled();
  await expect(next).toBeFocused();
});

test("when Back changes a site's tab, focus moves to the newly selected tab", async ({ page, request }, testInfo) => {
  const email = uniqueEmail(testInfo, "site-tab-back-focus");
  await signIn(page, request, email, { look: "new" });
  await seedSite(request, email, "tab-focus.example", [60, 70]);

  await page.goto("/beta/sites/tab-focus.example");
  await page.getByRole("tab", { name: /Reports/ }).click();
  await page.getByRole("tab", { name: /Pages/ }).click();
  const connections = page.getByRole("tab", { name: /Connections/ });
  await connections.click();
  await expect(connections).toBeFocused();

  await page.goBack();
  await expect(page).toHaveURL(/#pages$/);
  const pages = page.getByRole("tab", { name: /Pages/ });
  await expect(pages).toHaveAttribute("aria-selected", "true");
  await expect(pages).toBeFocused();
  await expect(pages).toHaveAttribute("tabindex", "0");
});
