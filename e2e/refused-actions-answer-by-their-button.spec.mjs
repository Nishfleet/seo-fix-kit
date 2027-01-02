import { expect, signIn, test, uniqueEmail } from "./fixtures.mjs";

test.use({ allowFailedRequests: true });

/** @param {import("@playwright/test").Page} page @param {string | RegExp} url @param {string} method */
const refuse = (page, url, method) =>
  page.route(url, (route) =>
    route.request().method() === method
      ? route.fulfill({ status: 409, json: { ok: false, error: "That was refused." } })
      : route.fallback()
  );

/** @description The refusal is shown under the control that was pressed, close enough to be seen with it.
 * @param {import("@playwright/test").Page} page @param {import("@playwright/test").Locator} control */
async function expectAnswerUnder(page, control) {
  const answer = page.getByRole("alert").filter({ hasText: "That was refused." });
  await expect(answer).toHaveCount(1);
  await expect
    .poll(async () => {
      const [from, to] = [await control.boundingBox(), await answer.boundingBox()];
      const gap = (to?.y ?? 0) - ((from?.y ?? 0) + (from?.height ?? 0));
      return gap >= 0 && gap <= 40;
    })
    .toBe(true);
}

/** @param {import("@playwright/test").Page} page @param {import("@playwright/test").APIRequestContext} request
 * @param {import("@playwright/test").TestInfo} testInfo */
async function ownerWithSite(page, request, testInfo) {
  const email = uniqueEmail(testInfo, "refused");
  await signIn(page, request, email, { look: "new" });
  await request.post("/__e2e/plan", { data: { ownerEmail: email, offerKey: "agency_workspace" } });
  await request.post("/__e2e/site", { data: { ownerEmail: email } });
  return email;
}

/** @param {import("@playwright/test").Page} page */
async function sessionEmail(page) {
  return (await (await page.request.get("/api/beta/session")).json()).ownerEmail;
}

