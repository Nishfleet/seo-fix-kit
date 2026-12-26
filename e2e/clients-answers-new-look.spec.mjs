import { expect, signIn, test, uniqueEmail } from "./fixtures.mjs";

/** @param {import("@playwright/test").Page} page @param {import("@playwright/test").APIRequestContext} request
 * @param {import("@playwright/test").TestInfo} testInfo @param {string} label @returns {Promise<string>} the id of a
 *   report for the one client of a new agency workspace */
const workspace = async (page, request, testInfo, label) => {
  const email = uniqueEmail(testInfo, label);
  await signIn(page, request, email, { look: "new" });
  await request.post("/__e2e/plan", { data: { ownerEmail: email, offerKey: "agency_workspace" } });
  const report = await request.post("/__e2e/reports", {
    data: { ownerEmail: email, score: 60, reportUrl: "https://client.example/", busy: true }
  });
  return (await report.json()).id;
};

test("making a client form link keeps focus on the link that replaces the button", async ({
  page,
  request
}, testInfo) => {
  await workspace(page, request, testInfo, "intake-focus");
  await page.goto("/beta/agency?look=new");
  await page.getByRole("button", { name: "Add a client" }).click();
  const dialog = page.getByRole("dialog", { name: "Add a client" });
  await dialog.getByRole("button", { name: "Get new client form link" }).press("Enter");
  await expect(dialog.getByRole("button", { name: "Copy new client form link" })).toBeFocused();

  await page.goto("/beta/agency?look=new&client=client.example");
  const panel = page.getByRole("dialog", { name: "client.example" });
  await panel.locator("summary").filter({ hasText: "More" }).click();
  await panel.getByRole("button", { name: "Get intake form link" }).press("Enter");
  await expect(panel.getByRole("button", { name: "Copy intake form link" })).toBeFocused();
  await panel.getByRole("button", { name: "Turn off link" }).click();
  await panel.getByRole("button", { name: "Turn this link off" }).press("Enter");
  await expect(panel.getByRole("button", { name: "Get intake form link" })).toBeFocused();
});

test.describe("refused by the server", () => {
  test.use({ allowFailedRequests: true });

  test("a server refusal on Clients sits on the field it is about", async ({ page, request }, testInfo) => {
    await workspace(page, request, testInfo, "client-refusals");
    const refuse = (url, message) =>
      page.route(url, (route) =>
        route.request().method() === "POST"
          ? route.fulfill({ status: 400, json: { error: message } })
          : route.continue()
      );
    await refuse("**/api/agency/prospects", "Those aren't websites.");
    await refuse("**/api/agency/clients/*/portal-users", "That address can't take a login.");
    await refuse("**/api/agency/clients/*/log", "That note can't be saved.");

    await page.goto("/beta/agency?look=new&tab=prospects");
    await page.getByRole("button", { name: "Check a list" }).click();
    const list = page.getByRole("textbox", { name: "Websites, one per line" });
    await list.fill("!!!");
    await page.getByRole("button", { name: "Check these sites" }).click();
    await expect(list).toHaveAttribute("aria-invalid", "true");
    await expect(list).toHaveAccessibleDescription("Those aren't websites.");
    await expect(list).toBeFocused();

    await page.goto("/beta/agency?look=new&client=client.example");
    const panel = page.getByRole("dialog", { name: "client.example" });
    await panel.locator("summary").filter({ hasText: "Portal logins" }).click();
    const email = panel.getByRole("textbox", { name: "Give a client portal login" });
    await email.fill("one@client.example");
    await panel.getByRole("button", { name: "Add login" }).click();
    await expect(email).toHaveAccessibleDescription("That address can't take a login.");
    await expect(email).toBeFocused();

    await panel.locator("summary").filter({ hasText: "Work log" }).click();
    const note = panel.getByRole("textbox", { name: "Add a note" });
    await note.fill("Sent the report");
    await panel.getByRole("button", { name: "Add note" }).click();
    await expect(note).toHaveAccessibleDescription("That note can't be saved.");
  });
});

test("on a phone the Clients menus, dialog close and proposal page take a 40px press", async ({
  page,
  request,
  isMobile
}, testInfo) => {
  test.skip(!isMobile, "40px is the phone target");
  const id = await workspace(page, request, testInfo, "clients-targets");
  await page.goto("/beta/agency?look=new");
  const made = await page.evaluate(async (reportId) => {
    const response = await fetch(`/api/reports/${reportId}/proposals`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ title: "Plan", price: 100, currency: "USD", bookingUrl: "https://book.example/x" })
    });
    return response.json();
  }, id);
  const takes40px = async (control) => {
    await control.evaluate((element) => element.scrollIntoView({ block: "center" }));
    return control.evaluate((element) => {
      const box = element.getBoundingClientRect();
      const [x, y] = [box.left + box.width / 2, box.top + box.height / 2];
      return [y - 19, y + 19].every((top) => element.contains(document.elementFromPoint(x, top)));
    });
  };

  await page.getByRole("button", { name: "Add a client" }).click();
  expect(await takes40px(page.getByRole("button", { name: "Close", exact: true })), "Close").toBe(true);

  await page.goto("/beta/agency?look=new&tab=proposals");
  const more = page.locator(".agency-nl-proposals summary").first();
  expect(await takes40px(more), "More").toBe(true);
  await more.click();
  for (const name of ["Client said yes", "Withdraw"]) {
    const { height } = await page.getByRole("button", { name, exact: true }).boundingBox();
    expect(height, name).toBeGreaterThanOrEqual(40);
  }

  await page.goto(made.proposal.url);
  const { height } = await page.getByRole("link", { name: "Book a call" }).boundingBox();
  expect(height, "Book a call").toBeGreaterThanOrEqual(40);
});

test("turning the lead widget on leaves its switch where it was", async ({ page, request, isMobile }, testInfo) => {
  test.skip(isMobile, "the switch sits beside its description on a desktop only");
  await workspace(page, request, testInfo, "widget-switch-still");
  await page.goto("/beta/agency?look=new&tab=widget");
  const power = page.getByRole("switch", { name: "Widget" });
  const before = await power.boundingBox();
  await power.click();
  await expect(power).toHaveAttribute("aria-checked", "true");
  await expect(page.getByRole("link", { name: "Embed code and style" })).toBeVisible();
  expect((await power.boundingBox()).y).toBe(before.y);
});
