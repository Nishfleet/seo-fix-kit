import { expect, signIn, test, uniqueEmail } from "./fixtures.mjs";

async function account(page, request, testInfo, tag) {
  const email = uniqueEmail(testInfo, tag);
  await signIn(page, request, email, { look: "new" });
  return email;
}

async function seedReport(request, data) {
  return (await (await request.post("/__e2e/reports", { data })).json()).id;
}

const stays = async (drawer) => {
  await expect(drawer).toBeVisible();
  await expect(drawer).not.toHaveAttribute("data-closing");
};

test("Escape closes the form in a connection drawer before the drawer", async ({ page, request }, testInfo) => {
  const email = await account(page, request, testInfo, "esc-connection-form");
  await request.post("/__e2e/plan", { data: { ownerEmail: email, offerKey: "agency_workspace" } });
  await request.post("/__e2e/site", { data: { ownerEmail: email, host: "esc-form.example" } });
  await seedReport(request, { ownerEmail: email, reportUrl: "https://esc-form.example/" });
  await page.goto("/beta/sites/esc-form.example#connections");
  await page.getByRole("button", { name: /Traffic without GA4/ }).click();
  const drawer = page.getByRole("dialog", { name: "Traffic without GA4" });
  const opener = drawer.getByRole("button", { name: /Use Plausible/ });
  await opener.click();
  const form = drawer.getByRole("button", { name: "Cancel", exact: true });
  await expect(form).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(form).toHaveCount(0);
  await expect(opener).toBeFocused();
  await stays(drawer);
  await page.keyboard.press("Escape");
  await expect(drawer).toBeHidden();
});

test("Escape closes the Google property form, which mounts once its choices load, before the drawer", async ({
  page,
  request
}, testInfo) => {
  const email = await account(page, request, testInfo, "esc-google-form");
  await request.post("/__e2e/plan", { data: { ownerEmail: email, offerKey: "agency_workspace" } });
  await request.post("/__e2e/site", { data: { ownerEmail: email, host: "esc-google.example" } });
  await page.route("**/api/google/properties", (route) =>
    route.fulfill({ json: { ok: true, sites: [], properties: [] } })
  );
  await page.route("**/api/google", (route) =>
    route.fulfill({
      json: {
        ok: true,
        configured: true,
        eligible: true,
        connection: { status: "active", scopes: {} },
        siteLinks: []
      }
    })
  );
  await page.goto("/beta/sites/esc-google.example#connections");
  await page.getByRole("button", { name: /Google data/ }).click();
  const drawer = page.getByRole("dialog", { name: "Google data" });
  const change = drawer.getByRole("button", { name: "Change", exact: true });
  await change.click();
  const property = drawer.getByLabel("Search Console property");
  await property.focus();
  await page.keyboard.press("Escape");
  await expect(property).toHaveCount(0);
  await expect(change).toBeFocused();
  await stays(drawer);
});

test("Escape cancels ignoring a problem before it closes the problem drawer", async ({ page, request }, testInfo) => {
  const email = await account(page, request, testInfo, "esc-ignore-form");
  const id = await seedReport(request, { ownerEmail: email });
  await page.goto(`/beta/reports/${id}`);
  await page.locator(".finding-row-button").first().click();
  const drawer = page.locator("dialog.problem-panel");
  await drawer.getByText("More details").click();
  const opener = drawer.getByRole("button", { name: "Ignore this problem" });
  await opener.click();
  const why = drawer.getByLabel("Why (optional)");
  await expect(why).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(why).toHaveCount(0);
  await expect(opener).toBeFocused();
  await stays(drawer);
  await page.keyboard.press("Escape");
  await expect(drawer).toHaveCount(0);
});

