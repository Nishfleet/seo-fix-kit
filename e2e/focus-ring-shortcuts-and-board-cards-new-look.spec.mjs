import { expect, signIn, test, uniqueEmail } from "./fixtures.mjs";

/** @param {import("@playwright/test").Page} page @param {import("@playwright/test").APIRequestContext} request
 * @param {import("@playwright/test").TestInfo} testInfo @param {string} tag */
async function busyReport(page, request, testInfo, tag) {
  const email = uniqueEmail(testInfo, tag);
  await signIn(page, request, email, { look: "new" });
  await request.post("/__e2e/plan", { data: { ownerEmail: email, offerKey: "agency_workspace" } });
  const { id } = await (await request.post("/__e2e/reports", { data: { ownerEmail: email, busy: true } })).json();
  return id;
}

test("in the new look a key press after a click on blank space rings nothing around the page", async ({
  page,
  request,
  isMobile
}, testInfo) => {
  test.skip(isMobile, "needs a keyboard");
  await signIn(page, request, uniqueEmail(testInfo, "blank-click-ring"), { look: "new" });
  await page.goto("/beta?look=new");
  await expect(page.getByRole("heading", { level: 1, name: "Home" })).toBeVisible();
  const main = page.getByRole("main");
  await main.click({ position: { x: 5, y: 5 } });
  await expect(main).toBeFocused();
  for (const key of ["ArrowDown", "Space", "q"]) {
    await page.keyboard.press(key);
    await expect(main).toHaveCSS("outline-style", "none");
  }
});

test("in the new look the skip link rings the content it jumps to, until focus moves on", async ({
  page,
  request,
  isMobile
}, testInfo) => {
  test.skip(isMobile, "needs a keyboard");
  await signIn(page, request, uniqueEmail(testInfo, "skip-link-ring"), { look: "new" });
  await page.goto("/beta?look=new");
  await expect(page.getByRole("heading", { level: 1, name: "Home" })).toBeVisible();
  await page.getByRole("link", { name: "Skip to content" }).focus();
  await page.keyboard.press("Enter");
  const main = page.getByRole("main");
  await expect(main).toBeFocused();
  await expect(main).toHaveCSS("outline-style", "solid");
  await page.keyboard.press("Tab");
  await expect(main).not.toBeFocused();
  await main.click({ position: { x: 5, y: 5 } });
  await page.keyboard.press("ArrowDown");
  await expect(main).toHaveCSS("outline-style", "none");
});

test("in the new look the shortcuts sheet offers a report's views only on a report", async ({
  page,
  request,
  isMobile
}, testInfo) => {
  test.skip(isMobile, "keyboard shortcuts are for desktop");
  const id = await busyReport(page, request, testInfo, "shortcut-scope");
  const sheet = page.getByRole("dialog", { name: "Keyboard shortcuts" });
  const views = sheet.getByText(/^(To fix tab|Repair board|Pages tab|Insights)$/);
  await page.goto("/beta/settings?look=new");
  await expect(page.getByRole("heading", { level: 1, name: "Settings" })).toBeVisible();
  await page.locator("body").press("?");
  await expect(sheet.getByText("Developers", { exact: true })).toBeVisible();
  await expect(views).toHaveCount(0);
  await page.goto(`/beta/reports/${id}?look=new`);
  await expect(page.getByRole("tablist", { name: "Report sections" })).toBeVisible();
  await page.locator("body").press("?");
  await expect(sheet.getByRole("heading", { name: "On a report" })).toBeVisible();
  await expect(views).toHaveCount(4);
});

test("in the new look every card on the Repair board has one style", async ({ page, request, isMobile }, testInfo) => {
  const id = await busyReport(page, request, testInfo, "board-card-style");
  const panel = page.locator("#report-panel-repair");
  const cards = panel.locator(
    ".team-member-card, .cms-connect-option, .ai-fixes-panel, .fix-kit-code-hosts, .assistant-panel, .remediation-brief-panel"
  );
  for (const width of isMobile ? [320, 390] : [1440]) {
    await page.setViewportSize({ width, height: 860 });
    await page.goto(`/beta/reports/${id}?look=new#repair`);
    await expect(panel.locator(".team-member-card")).toBeVisible();
    await expect(panel.locator(".cms-connect-option").first()).toBeVisible();
    await expect(panel.locator(".assistant-panel")).toBeVisible();
    await page.waitForLoadState("networkidle");
    const styles = await cards.evaluateAll((nodes) =>
      nodes.map((node) => {
        const style = getComputedStyle(node);
        return `${style.backgroundColor} ${style.border} ${style.borderRadius} ${style.padding}`;
      })
    );
    expect(styles.length).toBeGreaterThan(4);
    expect([...new Set(styles)], `card styles at ${width}`).toHaveLength(1);
  }
});