test("a refused pause or removal of a site is answered under the button that was pressed", async ({
  page,
  request
}, testInfo) => {
  await ownerWithSite(page, request, testInfo);
  await page.goto("/beta/sites/acme-widgets.example?look=new#settings");
  const pause = page.getByRole("button", { name: "Pause weekly checks" });
  await expect(pause).toBeVisible();

  await refuse(page, /\/api\/audit\/schedules\//, "DELETE");
  await pause.click();
  await expectAnswerUnder(page, pause);

  await page.reload();
  await refuse(page, /\/api\/sites\//, "DELETE");
  const remove = page.locator(".site-remove");
  await remove.getByRole("button", { name: "Remove", exact: true }).click();
  await remove.getByRole("button", { name: /stop its tracking/ }).click();
  await expectAnswerUnder(page, remove.getByRole("button", { name: "Remove", exact: true }));
  await expect(page).toHaveURL(/\/beta\/sites\/acme-widgets\.example/);
});

test("a refused switch off of the audit widget is answered under its button", async ({ page, request }, testInfo) => {
  await ownerWithSite(page, request, testInfo);
  await page.goto("/beta/developers/widget?look=new");
  await page.getByRole("button", { name: "Get the widget" }).click();
  const off = page.getByRole("button", { name: "Turn off widget" });
  await expect(off).toBeVisible();
  await refuse(page, /\/api\/widget$/, "DELETE");
  await off.click();
  await expectAnswerUnder(page, off);
});

test("a refused sign out of a device is answered under the list of devices", async ({ page, request }, testInfo) => {
  await ownerWithSite(page, request, testInfo);
  await refuse(page, /\/api\/account\/sessions\/revoke$/, "POST");
  await page.goto("/beta/settings/security?look=new");
  const devices = page.getByRole("table", { name: "Active sessions" });
  await devices.getByRole("button", { name: "Sign out here" }).click();
  await devices.getByRole("button", { name: "Confirm sign out" }).click();
  await expectAnswerUnder(page, devices);
});

test("a refused endpoint or API key is answered under the button that was pressed, not at the top of the tab", async ({
  page,
  request
}, testInfo) => {
  await ownerWithSite(page, request, testInfo);
  await page.goto("/beta/developers/webhooks?look=new");
  const add = page.getByRole("button", { name: "Add", exact: true });
  await refuse(page, /\/api\/developer\/webhooks$/, "POST");
  await page.getByLabel("Chat webhook or endpoint URL").fill("https://hooks.example.com/services/one");
  await add.click();
  await expectAnswerUnder(page, add);

  await page.goto("/beta/developers/keys?look=new");
  const create = page.getByRole("button", { name: "Create API key" });
  await refuse(page, /\/api\/developer\/tokens$/, "POST");
  await create.click();
  await create.last().click();
  await expectAnswerUnder(page, create);
});

test("a refused removal of an endpoint or key is answered under its own row", async ({ page, request }, testInfo) => {
  await ownerWithSite(page, request, testInfo);
  await page.route(/\/api\/developer$/, async (route) => {
    const summary = await (await route.fetch()).json();
    const endpoint = { id: "hook-1", url: "https://example.com/hooks/two", kind: "webhook", sites: [], events: [] };
    await route.fulfill({ json: { ...summary, webhooks: [endpoint] } });
  });
  await page.goto("/beta/developers/webhooks?look=new");
  const row = page.getByRole("table", { name: "Webhook endpoints" }).getByRole("row");
  await refuse(page, /\/api\/developer\/webhooks\//, "DELETE");
  await row.getByRole("button", { name: "Remove", exact: true }).click();
  await row.getByRole("button", { name: "Remove endpoint" }).click();
  await expect(row.getByRole("alert")).toHaveText("That was refused.");
});

test("a refused change to a client is answered by the control in the client's panel", async ({
  page,
  request
}, testInfo) => {
  await ownerWithSite(page, request, testInfo);
  await request.post("/__e2e/reports", {
    data: { ownerEmail: await sessionEmail(page), reportUrl: "https://client.example/" }
  });
  await page.goto("/beta/agency?look=new&client=client.example");
  const panel = page.getByRole("dialog");
  await panel.getByText("More", { exact: true }).click();
  const archive = panel.getByRole("button", { name: "Archive client" });
  await refuse(page, /\/api\/agency\/clients\/client\.example$/, "PATCH");
  await archive.click();
  await expectAnswerUnder(page, archive);

  await panel.getByText("Portal logins", { exact: true }).click();
  const login = panel.getByRole("button", { name: "Add login" });
  await refuse(page, /\/portal-users$/, "POST");
  await panel.getByLabel("Give a client portal login").fill("name@client.example");
  await login.click();
  await expect(panel.getByRole("alert").filter({ hasText: "That was refused." })).toHaveCount(2);
});

test("a refused email switch is answered under the row that was switched", async ({ page, request }, testInfo) => {
  await ownerWithSite(page, request, testInfo);
  await refuse(page, /\/api\/account\/email-preferences/, "POST");
  await refuse(page, /\/api\/account\/email-preferences/, "PUT");
  await refuse(page, /\/api\/account\/email-preferences/, "PATCH");
  await page.goto("/beta/settings/notifications?look=new");
  const tips = page.getByRole("switch", { name: "Tips and offers" });
  await tips.click();
  await expectAnswerUnder(page, page.locator(".email-updates-row").filter({ has: tips }));
});

test("a refused allowed-networks save is answered under its button", async ({ page, request }, testInfo) => {
  await ownerWithSite(page, request, testInfo);
  await page.goto("/beta/settings/security?look=new");
  await page.getByRole("button", { name: "Set up" }).click();
  await page.getByLabel("Allowed IP addresses or ranges (one per line)").fill("127.0.0.0/8");
  const save = page.getByRole("button", { name: "Save allowed networks" });
  await refuse(page, /\/api\/account\/ip-allowlist/, "PUT");
  await refuse(page, /\/api\/account\/ip-allowlist/, "POST");
  await save.click();
  await expectAnswerUnder(page, save);
});
