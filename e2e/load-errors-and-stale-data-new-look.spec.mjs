import { expect, signIn, test, uniqueEmail } from "./fixtures.mjs";

test.use({ allowFailedRequests: true });

const SERVER_TEXT = "boom";
const failed = {
  status: 500,
  contentType: "application/json",
  body: JSON.stringify({ ok: false, error: SERVER_TEXT })
};

/**
 * Makes the account summary fail the way a server error would: the summary the page carries and any request for it
 * come back as a 500, so the saved copy on screen can't be refreshed.
 * @param {import("@playwright/test").Page} page
 */
async function failTheSummary(page) {
  await page.route("**/api/account/summary", (route) => route.fulfill(failed));
  await page.route(
    (url) => url.pathname === "/beta" || url.pathname.startsWith("/beta/sites"),
    async (route) => {
      if (route.request().resourceType() !== "document") return route.continue();
      const response = await route.fetch();
      const body = (await response.text()).replace(
        '{"status":200,"body":',
        `{"status":500,"body":{"ok":false,"error":"${SERVER_TEXT}"},"was":`
      );
      await route.fulfill({ response, body });
    }
  );
}

test("in the new look a list that fails to load says so in plain words, never the server's text", async ({
  page,
  request
}, testInfo) => {
  const email = uniqueEmail(testInfo, "plain-error");
  await signIn(page, request, email, { look: "new" });
  await request.post("/__e2e/plan", { data: { ownerEmail: email, offerKey: "agency_workspace" } });
  await page.route("**/api/agency/clients", (route) => route.fulfill(failed));
  await page.goto("/beta/agency");
  const alert = page.getByRole("alert");
  await expect(alert).toContainText("We couldn’t load your clients. Try again.");
  await expect(alert.getByRole("button", { name: "Try again" })).toBeVisible();
  await expect(page.getByText(SERVER_TEXT, { exact: true })).toHaveCount(0);

  await page.unroute("**/api/agency/clients");
  await alert.getByRole("button", { name: "Try again" }).click();
  await expect(page.getByRole("alert")).toHaveCount(0);
});

test("in the new look Home, Sites and the site page say when cached figures failed to refresh", async ({
  page,
  request
}, testInfo) => {
  const email = uniqueEmail(testInfo, "stale-data");
  await signIn(page, request, email, { look: "new" });
  await request.post("/__e2e/site", { data: { ownerEmail: email, host: "stale.example" } });
  await request.post("/__e2e/reports", { data: { ownerEmail: email, score: 72, reportUrl: "https://stale.example/" } });
  await page.goto("/beta/sites");
  await expect(page.getByRole("table")).toContainText("stale.example");
  await expect
    .poll(() => page.evaluate(() => localStorage.getItem("seofixkit_account_summary")?.includes("stale.example")))
    .toBe(true);

  await failTheSummary(page);
  for (const [path, figures] of [
    ["/beta", page.locator(".nl-band-row").filter({ hasText: "stale.example" })],
    ["/beta/sites", page.getByRole("table").getByRole("link", { name: "stale.example" })],
    ["/beta/sites/stale.example", page.getByTestId("site-to-fix")]
  ]) {
    await page.goto(path);
    const notice = page.locator(".nl-stale");
    await expect(notice, path).toContainText(/Couldn’t refresh\. Showing data from \d{2}:\d{2}\./);
    await expect(notice.getByRole("button", { name: "Try again" })).toBeVisible();
    await expect(figures, path).toBeVisible();
    await expect(page.getByText(SERVER_TEXT, { exact: true })).toHaveCount(0);
    await expect(page.getByRole("alert")).toHaveCount(0);
  }

  await page.unrouteAll({ behavior: "ignoreErrors" });
  await page.locator(".nl-stale").getByRole("button", { name: "Try again" }).click();
  await expect(page.locator(".nl-stale")).toHaveCount(0);
});
