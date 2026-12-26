import {
  expect,
  finishSignIn,
  goToSection,
  signIn,
  signOutOfApp,
  test,
  typeLikeAPerson,
  uniqueEmail
} from "./fixtures.mjs";

const PORT = Number(process.env.E2E_PORT || 4321);
const HOST = `http://localhost:${PORT}`;
const SECTIONS = ["Home", "Reports", "Sites", "AI visibility", "Developers", "Settings"];

test("in the new look a new visitor signs up from the home page and lands on Home, ready to run an audit", async ({
  page,
  request
}, testInfo) => {
  const email = uniqueEmail(testInfo, "signup-look");
  await page.goto("/?look=new");
  await expect(page.locator(".nh")).toHaveCount(1);
  const form = page.getByRole("region", { name: "Audit the whole site, free." });
  await form.getByLabel("Email").fill(email);
  await typeLikeAPerson(page);
  await form.getByRole("button", { name: "Start free" }).click();
  await expect(page.getByText("Check your inbox")).toBeVisible();

  await finishSignIn(page, request, email);
  await expect(page.getByRole("heading", { level: 1, name: "Home" })).toBeVisible();
  await expect(page).toHaveURL(/\/beta$/);
  await expect(page.getByLabel("Page or site URL")).toBeVisible();
  await expect(page.getByRole("button", { name: "Run an audit" })).toBeVisible();
});

test("in the new look a returning user signs in, visits every section and signs out", async ({
  page,
  request,
  isMobile
}, testInfo) => {
  const email = uniqueEmail(testInfo, "returning-look");
  await page.goto("/beta?look=new");
  await page.getByLabel("Email").fill(email);
  await typeLikeAPerson(page);
  await page.getByRole("button", { name: "Email me a sign-in link" }).click();
  await expect(page.getByText(/check your (email|inbox)/i)).toBeVisible();

  await finishSignIn(page, request, email);
  await expect(page.getByRole("heading", { level: 1, name: "Home" })).toBeVisible();
  await expect(page.locator("html")).toHaveAttribute("data-look", "new");
  if (!isMobile) await expect(page.getByRole("complementary").getByRole("button", { name: email })).toBeVisible();

  for (const section of SECTIONS) {
    const current = await goToSection(page, section, isMobile);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    if (current) await expect(current).toHaveAttribute("aria-current", "page");
  }

  if (isMobile) await signOutOfApp(page, isMobile);
  else {
    await page.getByRole("complementary").getByRole("button", { name: email }).click();
    await page.getByRole("group", { name: "Account" }).getByRole("button", { name: "Sign out" }).click();
  }
  await expect(page.getByRole("button", { name: "Email me a sign-in link" })).toBeVisible();
  await page.goto("/beta/reports");
  await expect(page.getByRole("button", { name: "Email me a sign-in link" })).toBeVisible();
});

test("in the new look an owner deletes their account from a confirm dialog and their reports go with it", async ({
  page,
  request
}, testInfo) => {
  const email = uniqueEmail(testInfo, "delete-look");
  await signIn(page, request, email);
  await request.post("/__e2e/reports", { data: { ownerEmail: email } });

  await page.goto("/beta/settings/privacy?look=new");
  await page.getByRole("button", { name: "Delete account" }).click();
  const dialog = page.getByRole("dialog", { name: "Delete your account?" });
  const confirm = dialog.getByLabel("Type your email to confirm");
  const button = dialog.getByRole("button", { name: "Delete account" });
  await expect(button).toBeDisabled();
  await confirm.fill("someone-else@example.com");
  await expect(button).toBeDisabled();
  await confirm.fill(email);
  await button.click();

  await expect(page.getByText("Your account and its data were deleted.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Email me a sign-in link" })).toBeVisible();
  await expect
    .poll(async () => {
      const messages = await (await request.get(`/__e2e/emails?to=${encodeURIComponent(email)}`)).json();
      return messages.at(-1)?.subject || "";
    })
    .toMatch(/account was deleted/);

  await page.getByLabel("Email").fill(email);
  await typeLikeAPerson(page);
  await page.getByRole("button", { name: "Email me a sign-in link" }).click();
  await finishSignIn(page, request, email);
  await page.goto("/beta/reports");
  await expect(page.getByRole("heading", { level: 1, name: "Reports" })).toBeVisible();
  await expect(page.getByRole("link", { name: "acme-widgets.example" })).toHaveCount(0);
});

