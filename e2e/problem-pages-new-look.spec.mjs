import { expect, finishSignIn, signIn as signInAt, test, typeLikeAPerson, uniqueEmail } from "./fixtures.mjs";
import { holdRequests, settle, shiftSinceStart, startCounting, watchLayoutShifts } from "./layout-shift.mjs";

const SHOTS = process.env.PROBLEM_SHOTS || "";

test.use({ allowFailedRequests: true });

async function signIn(page, request, testInfo) {
  const email = uniqueEmail(testInfo, "problem-look");
  await page.goto("/beta?look=new");
  await page.getByLabel("Email").fill(email);
  await typeLikeAPerson(page);
  await page.getByRole("button", { name: "Email me a sign-in link" }).click();
  await finishSignIn(page, request, email);
}

async function shot(page, name, testInfo) {
  if (!SHOTS) return;
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.waitForTimeout(600);
  await page.screenshot({ path: `${SHOTS}/${name}-${testInfo.project.name}.png` });
}

test("in the new look an unknown app address, a missing report and a refused one each say what happened", async ({
  page,
  request
}, testInfo) => {
  await signIn(page, request, testInfo);

  await page.goto("/beta/clients-old");
  await expect(page.getByRole("heading", { level: 1, name: "This page doesn’t exist" })).toBeVisible();
  await shot(page, "app-not-found", testInfo);
  await page.getByRole("link", { name: "Go to Home" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Home" })).toBeVisible();

  await page.goto("/beta/reports/does-not-exist");
  await expect(page.getByRole("heading", { level: 1, name: "Report not found" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Back to reports" })).toBeVisible();
  await shot(page, "app-report-missing", testInfo);

  await page.route("**/api/reports/someone-elses", (route) =>
    route.fulfill({ status: 403, json: { error: "You can only open reports for sites you have access to." } })
  );
  await page.goto("/beta/reports/someone-elses");
  await expect(page.getByRole("heading", { level: 1, name: "You don’t have access to this" })).toBeVisible();
  await expect(page.getByText("You can only open reports for sites you have access to.")).toHaveCount(0);
  await shot(page, "app-no-access", testInfo);

  let calls = 0;
  await page.route("**/api/reports/flaky", (route) => {
    calls += 1;
    return route.fulfill({ status: 500, json: { error: "The server hit an error. Try again in a minute." } });
  });
  await page.goto("/beta/reports/flaky");
  await expect(page.getByRole("heading", { level: 1, name: "Something went wrong" })).toBeVisible();
  await shot(page, "app-error", testInfo);
  const before = calls;
  await page.getByRole("button", { name: "Try again" }).click();
  await expect.poll(() => calls).toBeGreaterThan(before);
});

test("in the old look an unknown app address still opens Home @old-look", async ({ page, request }, testInfo) => {
  await signIn(page, request, testInfo);
  await page.goto("/beta?look=old");
  await expect(page.getByRole("heading", { level: 1, name: "Home" })).toBeVisible();
  await page.goto("/beta/clients-old");
  await expect(page.getByRole("heading", { level: 1, name: "Home" })).toBeVisible();
});

test.describe("leaving a page before the app starts", () => {
  test.use({ serviceWorkers: "block" });

  test("in the old look ?look=old holds even when the page is left before the app starts @old-look", async ({
    page,
    request
  }, testInfo) => {
    await signIn(page, request, testInfo);
    await page.route("**/*.js", (route) => route.abort());
    await page.goto("/beta?look=old");
    await page.unroute("**/*.js");
    await page.goto("/beta/clients-old");
    await expect(page.getByRole("heading", { level: 1, name: "Home" })).toBeVisible();
  });
});

test("a missing report draws in place, moving nothing that was already on screen", async ({
  page,
  request
}, testInfo) => {
  await signInAt(page, request, uniqueEmail(testInfo, "missing-still"), { look: "new" });
  await watchLayoutShifts(page);
  const release = await holdRequests(page, "**/api/reports/no-such-report");
  await page.goto("/beta/reports/no-such-report");
  await expect(page.getByRole("status", { name: "Loading report" })).toBeVisible();
  await settle(page);
  await startCounting(page);
  release();
  await expect(page.getByRole("heading", { level: 1, name: "Report not found" })).toBeVisible();
  await settle(page);
  expect(await shiftSinceStart(page)).toBe(0);
});

test("a report missing for someone with two workspaces says it may be in the other one", async ({
  page,
  request
}, testInfo) => {
  const owner = uniqueEmail(testInfo, "elsewhere-owner");
  const mate = uniqueEmail(testInfo, "elsewhere-mate");
  await signInAt(page, request, owner, { look: "new" });
  await request.post("/__e2e/plan", { data: { ownerEmail: owner, offerKey: "agency_workspace", subscription: true } });
  expect((await page.request.post("/api/team/members", { data: { email: mate, role: "editor" } })).ok()).toBe(true);
  await page.context().clearCookies({ name: /sfk/ });
  await page.evaluate(() => localStorage.clear());
  await signInAt(page, request, mate, { look: "new" });
  expect((await page.request.post("/api/team/invites", { data: { owner, accept: true } })).ok()).toBe(true);
  await page.goto("/beta/reports/no-such-report");
  await expect(page.getByText("It may be in another of your workspaces.")).toBeVisible();
});
