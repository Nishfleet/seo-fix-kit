import { expect, signIn, test, uniqueEmail } from "./fixtures.mjs";

test.use({ allowFailedRequests: true });

/** @description Answers every request for `path` with a 500 until `heal` is called, and counts them. It leaves the
 * page first: Home, where signing in lands, reads some of these paths too and may still be asking.
 * @param {import("@playwright/test").Page} page @param {string} path */
async function failRequests(page, path) {
  await page.goto("/api/health");
  const seen = { count: 0, broken: true, heal: () => (seen.broken = false) };
  await page.route(
    (url) => url.pathname === path,
    async (route) => {
      seen.count += 1;
      if (!seen.broken) return route.fallback();
      await route.fulfill({ status: 500, json: { ok: false, error: "The server had a problem." } });
    }
  );
  return seen;
}

/** @description The error is on screen and stays there, and the request was not asked for over and over.
 * @param {import("@playwright/test").Page} page @param {import("@playwright/test").Locator} error
 * @param {{ count: number }} seen */
async function expectErrorAndFewRequests(page, error, seen) {
  await expect(error).toBeVisible();
  await page.waitForTimeout(2_500);
  const settled = seen.count;
  await page.waitForTimeout(2_500);
  await expect(error).toBeVisible();
  expect(seen.count, "requests made after the error was shown").toBe(settled);
  expect(seen.count, "requests made for one failing load").toBeGreaterThan(0);
  expect(seen.count, "requests made for one failing load").toBeLessThanOrEqual(4);
}

const SETTINGS_LOADS = [
  { tab: "security", path: "/api/account/audit-log", then: "Account activity" },
  { tab: "security", path: "/api/account/security", then: "Sign-in and security" },
  { tab: "security", path: "/api/account/recovery", then: "Recovery contact" },
  { tab: "notifications", path: "/api/account/email-preferences", then: "Email updates" },
  { tab: "notifications", path: "/api/push", then: "Email updates" },
  { tab: "privacy", path: "/api/account/search-term-sharing", then: "Share search terms anonymously" },
  { tab: "billing", path: "/api/billing/summary", then: "Your plan" },
  { tab: "billing", path: "/api/billing/extras", then: "Your plan" },
  { tab: "billing", path: "/api/billing/subscription-payments", then: "Payment history" },
  { tab: "billing", path: "/api/account/heard-about", then: "Your plan", silent: true },
  { tab: "team", path: "/api/team", then: "Teammates" },
  { tab: "team", path: "/api/account/team-sign-in", then: "Teammate sign-in" },
  { tab: "team", path: "/api/sso/settings", then: "Teammates" },
  { tab: "general", path: "/api/account/regional", then: "Language and region", look: "new" },
  { tab: "appearance", path: "/api/account/regional", then: "Language and region" }
];

for (const look of ["old", "new"]) {
  for (const load of SETTINGS_LOADS) {
    if (load.look && load.look !== look) continue;
    if (load.tab === "appearance" && look === "new") continue;
    const name = load.silent ? "draws the tab without it" : "shows the error with a retry";
    test(`Settings, ${load.tab} in the ${look} look ${name} when ${load.path} fails`, async ({
      page,
      request
    }, testInfo) => {
      await signIn(page, request, uniqueEmail(testInfo, "failed-load"), { look: look === "new" ? "new" : undefined });
      const seen = await failRequests(page, load.path);
      await page.goto(`/beta/settings/${load.tab}?look=${look}`);
      const panel = page.locator("#settings-panel");
      const heading = panel.getByRole("heading", { name: load.then }).first();
      if (load.silent) {
        await expect(heading).toBeVisible();
        const settled = seen.count;
        await page.waitForTimeout(2_500);
        expect(seen.count, "requests made after the tab was drawn").toBe(settled);
        expect(settled).toBeLessThanOrEqual(2);
        return;
      }
      const retry = panel.getByRole("alert").getByRole("button", { name: "Try again" });
      await expectErrorAndFewRequests(page, retry, seen);
      seen.heal();
      await retry.click();
      await expect(retry).toHaveCount(0);
      await expect(heading).toBeVisible();
    });
  }

  test(`Developers, Integrations in the ${look} look draws its cards when a status fails`, async ({
    page,
    request
  }, testInfo) => {
    await signIn(page, request, uniqueEmail(testInfo, "failed-status"), { look: look === "new" ? "new" : undefined });
    const seen = await failRequests(page, "/api/gohighlevel");
    await page.goto(`/beta/developers/integrations?look=${look}`);
    const retry = page.locator("#developers-panel").getByRole("alert").getByRole("button", { name: "Try again" });
    await expectErrorAndFewRequests(page, retry, seen);
  });
}

/** @param {import("@playwright/test").Page} page @param {import("@playwright/test").APIRequestContext} request
 * @param {import("@playwright/test").TestInfo} testInfo @param {"new"} [look] */
async function ownReport(page, request, testInfo, look) {
  const email = uniqueEmail(testInfo, "failed-report-load");
  await signIn(page, request, email, { look });
  const { id } = await (await request.post("/__e2e/reports", { data: { ownerEmail: email, score: 70 } })).json();
  return id;
}

test("a report's Share view is drawn, not left loading, when the branding load fails", async ({
  page,
  request
}, testInfo) => {
  const id = await ownReport(page, request, testInfo, "new");
  const seen = await failRequests(page, "/api/branding");
  await page.goto(`/beta/reports/${id}?look=new#share`);
  await expectErrorAndFewRequests(page, page.getByRole("heading", { name: "Send this report to a client" }), seen);
});

test("opening Score badge from a report's Share view keeps the view when the badge load fails", async ({
  page,
  request
}, testInfo) => {
  const id = await ownReport(page, request, testInfo, "new");
  const seen = await failRequests(page, `/api/reports/${id}/badge`);
  await page.goto(`/beta/reports/${id}?look=new#share`);
  await page.getByRole("button", { name: "Score badge" }).click();
  await expectErrorAndFewRequests(page, page.getByRole("dialog", { name: "Score badge" }), seen);
});

for (const look of ["old", "new"]) {
  test(`a report in the ${look} look shows the error with a retry when the fix files load fails`, async ({
    page,
    request
  }, testInfo) => {
    const id = await ownReport(page, request, testInfo, look === "new" ? "new" : undefined);
    const seen = await failRequests(page, `/api/reports/${id}/fix-kit`);
    await page.goto(`/beta/reports/${id}?look=${look}`);
    const report = page.locator(".report-layout");
    const error = report.getByRole("alert").filter({ hasText: "the fix files" });
    const retry = error.getByRole("button", { name: "Try again" });
    await expectErrorAndFewRequests(page, retry, seen);
    await expect(report.locator("#fix-pack")).toHaveCount(0);
    await expect(report.getByRole("button", { name: "Get the fix files" })).toHaveCount(0);
    seen.heal();
    await retry.click();
    await expect(error).toHaveCount(0);
    await expect(report.locator("#fix-pack")).toBeVisible();
  });
}
