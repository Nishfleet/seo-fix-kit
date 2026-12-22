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

test("Home never stays blank: a missing app file shows an error with a way to retry", async ({ browser }) => {
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.route(/\/assets\/BetaApp-[\w-]+\.js$/, (route) => route.abort());
  await page.goto("/beta");
  const problem = page.getByRole("alert");
  await expect(problem).toContainText("SEO Fix Kit didn’t load", { timeout: 15_000 });
  await page.unroute(/\/assets\/BetaApp-[\w-]+\.js$/);
  await problem.getByRole("button", { name: "Try again" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await context.close();
});

test("a slow start shows a way to retry instead of a blank page", async ({ page }) => {
  await page.route(/\/assets\/BetaApp-[\w-]+\.js$/, () => {});
  await page.goto("/beta");
  await expect(page.getByRole("alert")).toContainText("This is taking longer than usual", { timeout: 15_000 });
  await expect(page.getByRole("button", { name: "Try again" })).toBeVisible();
});

test("Home counts a site's problems the way the report's To fix list does", async ({ page, request }, testInfo) => {
  const email = uniqueEmail(testInfo, "home-counts");
  await signIn(page, request, email);
  const { id } = await (await request.post("/__e2e/reports", { data: { ownerEmail: email, score: 72 } })).json();
  await page.reload();
  const row = page.getByRole("region", { name: "Your sites" }).getByText(/problems? to fix/);
  const homeCount = Number((await row.first().innerText()).match(/([\d,]+) problems? to fix/)[1].replace(/,/g, ""));
  await page.goto(`/beta/reports/${id}`);
  const tab = page.getByRole("tab", { name: /To fix/ });
  await expect(tab).toBeVisible();
  expect(Number((await tab.innerText()).match(/\d+/)?.[0])).toBe(homeCount);
});

test("a signed-in page carries the account summary itself, so Home needs no second request", async ({
  page,
  request
}, testInfo) => {
  const email = uniqueEmail(testInfo, "home-inline");
  await signIn(page, request, email);
  await request.post("/__e2e/reports", { data: { ownerEmail: email, score: 72 } });
  const html = await (await page.request.get("/beta")).text();
  expect(html).toContain('data-summary="inline"');
  expect(html).toMatch(/<script type="application\/json" id="sfk-account-summary">\{"status":200,"body":\{"ok":true/);
  const asked = [];
  page.on("request", (sent) => {
    if (new URL(sent.url()).pathname === "/api/account/summary") asked.push(sent.url());
  });
  await page.reload();
  await expect(page.getByRole("region", { name: "Your sites" })).toContainText("acme-widgets.example");
  expect(asked).toEqual([]);
});

test("a slow account summary doesn't hold back the saved copy of Home", async ({ page, request }, testInfo) => {
  test.setTimeout(90_000);
  const email = uniqueEmail(testInfo, "home-slow-inline");
  await signIn(page, request, email);
  await request.post("/__e2e/reports", { data: { ownerEmail: email, score: 72 } });
  await page.reload();
  const sites = page.getByRole("region", { name: "Your sites" });
  await expect(sites).toContainText("acme-widgets.example");
  await expect
    .poll(() => page.evaluate((key) => localStorage.getItem(key)?.includes("acme-widgets"), CACHE_KEY))
    .toBe(true);

  const asked = [];
  page.on("request", (sent) => {
    if (new URL(sent.url()).pathname === "/api/account/summary") asked.push(sent.url());
  });
  await page.setExtraHTTPHeaders({ "x-e2e-slow-db": "true" });
  await page.reload({ waitUntil: "commit" });
  await expect(sites).toContainText("acme-widgets.example", { timeout: 5000 });
  await expect(page.locator("#sfk-account-summary")).toHaveCount(0);
  await page.waitForLoadState("load", { timeout: 30_000 });
  await expect(page.locator("#sfk-account-summary")).toHaveCount(1);
  expect(asked).toEqual([]);
});
