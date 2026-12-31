import { expect, signIn, test, uniqueEmail } from "./fixtures.mjs";

test.use({ allowFailedRequests: true });

const RETRIES = [
  { name: "Try again on Settings, Team", address: "/beta/settings/team", path: "/api/team" },
  { name: "Try again for HighLevel", address: "/beta/developers/integrations", path: "/api/gohighlevel" },
  { name: "Try again for the audit widget", address: "/beta/developers/widget", path: "/api/widget" },
  { name: "Reload reports on Reports", address: "/beta/reports", path: "/api/reports", label: "Reload reports" },
  { name: "Try again on a report that didn’t load", address: "report", path: "report", status: 503 }
];

/** @param {(typeof RETRIES)[number]} retrying */
const keepsFocus =
  (retrying) =>
  async ({ page, request }, testInfo) => {
    const email = uniqueEmail(testInfo, "retry-focus");
    await signIn(page, request, email, { look: "new" });
    const { id } = await (await request.post("/__e2e/reports", { data: { ownerEmail: email, score: 61 } })).json();
    const address = retrying.address === "report" ? `/beta/reports/${id}` : retrying.address;
    const path = retrying.path === "report" ? `/api/reports/${id}` : retrying.path;
    await page.goto("/api/health");
    let held = Promise.resolve();
    await page.route(
      (url) => url.pathname === path,
      async (route) => {
        await held;
        await route.fulfill({ status: retrying.status || 500, json: { ok: false, error: "Broken." } });
      }
    );
    await page.goto(`${address}?look=new`);
    const retry = page.locator("main").getByRole("button", { name: retrying.label || "Try again" });
    await expect(retry).toBeVisible();

    for (let attempt = 0; attempt < 2; attempt += 1) {
      const pressed = await retry.elementHandle();
      let release = () => {};
      held = new Promise((resolve) => (release = resolve));
      await retry.press("Enter");
      await page.waitForFunction((button) => !button?.isConnected, pressed);
      release();
      await expect(retry).toBeFocused();
    }
  };

for (const retrying of RETRIES)
  test(`${retrying.name} keeps focus on the button when the load fails again`, keepsFocus(retrying));

test.describe("on a 390px touch screen", () => {
  test.use({ hasTouch: true, viewport: { width: 390, height: 844 } });

  test(
    "Try again on a report that didn’t load keeps focus on the button when the load fails again",
    keepsFocus(RETRIES[RETRIES.length - 1])
  );
});
