import { expect, signIn, test, uniqueEmail } from "./fixtures.mjs";

const HOSTS = Array.from({ length: 16 }, (_, index) => `row-${String(index).padStart(2, "0")}.example`);

for (const list of [
  { name: "Reports", path: "/beta/reports", opened: /\/beta\/reports\/[^/?#]+$/ },
  { name: "Sites", path: "/beta/sites", opened: /\/beta\/sites\/row-\d\d\.example$/ }
]) {
  test(`in the new look a row link on the ${list.name} list opens its page at the top, and Ctrl-click leaves the list where it is`, async ({
    page,
    request,
    isMobile
  }, testInfo) => {
    const email = uniqueEmail(testInfo, `row-link-${list.name.toLowerCase()}`);
    await signIn(page, request, email, { look: "new" });
    await request.post("/__e2e/plan", { data: { ownerEmail: email, offerKey: "agency_workspace" } });
    for (const host of HOSTS) {
      await request.post("/__e2e/site", { data: { ownerEmail: email, host } });
      await request.post("/__e2e/reports", { data: { ownerEmail: email, reportUrl: `https://${host}/` } });
    }
    await page.setViewportSize(isMobile ? { width: 390, height: 664 } : { width: 1440, height: 600 });
    const rows = page.getByRole("table", { name: list.name, exact: true }).locator("tbody tr");
    const lastLink = rows.last().locator("[data-row-link]");
    const scrolledList = async () => {
      await page.goto(list.path);
      await expect(rows.nth(9)).toBeVisible();
      await lastLink.scrollIntoViewIfNeeded();
      await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(200);
    };
    const openedAtTop = async () => {
      await expect(page).toHaveURL(list.opened);
      await expect(page.getByRole("heading", { level: 1 })).toBeInViewport();
      await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
    };

    await scrolledList();
    await lastLink.click();
    await openedAtTop();

    await scrolledList();
    await lastLink.focus();
    await page.keyboard.press("Enter");
    await openedAtTop();

    if (isMobile) return;
    for (const key of ["Control", "Shift"]) {
      await scrolledList();
      const before = page.url();
      const tab = page.context().waitForEvent("page");
      await lastLink.click({ modifiers: [key] });
      await (await tab).close();
      expect(page.url(), `${key}-click leaves this tab on the list`).toBe(before);
    }

    await scrolledList();
    await rows.last().locator("td").nth(1).click();
    await openedAtTop();
  });
}