test("in the new look an owner buys a Fix Pack from a report, pays and downloads the fix files", async ({
  page,
  request
}, testInfo) => {
  const email = uniqueEmail(testInfo, "buyer-look");
  await signIn(page, request, email);
  const { id } = await (await request.post("/__e2e/reports", { data: { ownerEmail: email } })).json();

  await page.route("https://test.dodopayments.com/**", (route) =>
    route.fulfill({
      contentType: "text/html",
      body: "<!doctype html><title>Dodo checkout</title><h1>Dodo test checkout</h1>"
    })
  );
  await page.goto(`/beta/reports/${id}?look=new`);
  const fixPack = page.getByRole("region", { name: "Fix Pack" });
  await expect(fixPack.getByText("$99, one-time for this report.")).toBeVisible();
  expect((await page.request.get(`/api/reports/${id}/fix-kit.zip`)).status()).toBe(402);
  await fixPack.getByRole("button", { name: "Buy Fix Pack" }).click();
  await expect(page).toHaveURL(/^https:\/\/test\.dodopayments\.com\/session\/cs_e2e_\d+$/);
  await expect(page.getByRole("heading", { name: "Dodo test checkout" })).toBeVisible();

  const paid = await (await request.post("/__e2e/dodo/pay", { data: { ownerEmail: email } })).json();
  expect(paid).toMatchObject({ received: true, paid: true });

  await page.goto(`/beta/reports/${id}?checkout=return&fixRequestId=${paid.fixRequestId}`);
  await expect(page.getByText("Payment confirmed").first()).toBeVisible();
  await expect(page.getByRole("button", { name: "Buy Fix Pack" })).toHaveCount(0);
  await page.goto(`/beta/reports/${id}`);
  await expect(page.getByRole("button", { name: "Buy Fix Pack" })).toHaveCount(0);
  expect((await page.request.get(`/api/reports/${id}/fix-kit.zip`)).status()).toBe(200);

  await page.goto("/beta/billing");
  await expect(page.getByRole("main")).toContainText("acme-widgets.example");
});

