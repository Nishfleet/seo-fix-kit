import { expect, signIn, test, uniqueEmail } from "./fixtures.mjs";

test.use({ allowFailedRequests: true });

/** @param {import("@playwright/test").Locator} field @param {string | RegExp} message */
async function expectOnField(field, message) {
  await expect(field, "focus lands on the field that is wrong").toBeFocused();
  await expect(field).toHaveAttribute("aria-invalid", "true");
  await expect(field).toHaveAccessibleDescription(message);
}

/** @param {import("@playwright/test").Locator} field @returns {Promise<string>} the colour of the field's message */
const messageColor = (field) =>
  field.evaluate((element) => getComputedStyle(document.getElementById(`${element.id}-error`)).color);

/** @param {import("@playwright/test").Page} page @returns {Promise<string>} the red a field error is drawn in */
const errorRed = (page) =>
  page.evaluate(() => {
    const probe = document.querySelector(".app-shell").appendChild(document.createElement("p"));
    probe.className = "inline-field-error";
    const color = getComputedStyle(probe).color;
    probe.remove();
    return color;
  });

test("AI visibility names an empty or refused site in red on its field", async ({ page, request }, testInfo) => {
  const email = uniqueEmail(testInfo, "aiv-field-errors");
  await signIn(page, request, email, { look: "new" });
  await request.post("/__e2e/ai-visibility/subscribe", { data: { ownerEmail: email } });
  await page.goto("/beta/ai-visibility");
  const site = page.getByLabel("Your site");
  const start = page.getByRole("button", { name: "Start tracking" });
  await start.click();
  await expectOnField(site, "Your site is required.");
  expect(await messageColor(site)).toBe(await errorRed(page));
  await site.fill("nope");
  await start.click();
  await expectOnField(site, "Enter your site's address, like example.com.");
  expect(await messageColor(site)).toBe(await errorRed(page));
  await expect(page.getByText("Enter your site's address, like example.com.")).toHaveCount(1);
});

test("a CMS connect form names an empty or refused detail on its field", async ({ page, request }, testInfo) => {
  const email = uniqueEmail(testInfo, "cms-field-errors");
  await signIn(page, request, email, { look: "new" });
  const site = "https://cms-field-errors.example";
  const { id } = await (
    await request.post("/__e2e/reports", { data: { ownerEmail: email, reportUrl: `${site}/` } })
  ).json();
  await request.post("/__e2e/paid-fix-pack", { data: { ownerEmail: email, reportId: id, siteUrl: `${site}/` } });
  await page.goto(`/beta/reports/${id}#repair`);
  const panel = page.getByRole("region", { name: "Apply fixes in your CMS" });
  await panel.getByText("Other CMS").click();
  const ghost = panel.locator("form").filter({ has: page.getByRole("heading", { name: "Ghost" }) });
  const address = ghost.getByLabel("Admin API URL");
  const key = ghost.getByLabel("Admin API key");
  const connect = ghost.getByRole("button", { name: "Connect Ghost" });
  await connect.click();
  await expectOnField(address, "Admin API URL is required.");
  await address.fill("acme.ghost.io");
  await key.fill("nope");
  await connect.click();
  await expectOnField(key, /Enter your Ghost admin address and an Admin API key/);
  expect(await messageColor(key)).toBe(await errorRed(page));
  await expect(panel.getByText(/Enter your Ghost admin address/)).toHaveCount(1);
});

test("the Bing key Bing would refuse is named on the key field", async ({ page, request }, testInfo) => {
  const email = uniqueEmail(testInfo, "bing-field-error");
  await signIn(page, request, email, { look: "new" });
  await request.post("/__e2e/plan", { data: { ownerEmail: email, offerKey: "agency_workspace", subscription: true } });
  await page.goto("/beta/sites");
  await page.getByText("Connected accounts", { exact: true }).click();
  const key = page.getByLabel("Bing Webmaster API key");
  await key.fill("nope");
  await page.getByRole("button", { name: "Save key" }).click();
  await expectOnField(key, "Paste the API key from Bing Webmaster Tools, Settings, API access.");
  await expect(page.getByText("Paste the API key from Bing Webmaster Tools, Settings, API access.")).toHaveCount(1);
});

test("Ask with an empty or two-letter question says what is missing", async ({ page, request }, testInfo) => {
  const email = uniqueEmail(testInfo, "ask-too-short");
  await signIn(page, request, email, { look: "new" });
  await request.post("/__e2e/plan", { data: { ownerEmail: email, offerKey: "agency_workspace" } });
  const { id } = await (await request.post("/__e2e/reports", { data: { ownerEmail: email } })).json();
  await page.goto(`/beta/reports/${id}#repair`);
  const panel = page.getByRole("region", { name: "Questions about your audit, answered from its findings" });
  const box = panel.getByLabel("Your question");
  const ask = panel.getByRole("button", { name: "Ask", exact: true });
  await ask.click();
  await expectOnField(box, "Ask a question first.");
  await box.fill("hi");
  await expect(box, "typing clears the message").not.toHaveAttribute("aria-invalid", "true");
  await ask.click();
  await expectOnField(box, "Ask a longer question, at least 3 letters.");
});

/** @param {import("@playwright/test").Page} page @param {import("@playwright/test").APIRequestContext} request
 * @param {import("@playwright/test").TestInfo} testInfo @param {string} label */
async function shareView(page, request, testInfo, label) {
  const email = uniqueEmail(testInfo, label);
  await signIn(page, request, email, { look: "new" });
  await request.post("/__e2e/plan", { data: { ownerEmail: email, offerKey: "agency_workspace", subscription: true } });
  const { id } = await (await request.post("/__e2e/reports", { data: { ownerEmail: email } })).json();
  return id;
}

test("a refused custom domain is named on its field in the drawer", async ({ page, request }, testInfo) => {
  const refusal = "That domain is already connected to another workspace.";
  await page.route("**/api/report-domains", (route) =>
    route.request().method() === "POST"
      ? route.fulfill({ status: 409, json: { error: refusal } })
      : route.fulfill({ json: { ok: true, enabled: true, domains: [] } })
  );
  const id = await shareView(page, request, testInfo, "domain-refused");
  await page.goto(`/beta/reports/${id}?panel=domain#share`);
  const drawer = page.getByRole("dialog", { name: "Custom domain" });
  const field = drawer.getByLabel("Report subdomain");
  await field.fill("reports.taken.example");
  await drawer.getByRole("button", { name: "Add domain" }).click();
  await expectOnField(field, refusal);
  await expect(page.getByText(refusal)).toHaveCount(1);
});

test("a client link password the server refuses is named on the password field", async ({
  page,
  request
}, testInfo) => {
  const id = await shareView(page, request, testInfo, "link-password-refused");
  await page.goto(`/beta/reports/${id}#share`);
  const send = page.getByRole("region", { name: "Send this report to a client" });
  await send.getByText("Options").click();
  const password = send.getByLabel("Password", { exact: true });
  await password.fill("short");
  await send.getByText("Options").click();
  await send.getByRole("button", { name: "Create link" }).click();
  await expect(password).toBeVisible();
  await expectOnField(password, "Client report passwords must be at least 10 characters.");
  await expect(page.getByText("Client report passwords must be at least 10 characters.")).toHaveCount(1);
});
