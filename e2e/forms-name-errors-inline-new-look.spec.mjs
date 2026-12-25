import { expect, signIn, test, uniqueEmail } from "./fixtures.mjs";

/** @param {import("@playwright/test").Locator} field */
const errorColour = (field) =>
  field.evaluate((element) => {
    const probe = document.createElement("span");
    probe.style.color = "var(--ring-invalid, var(--bad))";
    element.parentElement?.append(probe);
    const colour = getComputedStyle(probe).color;
    probe.remove();
    return colour;
  });

/** @param {import("@playwright/test").Page} page */
const focusedId = (page) => page.evaluate(() => document.activeElement?.id || document.activeElement?.tagName || "");

/**
 * Submits the form empty and checks the app names what is missing under the field it focuses, with no browser bubble.
 * @param {import("@playwright/test").Page} page
 * @param {import("@playwright/test").Locator} submit
 * @param {string} message
 */
async function expectInlineError(page, submit, message) {
  const form = submit.locator("xpath=ancestor::form[1]");
  expect(
    await form.evaluate((element) => /** @type {HTMLFormElement} */ (element).noValidate),
    "the browser's own bubble never shows"
  ).toBe(true);
  await submit.click();
  const field = page.locator(":focus");
  await expect(field, "focus lands on the field that is wrong").toHaveAttribute("aria-invalid", "true");
  await expect(field).toHaveAccessibleDescription(message);
  await expect(form.getByText(message, { exact: true })).toBeVisible();
  await expect(field).toHaveCSS("border-top-color", await errorColour(field));
}

/** @param {import("@playwright/test").Page} page @param {import("@playwright/test").APIRequestContext} request */
async function agencyOwner(page, request, testInfo, tag) {
  const email = uniqueEmail(testInfo, tag);
  await signIn(page, request, email, { look: "new" });
  await request.post("/__e2e/plan", { data: { ownerEmail: email, offerKey: "agency_workspace", subscription: true } });
  return email;
}

test("the Team settings Invite form opens with Email focused, names an empty email inline and closes on Esc back to Invite", async ({
  page,
  request
}, testInfo) => {
  await agencyOwner(page, request, testInfo, "team-invite-in-place");
  await page.goto("/beta/settings/team");
  const invite = page.getByRole("button", { name: "Invite", exact: true });
  await expect(invite).toHaveAttribute("aria-expanded", "false");
  await invite.click();
  const email = page.getByLabel("Email", { exact: true });
  await expect(email, "the form opens with its first field ready to type in").toBeFocused();
  await page.getByLabel("Name (optional)").focus();
  await expectInlineError(page, page.getByRole("button", { name: "Send invite" }), "Email is required.");
  await expect(email).toBeFocused();
  await email.pressSequentially("someone", { delay: 40 });
  await page.getByRole("button", { name: "Send invite" }).click();
  await expect(email).toHaveAccessibleDescription("Enter a full email address, like name@example.com.");
  await email.fill("someone@example.com");
  await expect(email, "the error clears once the email will do").not.toHaveAttribute("aria-invalid", "true");

  await page.keyboard.press("Escape");
  await expect(email).toHaveCount(0);
  await expect(invite, "Esc closes the form and hands focus back to the button that opened it").toBeFocused();
});

test("sending a Team settings invite or cancelling it hands focus back to Invite", async ({
  page,
  request
}, testInfo) => {
  await agencyOwner(page, request, testInfo, "team-invite-focus");
  await page.goto("/beta/settings/team");
  const invite = page.getByRole("button", { name: "Invite", exact: true });
  await invite.click();
  await page.getByRole("button", { name: "Cancel" }).click();
  await expect(invite).toBeFocused();

  await invite.click();
  const mate = uniqueEmail(testInfo, "team-invite-mate");
  await page.getByLabel("Email", { exact: true }).fill(mate);
  await page.getByRole("button", { name: "Send invite" }).click();
  await expect(page.getByRole("region", { name: "Notifications" }).getByText("Invite sent.")).toBeVisible();
  await expect(page.locator(".settings-list").getByText(mate, { exact: true })).toBeVisible();
  await expect(invite, "focus never drops to the page body").toBeFocused();
  expect(await focusedId(page)).not.toBe("BODY");
});

