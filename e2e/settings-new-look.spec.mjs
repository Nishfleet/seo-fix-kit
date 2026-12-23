import { expect, signInLinkFor, test, typeLikeAPerson, uniqueEmail } from "./fixtures.mjs";

test("Settings in the new look: appearance sits in General, and deleting the account asks in a dialog", async ({
  page,
  request
}, testInfo) => {
  const email = uniqueEmail(testInfo, "settings-new");
  await page.addInitScript(() => localStorage.setItem("seofixkit-look", "new"));
  await page.goto("/beta");
  await page.getByLabel("Email").fill(email);
  await typeLikeAPerson(page);
  await page.getByRole("button", { name: "Email me a sign-in link" }).click();
  await page.goto(await signInLinkFor(request, email));
  await expect(page.getByRole("heading", { level: 1, name: "Home" })).toBeVisible();

  await page.goto("/beta/settings/appearance");
  await expect(page.getByRole("tab", { name: "General" })).toHaveAttribute("aria-selected", "true");
  await expect(page.getByRole("tab", { name: "Appearance and language" })).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Appearance" })).toBeVisible();

  await page.getByRole("tab", { name: "Security" }).click();
  await expect(page.getByText("This device", { exact: true })).toBeVisible();
  if (testInfo.project.name === "desktop") await expect(page.getByText("Active now")).toBeVisible();

  await page.getByRole("tab", { name: "Privacy and data" }).click();
  await expect(page.getByRole("switch", { name: "Share search terms anonymously" })).toBeVisible();
  await page.getByRole("button", { name: "Delete account" }).click();
  const dialog = page.getByRole("dialog", { name: "Delete your account?" });
  await expect(dialog).toBeVisible();
  const confirm = dialog.getByRole("button", { name: "Delete account" });
  await expect(confirm).toBeDisabled();
  await dialog.getByLabel("Type your email to confirm").fill("someone-else@example.com");
  await expect(confirm).toBeDisabled();
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(dialog).toBeHidden();

  await page.goto("/beta/developers/integrations");
  await expect(page.getByRole("heading", { name: "Integrations" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Set up" }).first()).toBeVisible();
});

test("in the new look the keyboard shows where focus is and arrow keys move between tabs", async ({
  page,
  request,
  isMobile
}, testInfo) => {
  test.skip(isMobile, "keyboard focus is a desktop path");
  const email = uniqueEmail(testInfo, "focus-new");
  await page.addInitScript(() => localStorage.setItem("seofixkit-look", "new"));
  await page.goto("/beta");
  await page.getByLabel("Email").fill(email);
  await typeLikeAPerson(page);
  await page.getByRole("button", { name: "Email me a sign-in link" }).click();
  await page.goto(await signInLinkFor(request, email));
  await expect(page.getByRole("heading", { level: 1, name: "Home" })).toBeVisible();

  await page.goto("/beta/settings");
  const general = page.getByRole("tab", { name: "General" });
  await expect(general).toHaveAttribute("aria-selected", "true");
  await page.getByRole("link", { name: "Settings" }).focus();
  await page.keyboard.press("Shift+Tab");
  await page.keyboard.press("Tab");
  const ring = (locator) =>
    locator.evaluate((element) => {
      const own = getComputedStyle(element);
      const after = getComputedStyle(element, "::after");
      return (own.outlineStyle !== "none" && parseFloat(own.outlineWidth) >= 2) || after.boxShadow !== "none";
    });
  await expect.poll(() => ring(page.getByRole("link", { name: "Settings" }))).toBe(true);

  await general.focus();
  await page.keyboard.press("ArrowRight");
  const billing = page.getByRole("tab", { name: "Billing" });
  await expect(billing).toBeFocused();
  await expect(billing).toHaveAttribute("aria-selected", "true");
  await expect.poll(() => ring(billing)).toBe(true);
  await page.keyboard.press("End");
  await expect(page.getByRole("tab", { name: "Privacy and data" })).toBeFocused();
  await page.keyboard.press("ArrowRight");
  await expect(general).toBeFocused();
});

test("in the new look closing a dialog or form puts keyboard focus back where it was", async ({
  page,
  request,
  isMobile
}, testInfo) => {
  test.skip(isMobile, "keyboard focus is a desktop path");
  const email = uniqueEmail(testInfo, "focus-back");
  await page.addInitScript(() => localStorage.setItem("seofixkit-look", "new"));
  await page.goto("/beta");
  await page.getByLabel("Email").fill(email);
  await typeLikeAPerson(page);
  await page.getByRole("button", { name: "Email me a sign-in link" }).click();
  await page.goto(await signInLinkFor(request, email));
  await expect(page.getByRole("heading", { level: 1, name: "Home" })).toBeVisible();

  const search = page.getByRole("button", { name: /Search sites, reports and pages/ });
  await search.focus();
  await page.keyboard.press("Enter");
  await expect(
    page
      .getByRole("combobox")
      .or(page.getByRole("textbox", { name: /Jump to/ }))
      .first()
  ).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(search).toBeFocused();

  const help = page.getByRole("button", { name: "Help" });
  await help.focus();
  await page.keyboard.press("Enter");
  await page.keyboard.press("Escape");
  await expect(help).toBeFocused();

  await page.goto("/beta/developers");
  const create = page.getByRole("button", { name: "Create API key" });
  await expect(create).toBeEnabled();
  await create.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByLabel("Access")).toBeFocused();
  await page.getByRole("button", { name: "Cancel" }).click();
  await expect(create).toBeFocused();
});

test("in the new look a reduced-motion setting stops page and skeleton animations", async ({
  page,
  request
}, testInfo) => {
  const email = uniqueEmail(testInfo, "reduced-motion");
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.addInitScript(() => localStorage.setItem("seofixkit-look", "new"));
  await page.goto("/beta");
  await page.getByLabel("Email").fill(email);
  await typeLikeAPerson(page);
  await page.getByRole("button", { name: "Email me a sign-in link" }).click();
  await page.goto(await signInLinkFor(request, email));
  await expect(page.getByRole("heading", { level: 1, name: "Home" })).toBeVisible();
  const motion = await page
    .locator(".app-page")
    .first()
    .evaluate((element) => {
      const style = getComputedStyle(element);
      return { animation: style.animationDuration, transition: style.transitionDuration };
    });
  expect(parseFloat(motion.animation)).toBeLessThan(0.001);
  expect(parseFloat(motion.transition)).toBeLessThan(0.001);
});

test("Sites in the new look: the add form is the empty state, an unknown host gets one way back, and a site's tabs read cleanly", async ({
  page,
  request
}, testInfo) => {
  const email = uniqueEmail(testInfo, "sites-new");
  await page.addInitScript(() => localStorage.setItem("seofixkit-look", "new"));
  await page.goto("/beta");
  await page.getByLabel("Email").fill(email);
  await typeLikeAPerson(page);
  await page.getByRole("button", { name: "Email me a sign-in link" }).click();
  await page.goto(await signInLinkFor(request, email));
  await expect(page.getByRole("heading", { level: 1, name: "Home" })).toBeVisible();

  await page.goto("/beta/sites");
  await expect(page.getByRole("heading", { name: "Add a site" })).toBeVisible();
  await expect(page.getByText("No sites yet")).toHaveCount(0);
  await expect(page.getByRole("radio", { name: "One site" })).toHaveCSS("height", "28px");

  await page.goto("/beta/sites/nobody-owns.example");
  await expect(page.getByText("Not one of your sites")).toBeVisible();
  await expect(page.getByRole("link", { name: "See your sites" })).toBeVisible();

  await request.post("/__e2e/site", { data: { ownerEmail: email, host: "orbitbikes.example" } });
  for (const daysAgo of [8, 1])
    await request.post("/__e2e/reports", {
      data: { ownerEmail: email, score: 60, daysAgo, reportUrl: "https://orbitbikes.example/" }
    });
  await page.goto("/beta/sites/orbitbikes.example");
  await page.getByRole("tab", { name: /^Reports/ }).click();
  const firstDate = page
    .getByRole("table", { name: "Reports for this site" })
    .getByRole("row")
    .nth(1)
    .getByRole("cell")
    .first();
  await expect(firstDate).toHaveText(/^\d{1,2} [A-Z][a-z]{2}( \d{4})?$/);

  await page.getByRole("tab", { name: "Connections" }).click();
  const row = page.getByRole("button", { name: /^CallRail/ });
  await row.click();
  await expect(row).toHaveAttribute("aria-current", "true");
});
