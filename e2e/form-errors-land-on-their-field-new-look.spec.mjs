import { expect, signIn, test, typeLikeAPerson, uniqueEmail } from "./fixtures.mjs";

const EMAIL_MESSAGE = "Enter a full email address, like name@example.com.";

/** @param {import("@playwright/test").Locator} field @param {string} message */
async function expectOnField(field, message) {
  await expect(field, "focus lands on the field that is wrong").toBeFocused();
  await expect(field).toHaveAttribute("aria-invalid", "true");
  await expect(field).toHaveAccessibleDescription(message);
  const form = field.locator("xpath=ancestor::form[1]");
  await expect(form.getByText(message, { exact: true }), "the message sits under its field, once").toHaveCount(1);
}

/** @param {import("@playwright/test").Page} page @param {import("@playwright/test").APIRequestContext} request */
async function agencyOwner(page, request, testInfo, tag) {
  const email = uniqueEmail(testInfo, tag);
  await signIn(page, request, email, { look: "new" });
  await request.post("/__e2e/plan", { data: { ownerEmail: email, offerKey: "agency_workspace", subscription: true } });
  return email;
}

test("a field whose only check is its email type names a malformed address inline instead of the browser's bubble", async ({
  page,
  request
}, testInfo) => {
  await agencyOwner(page, request, testInfo, "email-only-fields");
  const fields = [
    { path: "/beta/settings", open: async () => {}, label: "New email" },
    { path: "/beta/settings/security", open: async () => {}, label: "Their email" },
    {
      path: "/beta/agency",
      open: async () => {
        await page.getByLabel("More client options").click();
        await page.getByRole("button", { name: "Client emails and intake form" }).click();
      },
      label: "Replies go to"
    }
  ];
  for (const { path, open, label } of fields) {
    await test.step(label, async () => {
      await page.goto(path);
      await open();
      const field = page.getByLabel(label, { exact: true });
      await field.fill("abc");
      const form = field.locator("xpath=ancestor::form[1]");
      expect(
        await form.evaluate((element) => /** @type {HTMLFormElement} */ (element).noValidate),
        "the browser's own bubble never shows"
      ).toBe(true);
      await field.press("Enter");
      await expectOnField(field, EMAIL_MESSAGE);
      await field.fill("someone@example.com");
      await expect(field, "the error clears once the address will do").not.toHaveAttribute("aria-invalid", "true");
    });
  }
});

test.describe("answers the server refuses", () => {
  test.use({ allowFailedRequests: true });

  test("a domain the server refuses is named on the Add a site field, not in a note under the row", async ({
    page,
    request
  }, testInfo) => {
    const email = uniqueEmail(testInfo, "add-site-refused");
    await signIn(page, request, email, { look: "new" });
    await page.goto("/beta/sites");
    const domain = page.getByLabel("Domain");
    await domain.fill("not a site");
    await page.getByRole("button", { name: "Add site", exact: true }).click();
    await expectOnField(domain, "Enter the domain you want to verify, like example.com.");
    await domain.fill("fernway.example");
    await expect(domain, "typing a new domain clears the refusal").not.toHaveAttribute("aria-invalid", "true");
  });

  test("a webhook URL the server refuses is named on its field, not at the top of the page", async ({
    page,
    request
  }, testInfo) => {
    await agencyOwner(page, request, testInfo, "webhook-refused");
    await page.goto("/beta/developers/webhooks");
    const url = page.getByLabel("Chat webhook or endpoint URL");
    await url.fill("http://hooks.example.com/seo");
    await page.locator("form.developer-webhook-form").getByRole("button", { name: "Add", exact: true }).click();
    await expectOnField(url, "Webhook URLs must start with https://.");
    await expect(page.getByText("Webhook URLs must start with https://.")).toHaveCount(1);
  });

  test("an invite the server refuses is named on Team's Email field, and focus stays put while it sends", async ({
    page,
    request
  }, testInfo) => {
    await agencyOwner(page, request, testInfo, "team-invite-refused");
    await page.goto("/beta/settings/team");
    await page.getByRole("button", { name: "Invite", exact: true }).click();
    const email = page.getByLabel("Email", { exact: true });
    await email.fill("jane@acme");
    const send = page.getByRole("button", { name: /Send invite|Sending/ });
    await send.click();
    await expectOnField(email, "Enter a valid teammate email.");
    await email.fill("jane@acme.example");
    await expect(email).not.toHaveAttribute("aria-invalid", "true");
  });
});