test("Add a site names an empty domain inline instead of the browser's bubble and closes on Esc back to Add a site", async ({
  page,
  request
}, testInfo) => {
  const email = uniqueEmail(testInfo, "add-site-inline");
  await signIn(page, request, email, { look: "new" });
  await request.post("/__e2e/site", { data: { ownerEmail: email, host: "orbitbikes.example" } });
  await page.goto("/beta/sites");
  const open = page.getByRole("button", { name: "Add a site", exact: true });
  await open.click();
  const domain = page.getByLabel("Domain");
  await expect(domain).toBeFocused();
  await expectInlineError(page, page.getByRole("button", { name: "Add site", exact: true }), "Domain is required.");
  await domain.fill("fernway.example");
  await expect(domain).not.toHaveAttribute("aria-invalid", "true");
  await page.keyboard.press("Escape");
  await expect(domain).toHaveCount(0);
  await expect(open).toBeFocused();
});

test("every main new-look form names an empty required field inline, through the field it focuses", async ({
  page,
  request
}, testInfo) => {
  const email = await agencyOwner(page, request, testInfo, "forms-inline");
  await request.post("/__e2e/site", { data: { ownerEmail: email, host: "orbitbikes.example" } });
  await request.post("/__e2e/ai-visibility/subscribe", { data: { ownerEmail: email } });
  const forms = [
    {
      name: "Settings › Team invite",
      path: "/beta/settings/team",
      open: () => page.getByRole("button", { name: "Invite", exact: true }).click(),
      submit: () => page.getByRole("button", { name: "Send invite" }),
      message: "Email is required."
    },
    {
      name: "Add a site",
      path: "/beta/sites",
      open: () => page.getByRole("button", { name: "Add a site", exact: true }).click(),
      submit: () => page.getByRole("button", { name: "Add site", exact: true }),
      message: "Domain is required."
    },
    {
      name: "a chat webhook",
      path: "/beta/developers/webhooks",
      open: async () => {},
      submit: () => page.locator("form.developer-webhook-form").getByRole("button", { name: "Add", exact: true }),
      message: "Webhook URL is required."
    },
    {
      name: "AI visibility tracking",
      path: "/beta/ai-visibility",
      open: async () => {},
      submit: () => page.getByRole("button", { name: "Start tracking" }),
      message: "Your site is required."
    }
  ];
  for (const form of forms) {
    await test.step(form.name, async () => {
      await page.goto(form.path);
      await form.open();
      await expectInlineError(page, form.submit(), form.message);
    });
  }
});

test("sign-in draws an invalid email in the error colour and keeps its message clear of the button", async ({
  page
}) => {
  await page.addInitScript(() => localStorage.setItem("seofixkit-look", "new"));
  await page.goto("/beta");
  const email = page.getByLabel("Email");
  await email.fill("someone@");
  await page.getByRole("button", { name: "Email me a sign-in link" }).click();
  await expect(email).toBeFocused();
  await expect(email).toHaveAttribute("aria-invalid", "true");
  const bad = await errorColour(email);
  expect(bad, "the error colour is its own colour, not the text's").not.toBe(
    await email.evaluate((element) => getComputedStyle(element).color)
  );
  await expect(email, "the border is red, not the accent green").toHaveCSS("border-top-color", bad);
  await expect
    .poll(() => email.evaluate((element) => getComputedStyle(element).boxShadow), {
      message: "the focus glow settles on the error colour, not the green accent"
    })
    .not.toContain("0, 122, 80");
  const gap = await page.locator("#beta-email-error").evaluate((note) => {
    const button = note.closest("form")?.querySelector(".signin-submit");
    return (button?.getBoundingClientRect().top ?? 0) - note.getBoundingClientRect().bottom;
  });
  expect(gap, "the message reads with its field, not as part of the button").toBeGreaterThanOrEqual(8);
});

test("the API key form keeps every line of the site-changes label beside its checkbox", async ({
  page,
  request
}, testInfo) => {
  await signIn(page, request, uniqueEmail(testInfo, "key-checkbox"), { look: "new" });
  await page.goto("/beta/developers");
  await page.getByRole("button", { name: "Create API key" }).click();
  const box = page.getByRole("checkbox", { name: /Can change connected sites/ });
  await expect(box).toBeVisible();
  const lines = await box.evaluate((input) => {
    const label = /** @type {HTMLElement} */ (input.closest("label"));
    const range = document.createRange();
    range.selectNodeContents(label);
    range.setStartAfter(input);
    const rects = [...range.getClientRects()].filter((rect) => rect.width > 4);
    return { boxRight: input.getBoundingClientRect().right, lefts: rects.map((rect) => Math.round(rect.left)) };
  });
  expect(lines.lefts.length, "the label runs to more than one line").toBeGreaterThan(1);
  for (const left of lines.lefts) expect(left, "each line starts right of the box").toBeGreaterThan(lines.boxRight);
});
