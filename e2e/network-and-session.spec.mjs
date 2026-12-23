import { expect, signInLinkFor, test, typeLikeAPerson, uniqueEmail } from "./fixtures.mjs";

async function signIn(page, request, testInfo, tag) {
  const email = uniqueEmail(testInfo, tag);
  await page.goto("/beta");
  await page.getByLabel("Email").fill(email);
  await typeLikeAPerson(page);
  await page.getByRole("button", { name: "Email me a sign-in link" }).click();
  await page.goto(await signInLinkFor(request, email));
  await expect(page.getByRole("heading", { level: 1, name: "Home" })).toBeVisible();
  return email;
}

async function openRegional(page) {
  await page.goto("/beta/settings?look=new");
  const format = page.getByLabel("Date format");
  await expect(format).toBeVisible();
  const options = await format.locator("option").evaluateAll((items) => items.map((item) => item.value));
  const current = await format.inputValue();
  await format.selectOption(options.find((value) => value !== current));
  return page.locator("form.regional-form");
}

test("a session that ended while the page was open goes back to sign-in on the next save", async ({
  page,
  request,
  context
}, testInfo) => {
  await signIn(page, request, testInfo, "net-expired");
  const form = await openRegional(page);
  await context.clearCookies();
  await form.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("button", { name: "Email me a sign-in link" })).toBeVisible();
  await expect(page).toHaveURL(/\/beta\/settings/);
});

test("pressing Save twice in a row sends one request", async ({ page, request }, testInfo) => {
  await signIn(page, request, testInfo, "net-double");
  const form = await openRegional(page);
  let posts = 0;
  page.on("request", (sent) => {
    if (sent.method() === "POST" && sent.url().endsWith("/api/account/regional")) posts += 1;
  });
  await form.evaluate((element) => {
    element.requestSubmit();
    element.requestSubmit();
  });
  await expect(page.getByText("Saved. Scheduled emails now follow this time zone.")).toBeVisible();
  expect(posts).toBe(1);
});

test("going offline says so, keeps the app on screen and loads the page once back online", async ({
  browser,
  request,
  isMobile
}, testInfo) => {
  test.skip(isMobile, "the side navigation is checked on desktop");
  const context = await browser.newContext();
  const page = await context.newPage();
  await signIn(page, request, testInfo, "net-offline");
  await page.goto("/beta?look=new");
  await expect(page.getByRole("heading", { level: 1, name: "Home" })).toBeVisible();
  await context.setOffline(true);
  const notice = page.getByRole("status").filter({ hasText: "You’re offline" });
  await expect(notice).toBeVisible();
  await page.getByRole("navigation").getByRole("link", { name: "Clients" }).click();
  await page.waitForTimeout(400);
  await expect(page.getByRole("heading", { name: "SEO Fix Kit didn’t load" })).toHaveCount(0);
  await expect(page.getByRole("navigation").getByRole("link", { name: "Home" })).toBeVisible();
  await context.setOffline(false);
  await expect(notice).toBeHidden();
  await expect(page.getByRole("heading", { level: 1, name: "Clients" })).toBeVisible();
  await context.close();
});

test("a remove that needs a second click puts focus on it, and Escape backs out", async ({
  page,
  request
}, testInfo) => {
  await signIn(page, request, testInfo, "net-confirm");
  await page.goto("/beta/developers?look=new");
  await page.getByRole("button", { name: "Create API key" }).click();
  await page.getByRole("button", { name: "Create API key" }).click();
  await expect(page.getByText("Copy this key now.")).toBeVisible();
  const keys = page.getByRole("table", { name: "API keys" });
  await keys.getByRole("button", { name: "Revoke" }).click();
  const confirm = keys.getByRole("button", { name: /Revoke/ }).first();
  await expect(confirm).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(keys.getByRole("button", { name: "Revoke", exact: true })).toBeFocused();
});
