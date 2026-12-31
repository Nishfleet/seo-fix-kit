import { expect, signIn, test, uniqueEmail } from "./fixtures.mjs";

test("in the new look a tab or view picked in Ctrl+K over an open drawer takes focus on screen", async ({
  page,
  request
}, testInfo) => {
  const email = uniqueEmail(testInfo, "jump-over-drawer");
  await signIn(page, request, email, { look: "new" });
  await request.post("/__e2e/plan", { data: { ownerEmail: email, offerKey: "agency_workspace" } });
  const { id } = await (await request.post("/__e2e/reports", { data: { ownerEmail: email, busy: true } })).json();
  await page.goto(`/beta/reports/${id}?look=new`);
  const drawer = page.locator("dialog.side-panel");
  const jump = page.getByRole("combobox", { name: "Jump to a client, site, report or page" });
  const pick = async (/** @type {string} */ name) => {
    await page.keyboard.press("ControlOrMeta+k");
    await jump.fill(name);
    await page.getByRole("option").filter({ hasText: "This report" }).filter({ hasText: name }).first().click();
    await expect(drawer).toHaveCount(0);
  };
  const tab = (/** @type {RegExp} */ name) => page.getByRole("tab", { name });
  const heading = (/** @type {string} */ name) => page.getByRole("heading", { level: 1, name });
  const openProblem = async () => {
    await tab(/^To fix/).click();
    await page.locator(".finding-row-button").first().click();
    await expect(drawer).toBeVisible();
  };

  for (const name of ["Fixed", "Pages", "History"]) {
    await openProblem();
    await pick(name);
    await expect(tab(new RegExp(`^${name}`))).toBeFocused();
    await expect(tab(new RegExp(`^${name}`))).toBeInViewport();
  }

  await openProblem();
  await pick("To fix");
  await expect(tab(/^To fix/)).toBeFocused();
  await expect(tab(/^To fix/)).toBeInViewport();

  await openProblem();
  await pick("Insights");
  await expect(heading("Insights")).toBeFocused();
  await expect(heading("Insights")).toBeInViewport();

  for (const name of ["To fix", "Pages", "Insights"]) {
    await page.goto(`/beta/reports/${id}?look=new#share`);
    await page.locator(".share-nl-row", { hasText: "Branding" }).click();
    await expect(drawer).toBeVisible();
    await pick(name);
    const target = name === "Insights" ? heading(name) : tab(new RegExp(`^${name}`));
    await expect(target).toBeFocused();
    await expect(target).toBeInViewport();
  }
});