test("Escape dismisses the score chart readout before the client drawer", async ({ page, request }, testInfo) => {
  const email = await account(page, request, testInfo, "esc-chart-readout");
  await request.post("/__e2e/plan", { data: { ownerEmail: email, offerKey: "agency_workspace" } });
  for (const [score, daysAgo] of [
    [60, 14],
    [70, 7],
    [80, 1]
  ])
    await seedReport(request, { ownerEmail: email, score, daysAgo, reportUrl: "https://steady.example/" });
  await page.goto("/beta/agency");
  const table = page.getByRole("table", { name: "Clients, needing attention first" });
  await table.getByRole("row").nth(1).getByRole("button").first().click();
  const drawer = page.locator("dialog.agency-nl-panel");
  const chart = drawer.getByRole("slider");
  await chart.focus();
  await page.keyboard.press("ArrowLeft");
  const readout = drawer.locator(".nl-chart-tip");
  await expect(readout).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(readout).toHaveCount(0);
  await expect(chart).toBeFocused();
  await stays(drawer);
  await page.keyboard.press("Escape");
  await expect(drawer).toHaveCount(0);
});

test("the Help menu closes when the jump menu opens over it, so Escape closes the jump menu alone", async ({
  page,
  request
}, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "the top bar's Help menu is a computer layout");
  await account(page, request, testInfo, "esc-jump-over-help");
  await page.locator(".nl-topbar").getByRole("button", { name: "Help" }).click();
  const help = page.getByRole("dialog", { name: "Help" });
  await expect(help).toBeVisible();
  await page.keyboard.press("Control+k");
  const jump = page.getByRole("dialog", { name: "Jump to" });
  await expect(jump).toBeVisible();
  await expect(help).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(jump).toHaveCount(0);
});

test("the Help menu closes when focus leaves it, so a drawer opened next has Escape to itself", async ({
  page,
  request
}, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "the top bar's Help menu is a computer layout");
  const email = await account(page, request, testInfo, "esc-drawer-over-help");
  const id = await seedReport(request, { ownerEmail: email });
  await page.goto(`/beta/reports/${id}`);
  const row = page.locator(".finding-row-button").first();
  await expect(row).toBeVisible();
  await page.locator(".nl-topbar").getByRole("button", { name: "Help" }).click();
  const help = page.getByRole("dialog", { name: "Help" });
  await expect(help).toBeVisible();
  await expect(help.getByRole("searchbox")).toBeFocused();
  await row.focus();
  await page.keyboard.press("Enter");
  const drawer = page.locator("dialog.problem-panel");
  await expect(drawer).toBeVisible();
  await expect(help).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(drawer).toHaveCount(0);
  await expect(row).toBeFocused();
});

test("the More sheet closes when the jump menu opens over it, so Escape closes the jump menu alone", async ({
  page,
  request
}, testInfo) => {
  test.skip(testInfo.project.name === "desktop", "the More sheet is a phone layout");
  await account(page, request, testInfo, "esc-jump-over-more");
  await page.getByRole("button", { name: "More", exact: true }).click();
  const more = page.getByRole("dialog", { name: "More" });
  await expect(more).toBeVisible();
  await page.keyboard.press("Control+k");
  const jump = page.getByRole("dialog", { name: "Jump to" });
  await expect(jump).toBeVisible();
  await expect(more).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(jump).toHaveCount(0);
});

test("Escape on the account button closes the account menu", async ({ page, request }, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "the account menu is in the sidebar");
  await account(page, request, testInfo, "esc-account-button");
  const button = page.locator(".nl-account-button");
  await button.click();
  const menu = page.getByRole("group", { name: "Account" });
  await expect(menu).toBeVisible();
  await button.focus();
  await page.keyboard.press("Escape");
  await expect(menu).toHaveCount(0);
  await expect(button).toBeFocused();

  await button.click();
  await expect(menu).toBeVisible();
  await page.getByRole("navigation", { name: "App" }).getByRole("link", { name: "Reports" }).focus();
  await expect(menu).toHaveCount(0);
});

test.describe("with the tour showing", () => {
  test.use({ showTour: true });

  test("Escape closes the jump menu alone when it is over the first report tour", async ({
    page,
    request
  }, testInfo) => {
    const email = await account(page, request, testInfo, "esc-jump-over-tour");
    const id = await seedReport(request, { ownerEmail: email });
    await page.goto(`/beta/reports/${id}`);
    const card = page.locator(".coach-card");
    await expect(card.getByRole("button", { name: "Next" })).toBeFocused();
    await page.keyboard.press("Control+k");
    const jump = page.getByRole("dialog", { name: "Jump to" });
    await expect(jump).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(jump).toHaveCount(0);
    await expect(card).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(card).toHaveCount(0);
  });
});
