import { expect, signIn, test, uniqueEmail } from "./fixtures.mjs";

function watch(page) {
  const failed = [];
  const errors = [];
  const asked = [];
  page.on("response", (response) => {
    if (response.status() >= 400) failed.push(`${response.status()} ${new URL(response.url()).pathname}`);
  });
  page.on("request", (sent) => {
    const { pathname } = new URL(sent.url());
    if (pathname.startsWith("/api/")) asked.push(pathname);
  });
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  page.on("pageerror", (error) => errors.push(error.message));
  return { failed, errors, asked };
}

test("a signed-out visitor opening /beta goes straight to sign-in with no 401s and no console errors", async ({
  page
}) => {
  const seen = watch(page);
  await page.goto("/beta");
  await expect(page.getByRole("button", { name: "Email me a sign-in link" })).toBeVisible();
  await page.waitForLoadState("networkidle");
  expect(seen.failed).toEqual([]);
  expect(seen.errors).toEqual([]);
  expect(seen.asked).not.toContain("/api/account/summary");
  expect(seen.asked).not.toContain("/api/beta/session");
});

test("a signed-out visitor following a plan from pricing sees sign-in with no 401s", async ({ page }) => {
  const seen = watch(page);
  await page.goto("/beta/billing?plan=agency_workspace&interval=year");
  await expect(page.getByRole("button", { name: "Email me a sign-in link" })).toBeVisible();
  await page.waitForLoadState("networkidle");
  expect(seen.failed).toEqual([]);
  expect(seen.errors).toEqual([]);
});

test("a saved dashboard from an ended session is forgotten when the visitor comes back signed out @old-look", async ({
  page,
  request
}, testInfo) => {
  const email = uniqueEmail(testInfo, "signed-out-cache");
  await signIn(page, request, email);
  await request.post("/__e2e/reports", { data: { ownerEmail: email, score: 72 } });
  await page.reload();
  await expect(page.getByRole("region", { name: "Your sites" })).toContainText("acme-widgets.example");
  await expect
    .poll(() => page.evaluate(() => localStorage.getItem("seofixkit_account_summary")?.includes("acme-widgets")))
    .toBe(true);

  await page.context().clearCookies();
  await page.reload({ waitUntil: "commit" });
  const seen = watch(page);
  await expect(page.getByRole("button", { name: "Email me a sign-in link" })).toBeVisible();
  await expect(page.getByText("acme-widgets.example")).toHaveCount(0);
  expect(await page.evaluate(() => localStorage.getItem("seofixkit_account_summary"))).toBeNull();
  await page.waitForLoadState("networkidle");
  expect(seen.failed).toEqual([]);
  expect(seen.errors).toEqual([]);
});

test("a signed-in start-up loads the account from the page itself, with one session check and no summary request @old-look", async ({
  page,
  request
}, testInfo) => {
  const email = uniqueEmail(testInfo, "signed-in-start");
  await signIn(page, request, email);
  await request.post("/__e2e/reports", { data: { ownerEmail: email, score: 72 } });
  const html = await (await page.request.get("/beta")).text();
  expect(html).not.toContain('data-session="none"');
  expect(html).toContain('data-summary="inline"');

  /** The page that signed in may still be asking for its own data, which is not this start-up's. */
  await page.goto("/robots.txt");
  const seen = watch(page);
  await page.goto("/beta");
  await expect(page.getByRole("region", { name: "Your sites" })).toContainText("acme-widgets.example");
  await page.waitForLoadState("networkidle");
  expect(seen.asked).not.toContain("/api/account/summary");
  expect(seen.asked.filter((path) => path === "/api/beta/session")).toHaveLength(1);
  expect(seen.failed).toEqual([]);
});
