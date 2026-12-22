import { expect, signInLinkFor, signOutOfApp, test, typeLikeAPerson, uniqueEmail } from "./fixtures.mjs";

const CACHE_KEY = "seofixkit_account_summary";

async function signIn(page, request, email) {
  await page.goto("/beta");
  await page.getByLabel("Email").fill(email);
  await typeLikeAPerson(page);
  await page.getByRole("button", { name: "Email me a sign-in link" }).click();
  await page.goto(await signInLinkFor(request, email));
  await expect(page.getByRole("heading", { level: 1, name: "Home" })).toBeVisible();
}

test("the page starts the account summary itself, before the app code asks for it", async ({ page }) => {
  const html = await (await page.request.get("/beta")).text();
  const head = html.slice(0, html.indexOf("</head>"));
  expect(head).toContain('fetch("/api/account/summary"');
  expect(head.indexOf("__sfkAccountSummary")).toBeLessThan(head.indexOf('rel="stylesheet"'));
  expect(head).toMatch(/"\/assets\/BetaApp-[\w-]+\.js"/);
});

test("Home shows the last visit's data at once, refreshes it, and forgets it on sign-out", async ({
  page,
  request,
  isMobile
}, testInfo) => {
  const email = uniqueEmail(testInfo, "home-speed");
  await signIn(page, request, email);
  await request.post("/__e2e/reports", { data: { ownerEmail: email, score: 72 } });
  await page.reload();
  const sites = page.getByRole("region", { name: "Your sites" });
  await expect(sites).toContainText("acme-widgets.example");
  await expect
    .poll(() => page.evaluate((key) => localStorage.getItem(key)?.includes("acme-widgets"), CACHE_KEY))
    .toBe(true);

  let release;
  const held = new Promise((resolve) => (release = resolve));
  await page.route("**/api/account/summary", async (route) => {
    await held;
    await route.continue().catch(() => {});
  });
  await page.reload();
  await expect(sites).toContainText("acme-widgets.example");
  await expect(page.getByRole("heading", { name: "Run your first audit" })).toHaveCount(0);
  release();

  await signOutOfApp(page, isMobile);
  expect(await page.evaluate((key) => localStorage.getItem(key), CACHE_KEY)).toBeNull();
});
