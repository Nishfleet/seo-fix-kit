import { expect, signIn, test, uniqueEmail } from "./fixtures.mjs";

test("stepping between clients keeps the drawer open and focus on the pressed button", async ({
  page,
  request
}, testInfo) => {
  const email = uniqueEmail(testInfo, "client-steps");
  await signIn(page, request, email, { look: "new" });
  await request.post("/__e2e/plan", { data: { ownerEmail: email, offerKey: "agency_workspace" } });
  for (const host of ["alpha.example", "bravo.example"])
    await request.post("/__e2e/reports", { data: { ownerEmail: email, reportUrl: `https://${host}/` } });
  await page.goto("/beta/agency?look=new");
  const table = page.getByRole("table", { name: "Clients, needing attention first" });
  await table.getByRole("row").nth(1).getByRole("button").first().click();
  const drawer = page.locator("dialog.agency-nl-panel");
  await expect(drawer).toBeVisible();
  await drawer.evaluate((element) => (element.dataset.sameDrawer = ""));
  const next = drawer.getByRole("button", { name: "Next client" });
  await next.focus();
  await page.keyboard.press("Enter");
  await expect(drawer.getByText("2 of 2")).toBeVisible();
  await expect(drawer).toHaveAttribute("data-same-drawer", "");
  await expect(next).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(drawer).toBeVisible();
  await expect(next).toBeFocused();
  await expect(next).toHaveAttribute("aria-disabled", "true");
});

test("Show older activity keeps focus while it loads and when nothing older is left", async ({
  page,
  request
}, testInfo) => {
  test.slow();
  const email = uniqueEmail(testInfo, "older-activity");
  await signIn(page, request, email, { look: "new" });
  const event = (id) => ({ id, label: `Change ${id}`, target: "", at: "2026-12-01T10:00:00.000Z" });
  await page.route("**/api/account/audit-log*", (route) => {
    const older = new URL(route.request().url()).searchParams.has("before");
    return route.fulfill({
      json: older
        ? { ok: true, events: [event("two")] }
        : { ok: true, events: [event("one")], nextBefore: "2026-12-01" }
    });
  });
  await page.goto("/beta/settings/security?look=new");
  const more = page.getByRole("button", { name: "Show older activity" });
  await more.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("cell", { name: "Change two" })).toBeVisible();
  await expect(page.getByRole("button", { name: "No older activity" })).toBeFocused();
});

test("a G shortcut lands on the new page's heading with a visible ring", async ({
  page,
  request,
  isMobile
}, testInfo) => {
  test.skip(isMobile, "shortcuts need a keyboard");
  await signIn(page, request, uniqueEmail(testInfo, "g-ring"), { look: "new" });
  await page.getByRole("heading", { level: 1 }).click();
  for (const [key, name] of [
    ["s", "Sites"],
    ["r", "Reports"]
  ]) {
    await page.keyboard.press("g");
    await page.keyboard.press(key);
    const heading = page.getByRole("heading", { level: 1, name });
    await expect(heading).toBeFocused();
    await expect(heading).toHaveCSS("outline-style", "solid");
  }
});