test("the audit form names an address that can't be audited on its field and never starts a run", async ({
  page,
  request
}, testInfo) => {
  const email = uniqueEmail(testInfo, "audit-bad-address");
  await signIn(page, request, email, { look: "new" });
  await request.post("/__e2e/reports", {
    data: { ownerEmail: email, score: 60, daysAgo: 1, reportUrl: "https://orbitbikes.example/" }
  });
  const runs = [];
  page.on("request", (sent) => {
    if (sent.method() === "POST" && new URL(sent.url()).pathname === "/api/audit") runs.push(sent.url());
  });
  const sheet = page.getByRole("dialog", { name: "New audit" });
  const url = sheet.getByLabel("Page or site URL");
  for (const [typed, message] of [
    ["localhost:3000", "Private and local addresses can’t be checked. Enter a public website address."],
    ["hello world", "Enter a valid public website URL."]
  ]) {
    await page.goto("/beta");
    await page.getByRole("button", { name: "Run an audit" }).click();
    await url.fill(typed);
    await sheet.getByRole("button", { name: "Run an audit" }).click();
    await expect(sheet.getByRole("alert")).toHaveText(message);
    await expect(url).toHaveAttribute("aria-invalid", "true");
    await expect(url).toHaveAccessibleDescription(message);
    await expect(url).toBeFocused();
  }
  await expect(page.getByText(/didn’t finish/)).toHaveCount(0);
  expect(runs, "no audit starts for an address the server would refuse").toEqual([]);
  await url.fill("orbitbikes.example");
  await expect(sheet.getByRole("alert"), "a good address clears the message").toHaveCount(0);
});

test("revoking the API key you just created takes its secret off the screen", async ({ page, request }, testInfo) => {
  await signIn(page, request, uniqueEmail(testInfo, "revoke-new-key"), { look: "new" });
  await page.goto("/beta/developers");
  await page.getByRole("button", { name: "Create API key" }).click();
  await page.locator("form.developer-key-form").getByRole("button", { name: "Create API key" }).click();
  const secret = page.getByText(/Copy this API key now/);
  await expect(secret).toBeVisible();
  await page.getByRole("button", { name: "Revoke", exact: true }).click();
  await page.getByRole("button", { name: "Revoke key" }).click();
  await expect(page.getByText("No API keys yet. Create one to run audits from your own code.")).toBeVisible();
  await expect(secret, "a revoked key's secret is no longer offered to copy").toHaveCount(0);
  await expect(page.getByRole("button", { name: /^Copy/ })).toHaveCount(0);
});

test("Team's Role select draws the same caret as the other Settings selects", async ({ page, request }, testInfo) => {
  await agencyOwner(page, request, testInfo, "team-role-select");
  /** @param {import("@playwright/test").Locator} select */
  const look = (select) =>
    select.evaluate((element) => {
      const style = getComputedStyle(element);
      return {
        appearance: style.appearance,
        caret: style.backgroundImage,
        height: style.height,
        radius: style.borderRadius
      };
    });
  await page.goto("/beta/settings");
  const regional = await look(page.getByLabel("Date format in emails"));
  expect(regional.appearance, "Regional settings draws its own caret").toBe("none");
  await page.goto("/beta/settings/team");
  await page.getByRole("button", { name: "Invite", exact: true }).click();
  expect(await look(page.getByLabel("Role", { exact: true }))).toEqual(regional);
});

test("Enter on an empty field names it inline instead of doing nothing behind a disabled button", async ({
  page,
  request
}, testInfo) => {
  const email = uniqueEmail(testInfo, "empty-enter");
  await page.goto("/beta?look=new");
  await page.getByLabel("Email").fill(email);
  await typeLikeAPerson(page);
  await page.getByRole("button", { name: "Email me a sign-in link" }).click();
  const code = page.locator("#signin-code");
  await expect(page.getByRole("button", { name: "Sign in with code" }), "the button is there to press").toBeEnabled();
  await code.press("Enter");
  await expectOnField(code, "Code is required.");

  await signIn(page, request, email, { look: "new" });
  await page.goto("/beta/settings");
  const newEmail = page.getByLabel("New email", { exact: true });
  await expect(page.getByRole("button", { name: "Continue" })).toBeEnabled();
  await newEmail.press("Enter");
  await expectOnField(newEmail, "New email is required.");
});

test("saving language and region leaves Save focused and looking ready, not washed out", async ({
  page,
  request
}, testInfo) => {
  await signIn(page, request, uniqueEmail(testInfo, "regional-save-ready"), { look: "new" });
  await page.goto("/beta/settings");
  const form = page.locator("form.regional-form");
  const format = form.getByLabel("Date format in emails");
  await expect(format).toBeVisible();
  const options = await format.locator("option").evaluateAll((items) => items.map((item) => item.value));
  const current = await format.inputValue();
  await format.selectOption(options.find((value) => value !== current));
  const save = form.getByRole("button", { name: "Save language and region" });
  await save.click();
  await expect(page.getByRole("region", { name: "Notifications" })).toContainText("Saved.");
  await expect(save).toBeFocused();
  await expect(save).not.toHaveAttribute("aria-disabled", "true");
  await expect(save).toHaveCSS("opacity", "1");
});