test("in the new look an owner turns on a live score badge from Share and opens its public score page", async ({
  page,
  request
}, testInfo) => {
  const email = uniqueEmail(testInfo, "badge-look");
  await signIn(page, request, email);
  const { id } = await (await request.post("/__e2e/reports", { data: { ownerEmail: email } })).json();
  await request.post("/__e2e/site", { data: { ownerEmail: email } });

  await page.goto(`/beta/reports/${id}?look=new#share`);
  const row = page.getByRole("button", { name: /^Score badge/ });
  await expect(row).toContainText("Off");
  await row.click();
  const panel = page.getByRole("dialog", { name: "Score badge" });
  await panel.getByRole("button", { name: "Get my score badge" }).click();
  const badge = panel.getByRole("img", { name: "Your SEO Fix Kit score badge" });
  await expect(badge).toBeVisible();
  await expect.poll(() => badge.evaluate((img) => img.naturalWidth)).toBeGreaterThan(0);
  await expect(panel.getByRole("button", { name: "Copy badge HTML" })).toBeVisible();
  const scorePage = await badge.locator("xpath=..").getAttribute("href");
  await panel.getByRole("button", { name: "Close" }).click();
  await expect(panel).toBeHidden();
  await expect(row).toContainText("On");

  await page.goto(scorePage);
  await expect(page.getByRole("heading", { level: 1, name: "acme-widgets.example" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Check your site free" })).toBeVisible();
});

test("in the new look an owner adds a passkey, signs in with it, then signs out everywhere", async ({
  page,
  request,
  isMobile
}, testInfo) => {
  test.skip(isMobile, "one virtual authenticator run covers both layouts");
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("WebAuthn.enable");
  await cdp.send("WebAuthn.addVirtualAuthenticator", {
    options: {
      protocol: "ctap2",
      transport: "internal",
      hasResidentKey: true,
      hasUserVerification: true,
      isUserVerified: true,
      automaticPresenceSimulation: true
    }
  });

  const email = uniqueEmail(testInfo, "passkey-look");
  await page.goto(`${HOST}/beta?look=new`);
  await page.getByLabel("Email").fill(email);
  await typeLikeAPerson(page);
  await page.getByRole("button", { name: "Email me a sign-in link" }).click();
  await expect(page.getByText(/check your (email|inbox)/i)).toBeVisible();
  await finishSignIn(page, request, email, { origin: HOST });

  await page.goto(`${HOST}/beta/settings/security`);
  const security = page.getByRole("region", { name: "Sign-in and security" });
  await security.getByRole("button", { name: "Add a passkey" }).click();
  await expect(security.getByText(/Passkey added/)).toBeVisible();
  await expect(security.getByRole("table", { name: "Passkeys" }).getByRole("row")).toHaveCount(2);

  await page.getByRole("complementary").getByRole("button", { name: email }).click();
  await page.getByRole("group", { name: "Account" }).getByRole("button", { name: "Sign out" }).click();
  await expect(page.getByRole("button", { name: "Email me a sign-in link" })).toBeVisible();
  await page.getByRole("button", { name: "Sign in with a passkey" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Home" })).toBeVisible();
  await expect(page.locator("html")).toHaveAttribute("data-look", "new");

  await page.goto(`${HOST}/beta/settings/security`);
  const sessions = security.getByRole("table", { name: "Active sessions" });
  await expect(sessions.getByRole("row", { name: /this device/i })).toContainText("Passkey");
  await security.getByRole("button", { name: "Sign out everywhere" }).click();
  await security.getByRole("button", { name: "Yes, sign out everywhere" }).click();
  await expect(page.getByText("You’re signed out. Sign in again with a passkey or an email link.")).toBeVisible();
  expect((await page.request.get(`${HOST}/api/beta/session`)).status()).toBe(401);
});

test("in the new look and teaser mode a buyer sees a locked report, pays once, and gets every fix", async ({
  page,
  request
}, testInfo) => {
  const email = uniqueEmail(testInfo, "teaser-look");
  await page.setExtraHTTPHeaders({ "x-e2e-teaser": "true" });
  await signIn(page, request, email);
  const { id } = await (await request.post("/__e2e/reports", { data: { ownerEmail: email } })).json();

  await page.goto(`/beta/reports/${id}?look=new`);
  const lockedTable = page.getByRole("table", { name: "Problems found, locked until you unlock the fixes" });
  await expect(lockedTable).toBeVisible();
  await expect(lockedTable.getByText("Missing meta description")).toBeVisible();
  await expect(page.getByRole("link", { name: "Download fix files" })).toHaveCount(0);
  const unlock = page.getByRole("complementary", { name: "Unlock the fixes" });
  await page.route("https://test.dodopayments.com/**", (route) =>
    route.fulfill({ contentType: "text/html", body: "<!doctype html><title>Dodo checkout</title><h1>Dodo</h1>" })
  );
  await unlock.getByRole("button", { name: /^Unlock (all \d+ fixes|the fix)$/ }).click();
  await expect(page).toHaveURL(/^https:\/\/test\.dodopayments\.com\/session\/cs_e2e_\d+$/);
  const paid = await (await request.post("/__e2e/dodo/pay", { data: { ownerEmail: email } })).json();
  expect(paid).toMatchObject({ received: true, paid: true });

  await page.goto(`/beta/reports/${id}?checkout=return&fixRequestId=${paid.fixRequestId}`);
  await expect(page.getByText("Payment confirmed").first()).toBeVisible();
  await expect(page.getByText("Missing meta description").first()).toBeVisible();
  await expect(page.locator(".report-header").getByRole("link", { name: "Download fix files" })).toBeVisible();
  await expect(page.getByRole("button", { name: /^Unlock (all \d+ fixes|the fix)$/ })).toHaveCount(0);
});

test("in the new look a Pro customer sees their plan payments in Billing and downloads a receipt", async ({
  page,
  request
}, testInfo) => {
  const email = uniqueEmail(testInfo, "pro-payer-look");
  await signIn(page, request, email);
  await request.post("/__e2e/plan", { data: { ownerEmail: email, subscription: true } });

  await page.goto("/beta/billing?look=new");
  const history = page.locator("section", { has: page.getByRole("heading", { name: "Payment history" }) });
  const rows = history.getByRole("row").filter({ hasText: "Pro, monthly" });
  await expect(rows).toHaveCount(2);
  await expect(rows.first()).toContainText("$99");
  await expect(rows.first()).toContainText("Plan");
  const download = page.waitForEvent("download");
  await rows.first().getByRole("link", { name: "Receipt" }).click();
  expect((await download).suggestedFilename()).toMatch(/^receipt-pay_e2e_1_sub_e2e.*\.pdf$/);
  await expect(history.getByText(/didn.t load from Dodo/)).toHaveCount(0);
});

test("in the new look problem filters live in the URL and save as a named view that can be deleted and undone", async ({
  page,
  request
}, testInfo) => {
  const email = uniqueEmail(testInfo, "views-look");
  await signIn(page, request, email, { look: "new" });
  const { id } = await (await request.post("/__e2e/reports", { data: { ownerEmail: email } })).json();

  await page.goto(`/beta/reports/${id}`);
  await expect(page.locator("html")).toHaveAttribute("data-look", "new");
  const search = page.getByRole("searchbox", { name: "Search problems" });
  await search.fill("title");
  await page.locator(".rnl-pill-summary", { hasText: "Severity" }).click();
  await page
    .getByRole("group", { name: "Severity" })
    .getByRole("button", { name: /^Critical/ })
    .click();
  await expect(page).toHaveURL(/[?&]q=title/);
  await expect(page).toHaveURL(/[?&]severity=critical/);

  await page.reload();
  await expect(search).toHaveValue("title");
  await expect(page.locator(".rnl-pill-summary", { hasText: "Severity" })).toContainText("Critical");

  const openSort = () => page.locator(".rnl-pill-summary", { hasText: "Sort" }).click();
  await openSort();
  await page.getByRole("button", { name: "Save view" }).click();
  await page.getByPlaceholder("Name this view").fill("Critical titles");
  await page.getByLabel("Share with the team").check();
  await page.getByRole("button", { name: "Save", exact: true }).click();
  const notices = page.getByRole("region", { name: "Notifications" });
  await expect(notices.getByText("Saved view “Critical titles”")).toBeVisible();
  await expect(page.getByRole("button", { name: "Delete view" })).toBeVisible();

  await page.goto(`/beta/reports/${id}`);
  await expect(page).not.toHaveURL(/severity=/);
  await openSort();
  await page.getByLabel("Saved views").selectOption({ label: "Critical titles" });
  await expect(page).toHaveURL(/[?&]severity=critical/);
  await expect(search).toHaveValue("title");

  const sortMenu = page.locator(".rnl-pill-menu", { hasText: "Sort" });
  if (!(await sortMenu.evaluate((element) => element.hasAttribute("open")))) await openSort();
  await page.getByRole("button", { name: "Delete view" }).click();
  await expect(notices.getByText("Deleted view “Critical titles”")).toBeVisible();
  await expect(page.getByRole("button", { name: "Delete view" })).toHaveCount(0);
  expect(await page.evaluate(() => document.activeElement === document.body), "focus stays in the menu").toBe(false);
  await notices.getByRole("button", { name: "Undo" }).click();
  await expect(notices.getByText("Deleted view “Critical titles”")).toHaveCount(0);
  if (!(await sortMenu.evaluate((element) => element.hasAttribute("open")))) await openSort();
  await expect(page.getByRole("button", { name: "Delete view" })).toBeVisible();
});
